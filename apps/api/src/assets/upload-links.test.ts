// Agent upload links (POST /brands/:brandId/assets/upload-links and PUT /uploads/:token) against Postgres
// and storage from Docker Compose: one-time use, expiry, token shape/traversal, content/magic-byte/size/pixel
// validation, role/brand/revocation enforcement, rate limits, and stream/concurrency protection.
import { afterEach, describe, expect, it, vi } from 'vitest'

import { dazbeeInvites, newId } from '@dazbee/db'
import { AssetLink, AssetSummary, MAX_SVG_BYTES, MAX_UPLOAD_BYTES, UPLOAD_LINK_MS, UploadLink } from '@dazbee/schema'

import { endAccess, issueTokens, makeAccess } from '../agents/agent-accesses.ts'
import { createApp } from '../app.ts'
import { inDrawingTurn } from '../drawing/drawing-turn.ts'
import { sessionOfRequest } from '../sign-in/session.ts'
import {
  addPerson,
  authorization,
  brand,
  db,
  otherBrand,
  personA,
  run,
  sessionSecret,
  sibling,
  storage,
  syncSecret,
  workspace,
} from '../test-api.ts'
import { png, sha256 } from '../test-files.ts'
import { addingFromOutside } from './from-url.ts'
import { readSvgAsset } from './svg-assets.ts'
import { MAX_RECEIVING_AT_ONCE, RECEIVE_TIMEOUT_MS, UPLOADS_PER_ADDRESS_PER_HOUR } from './upload-links.ts'

const app = createApp({
  db,
  storage,
  sessionOf: sessionOfRequest({ db, secret: sessionSecret, dev: false }),
  syncSecret,
  build: 'test-build',
})

afterEach(() => {
  vi.useRealTimers()
})

const svg = (seed: string) =>
  new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#${sha256(new TextEncoder().encode(seed)).slice(0, 6)}"/></svg>`,
  )

async function agentToken(options: { brandIds?: string[] | null; writes?: boolean } = {}) {
  const access = await makeAccess(db, {
    userId: personA.id,
    workspaceId: workspace.id,
    brandIds: options.brandIds ?? null,
    writes: options.writes ?? true,
    clientId: null,
    clientName: 'Claude Code',
  })
  const { accessToken } = await issueTokens(db, access, new Date())
  return { access, headers: { authorization: `Bearer ${accessToken}` } }
}

async function askLink(body: Record<string, unknown>, headers: Record<string, string>, { brandId = brand.id } = {}) {
  const response = await app.request(`/workspaces/${workspace.id}/brands/${brandId}/assets/upload-links`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  return { status: response.status, json: (await response.json()) as unknown }
}

async function newLink(body: Record<string, unknown>) {
  const { headers } = await agentToken()
  const asked = await askLink(body, headers)
  expect(asked.status).toBe(201)
  return UploadLink.parse(asked.json)
}

async function send(path: string, bytes: Uint8Array, headers: Record<string, string> = {}) {
  const response = await app.request(path, { method: 'PUT', body: bytes, headers })
  return { status: response.status, json: (await response.json()) as unknown }
}

function stalled(first: Uint8Array) {
  let breakOff = () => {}
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(first)
      breakOff = () => controller.error(new Error('the sender went away'))
    },
  })
  return { body, breakOff: () => breakOff() }
}

async function sendStream(path: string, body: ReadableStream<Uint8Array>) {
  const response = await app.request(path, { method: 'PUT', body, duplex: 'half' } as RequestInit)
  return { status: response.status, json: (await response.json()) as unknown }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 60))
const brokeOff = {
  status: 400,
  json: { error: 'The file broke off before it all arrived; ask upload_image for a new one' },
}
const busy = {
  status: 503,
  json: { error: 'Dazbee is busy adding other pictures; send the file to the same link again in a minute' },
}

describe('upload links', { timeout: 60_000 }, () => {
  it('issues scoped 10-minute links, records PNG and SVG uploads into the target brand only, and ignores bearer headers on PUT', async () => {
    const before = Date.now()
    const pngLink = await newLink({ contentType: 'image/png', name: 'Studio shot', tags: ['Product'] })
    expect(pngLink.path).toMatch(/^\/uploads\/[\w-]{43}$/)
    expect(pngLink.maxBytes).toBe(MAX_UPLOAD_BYTES)
    expect(Date.parse(pngLink.expiresAt)).toBeGreaterThanOrEqual(before + UPLOAD_LINK_MS - 1000)
    expect(Date.parse(pngLink.expiresAt)).toBeLessThanOrEqual(Date.now() + UPLOAD_LINK_MS)

    const pngBytes = png(5, 3, `${run}-upload`)
    const { headers: siblingAgent } = await agentToken({ brandIds: [sibling.id] })
    const sentPng = await send(pngLink.path, pngBytes, siblingAgent)
    expect(sentPng.status).toBe(201)
    const pngAsset = AssetSummary.parse(sentPng.json)
    expect(pngAsset).toMatchObject({
      brandId: brand.id,
      sha256: sha256(pngBytes),
      contentType: 'image/png',
      byteSize: pngBytes.length,
      width: 5,
      height: 3,
      name: 'Studio shot',
      tags: ['product'],
    })
    const read = await app.request(`/workspaces/${workspace.id}/brands/${brand.id}/assets/${pngAsset.id}`, {
      headers: authorization('a'),
    })
    expect(new Uint8Array(await (await fetch(AssetLink.parse(await read.json()).url)).arrayBuffer())).toEqual(pngBytes)
    const siblingList = AssetSummary.array().parse(
      await (
        await app.request(`/workspaces/${workspace.id}/brands/${sibling.id}/assets`, { headers: authorization('a') })
      ).json(),
    )
    expect(siblingList.some((a) => a.id === pngAsset.id)).toBe(false)

    const svgLink = await newLink({ contentType: 'image/svg+xml', name: 'Logo', tags: ['Brand'] })
    expect(svgLink.maxBytes).toBe(MAX_SVG_BYTES)
    const svgBytes = svg(`${run}-upload-svg`)
    const sentSvg = await send(svgLink.path, svgBytes)
    expect(sentSvg.status).toBe(201)
    expect(AssetSummary.parse(sentSvg.json)).toMatchObject({
      brandId: brand.id,
      sha256: sha256(svgBytes),
      contentType: 'image/svg+xml',
      width: 120,
      height: 40,
      tags: ['brand'],
    })
  })

  it('enforces one-time use, 10-minute expiry, token shape/path-traversal checks, and PUT-only isolation', async () => {
    // Unknown, short, and path-traversal tokens all return 404.
    for (const badPath of [`/uploads/${'A'.repeat(43)}`, '/uploads/short', '/uploads/..%2F..%2Fworkspaces']) {
      expect(await send(badPath, png(1, 1, `${run}-unknown`))).toEqual({
        status: 404,
        json: { error: 'This is not an upload link Dazbee gave; ask upload_image for one' },
      })
    }

    // Non-PUT methods 404; token rejected as Bearer (401); PUT works once then 410.
    const link = await newLink({ contentType: 'image/png', name: 'Once' })
    for (const method of ['GET', 'POST', 'DELETE']) expect((await app.request(link.path, { method })).status).toBe(404)
    const token = link.path.slice('/uploads/'.length)
    expect(
      (
        await app.request(`/workspaces/${workspace.id}/brands/${brand.id}/assets`, {
          headers: { authorization: `Bearer ${token}` },
        })
      ).status,
    ).toBe(401)
    expect((await send(link.path, png(2, 2, `${run}-once`))).status).toBe(201)
    expect(await send(link.path, png(2, 3, `${run}-twice`))).toEqual({
      status: 410,
      json: { error: 'This upload link has been used; ask upload_image for a new one' },
    })

    // Expired link returns 410.
    const late = await newLink({ contentType: 'image/png', name: 'Late' })
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + UPLOAD_LINK_MS + 1000 })
    expect(await send(late.path, png(2, 2, `${run}-late`))).toEqual({
      status: 410,
      json: { error: 'This upload link has expired: a link works for 10 minutes; ask upload_image for a new one' },
    })
  })

  it('enforces content-type match, magic bytes, 25 MP pixel cap, size limits (header & streamed), and link body validation', async () => {
    const { headers } = await agentToken()
    expect((await askLink({ contentType: 'image/png' }, headers)).status).toBe(400)
    expect((await askLink({ contentType: 'image/gif', name: 'Gif' }, headers)).status).toBe(400)

    const jpegLink = await newLink({ contentType: 'image/jpeg', name: 'Wrong' })
    expect(await send(jpegLink.path, png(2, 2, `${run}-wrong`))).toEqual({
      status: 400,
      json: {
        error: 'The file is a PNG, but this link is for a JPEG; ask upload_image for a link of the file’s type',
      },
    })

    const textLink = await newLink({ contentType: 'image/png', name: 'Text' })
    expect(await send(textLink.path, new TextEncoder().encode('not a picture'))).toEqual({
      status: 400,
      json: { error: 'The file is not a PNG, JPEG, WebP or SVG picture; ask upload_image for a new link' },
    })

    const pixelLink = await newLink({ contentType: 'image/png', name: 'Huge' })
    const huge = png(2, 2, `${run}-huge`)
    const view = new DataView(huge.buffer, huge.byteOffset)
    view.setUint32(16, 6000)
    view.setUint32(20, 5000)
    expect(await send(pixelLink.path, huge)).toEqual({
      status: 400,
      json: {
        error:
          'The picture is over 25 megapixels, the most an agent may add; send a smaller one with a new link from upload_image',
      },
    })

    const tooBig = {
      status: 413,
      json: {
        error:
          'The file is over 5 MB, the most an SVG file may have; send a smaller one with a new link from upload_image',
      },
    }
    const headerBig = await newLink({ contentType: 'image/svg+xml', name: 'BigH' })
    expect(await send(headerBig.path, svg(`${run}-said`), { 'content-length': String(MAX_SVG_BYTES + 1) })).toEqual(
      tooBig,
    )
    const streamBig = await newLink({ contentType: 'image/svg+xml', name: 'BigS' })
    expect(await send(streamBig.path, new Uint8Array(MAX_SVG_BYTES + 1).fill(0x20))).toEqual(tooBig)
  })

  it('refuses view-only agents, Reviewers, out-of-scope brands, ended agent accesses, and removed users', async () => {
    const viewing = await agentToken({ writes: false })
    expect((await askLink({ contentType: 'image/png', name: 'x' }, viewing.headers)).status).toBe(403)
    expect((await askLink({ contentType: 'image/png', name: 'x' }, authorization('r'))).status).toBe(403)
    const limited = await agentToken({ brandIds: [sibling.id] })
    expect(await askLink({ contentType: 'image/png', name: 'x' }, limited.headers)).toEqual({
      status: 404,
      json: { error: 'No such brand' },
    })
    expect(
      (await askLink({ contentType: 'image/png', name: 'x' }, authorization('a'), { brandId: otherBrand.id })).status,
    ).toBe(404)

    // Ended agent access invalidates already-issued upload link.
    const { access, headers } = await agentToken()
    const endedLink = UploadLink.parse((await askLink({ contentType: 'image/png', name: 'Ended' }, headers)).json)
    await endAccess(db, { workspaceId: workspace.id, userId: personA.id }, access)
    expect(await send(endedLink.path, png(2, 2, `${run}-ended`))).toEqual({
      status: 403,
      json: { error: 'The access that asked for this upload link may no longer add images to this brand' },
    })

    // Admin-removed user invalidates already-issued upload link.
    const person = await addPerson([[workspace.id, 'editor']])
    const removedLink = UploadLink.parse(
      (await askLink({ contentType: 'image/png', name: 'Removed' }, authorization(person.as))).json,
    )
    const now = new Date()
    await db.insert(dazbeeInvites).values({
      id: newId(),
      email: person.email,
      expiresAt: now,
      acceptedAt: now,
      removedAt: now,
    })
    expect(await send(removedLink.path, png(2, 2, `${run}-removed`))).toEqual({
      status: 403,
      json: { error: 'The access that asked for this upload link may no longer add images to this brand' },
    })
  })

  it('enforces per-member hourly link cap across agents and per-IP hourly upload cap', async () => {
    const limited = createApp({
      db,
      storage,
      sessionOf: sessionOfRequest({ db, secret: sessionSecret, dev: false }),
      syncSecret,
      build: 'test-build',
      fromUrlPerHour: 1,
    })
    const ask = (headers: Record<string, string>) =>
      limited.request(`/workspaces/${workspace.id}/brands/${brand.id}/assets/upload-links`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ contentType: 'image/png', name: 'Limit' }),
      })
    expect((await ask(authorization('a'))).status).toBe(201)
    const pastMember = await ask((await agentToken()).headers)
    expect(pastMember.status).toBe(429)
    expect(await pastMember.json()).toEqual({
      error: 'This member has asked for as many upload links as they may in an hour (1); try again later',
    })

    const put = (address: string) =>
      limited.request('/uploads/short', { method: 'PUT', body: 'x', headers: { 'cf-connecting-ip': address } })
    for (let i = 0; i < UPLOADS_PER_ADDRESS_PER_HOUR; i++) expect((await put('203.0.113.9')).status).toBe(404)
    const pastIp = await put('203.0.113.9')
    expect(pastIp.status).toBe(429)
    expect(await pastIp.json()).toEqual({
      error: `This address has sent as many files as it may in an hour (${UPLOADS_PER_ADDRESS_PER_HOUR}); try again later`,
    })
    expect((await put('203.0.113.10')).status).toBe(404)
  })

  it('handles stalled, timed-out, and concurrent incoming streams while capping MAX_RECEIVING_AT_ONCE', async () => {
    // Slow stream does not block addingFromOutside and spends the link on disconnect.
    const slowLink = await newLink({ contentType: 'image/png', name: 'Slow' })
    const slowSender = stalled(png(2, 2, `${run}-slow`).subarray(0, 10))
    const slowSent = sendStream(slowLink.path, slowSender.body)
    await settle()
    await expect(addingFromOutside(() => Promise.resolve('free'))).resolves.toBe('free')
    slowSender.breakOff()
    expect(await slowSent).toEqual(brokeOff)
    expect((await send(slowLink.path, png(2, 2, `${run}-slow`))).status).toBe(410)

    // Timed-out stream returns 408 and spends the link.
    const timeoutLink = await newLink({ contentType: 'image/png', name: 'Late' })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    const lateSender = stalled(png(2, 2, `${run}-late-file`).subarray(0, 10))
    const lateSent = sendStream(timeoutLink.path, lateSender.body)
    await settle()
    await vi.advanceTimersByTimeAsync(RECEIVE_TIMEOUT_MS)
    expect(await lateSent).toEqual({
      status: 408,
      json: { error: 'The file took longer than 60 seconds to arrive; ask upload_image for a new one' },
    })
    vi.useRealTimers()
    expect((await send(timeoutLink.path, png(2, 2, `${run}-late-file`))).status).toBe(410)

    // MAX_RECEIVING_AT_ONCE turns away extra upload with 503 without spending its link.
    const senders = await Promise.all(
      Array.from({ length: MAX_RECEIVING_AT_ONCE }, async (_, i) => {
        const link = await newLink({ contentType: 'image/png', name: `Arriving ${i}` })
        const sender = stalled(png(2, 2, `${run}-arriving`).subarray(0, 10))
        return { sender, sent: sendStream(link.path, sender.body) }
      }),
    )
    await settle()
    const turnedAway = await newLink({ contentType: 'image/png', name: 'Turned away' })
    expect(await send(turnedAway.path, png(3, 2, `${run}-turned-away`))).toEqual(busy)
    for (const { sender, sent } of senders) {
      sender.breakOff()
      expect(await sent).toEqual(brokeOff)
    }
    expect((await send(turnedAway.path, png(3, 2, `${run}-turned-away`))).status).toBe(201)
  })

  it('preserves upload link for retry after 503 from addingFromOutside or busy SVG reader', async () => {
    const busyLink = await newLink({ contentType: 'image/png', name: 'Busy' })
    let releaseOutside = () => {}
    const holding = addingFromOutside(() => new Promise<void>((resolve) => (releaseOutside = resolve)))
    expect((await send(busyLink.path, png(2, 2, `${run}-busy`))).status).toBe(503)
    releaseOutside()
    await holding
    expect((await send(busyLink.path, png(2, 2, `${run}-busy`))).status).toBe(201)

    const svgLink = await newLink({ contentType: 'image/svg+xml', name: 'Busy reader' })
    let releaseSvg = () => {}
    const heldSvg = new Promise<void>((resolve) => (releaseSvg = resolve))
    void inDrawingTurn(() => heldSvg)
    const square = (i: number) =>
      new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/><!-- ${i} -->`)
    const reading = Array.from({ length: 4 }, (_, i) => readSvgAsset(square(i), 32).catch(() => null))
    expect(await send(svgLink.path, svg(`${run}-busy-reader`))).toEqual(busy)
    releaseSvg()
    await Promise.all(reading)
    expect((await send(svgLink.path, svg(`${run}-busy-reader`))).status).toBe(201)
  })
})
