// Adding pictures from outside URLs (POST /brands/:brandId/assets/from-url) against Postgres, storage,
// and stand-in sites: format support & dedup, SSRF/protocol blocking, size/pixel/decode/SVG limits,
// role/rate-limit enforcement, and concurrency safety.
import { afterAll, describe, expect, it, vi } from 'vitest'

import { PUBLIC_ADDRESS, testSites } from '@dazbee/ai/test-sites'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { AssetLink, AssetSummary } from '@dazbee/schema'
import { NESTED_BLURS } from '@dazbee/svg/test-hostile-files'

import { issueTokens, makeAccess } from '../agents/agent-accesses.ts'
import { createApp } from '../app.ts'
import { inDrawingTurn } from '../drawing/drawing-turn.ts'
import { sessionOfRequest } from '../sign-in/session.ts'
import { authorization, brand, db, personA, run, sessionSecret, storage, syncSecret, workspace } from '../test-api.ts'
import { png, sha256 } from '../test-files.ts'
import { readSvgAsset } from './svg-assets.ts'

const sites = await testSites()
const app = createApp({
  db,
  storage,
  sessionOf: sessionOfRequest({ db, secret: sessionSecret, dev: false }),
  syncSecret,
  build: 'test-build',
  outsideFetch: sites.settings,
})
const ck = await loadCanvasKit()

afterAll(async () => {
  await sites.close()
})

function encoded(format: 'JPEG' | 'WEBP', width: number, height: number, seed: string): Uint8Array {
  const surface = ck.MakeSurface(width, height)
  if (!surface) throw new Error('no surface')
  const shade = [...seed].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 256
  surface.getCanvas().clear(ck.Color(shade, 255 - shade, 90, 1))
  const image = surface.makeImageSnapshot()
  const bytes = image.encodeToBytes(ck.ImageFormat[format], 90)
  image.delete()
  surface.delete()
  if (!bytes) throw new Error(`could not encode a ${format}`)
  return bytes
}

const svg = (seed: string) =>
  new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#${sha256(new TextEncoder().encode(seed)).slice(0, 6)}"/></svg>`,
  )

function serve(path: string, bytes: Uint8Array | string, contentType = 'application/octet-stream') {
  sites.resolveTo('shop.test', [PUBLIC_ADDRESS])
  sites.serve('shop.test', path, (_request, response) =>
    response.writeHead(200, { 'content-type': contentType }).end(bytes),
  )
}

async function addFromUrl(body: Record<string, unknown>, { headers = authorization('a'), on = app } = {}) {
  const response = await on.request(`/workspaces/${workspace.id}/brands/${brand.id}/assets/from-url`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  return { status: response.status, json: (await response.json()) as unknown }
}

describe('POST /brands/:brandId/assets/from-url', { timeout: 30_000 }, () => {
  it('fetches PNG, JPEG, WebP, and SVG (including via write agent), deduplicates bytes merging tags, and falls back to host name', async () => {
    for (const [kind, type, bytes, width, height] of [
      ['PNG', 'image/png', png(5, 3, `${run}-link`), 5, 3],
      ['JPEG', 'image/jpeg', encoded('JPEG', 6, 4, `${run}-jpeg`), 6, 4],
      ['WebP', 'image/webp', encoded('WEBP', 7, 2, `${run}-webp`), 7, 2],
      ['SVG', 'image/svg+xml', svg(`${run}-svg`), 120, 40],
    ] as const) {
      serve(`/files/${kind}%20picture`, bytes)
      const added = await addFromUrl({ url: `https://shop.test/files/${kind}%20picture` })
      expect(added.status).toBe(201)
      const asset = AssetSummary.parse(added.json)
      expect(asset).toMatchObject({
        brandId: brand.id,
        sha256: sha256(bytes),
        contentType: type,
        byteSize: bytes.length,
        width,
        height,
        name: `${kind} picture`,
        tags: [],
      })
      const link = await app.request(`/workspaces/${workspace.id}/brands/${brand.id}/assets/${asset.id}`, {
        headers: authorization('a'),
      })
      expect(new Uint8Array(await (await fetch(AssetLink.parse(await link.json()).url)).arrayBuffer())).toEqual(bytes)
    }

    // Deduplication keeps original name and merges tags; root URL falls back to host name.
    const dupBytes = png(4, 4, `${run}-twice`)
    serve('/one.png', dupBytes)
    serve('/same-again.png', dupBytes)
    const first = AssetSummary.parse(
      (await addFromUrl({ url: 'https://shop.test/one.png', name: 'Red shoe', tags: ['Product', 'shoe'] })).json,
    )
    const again = await addFromUrl({ url: 'https://shop.test/same-again.png', name: 'Other', tags: ['sale', 'shoe'] })
    expect(again.status).toBe(201)
    expect(AssetSummary.parse(again.json)).toEqual({ ...first, tags: ['product', 'shoe', 'sale'] })

    serve('/', png(2, 2, `${run}-root`))
    expect(AssetSummary.parse((await addFromUrl({ url: 'https://shop.test/' })).json).name).toBe('shop.test')

    // Write-scoped agent token succeeds.
    const access = await makeAccess(db, {
      userId: personA.id,
      workspaceId: workspace.id,
      brandIds: [brand.id],
      writes: true,
      clientId: null,
      clientName: 'Claude Code',
    })
    const { accessToken } = await issueTokens(db, access, new Date())
    serve('/agent.png', png(3, 1, `${run}-agent`))
    expect(
      (
        await addFromUrl(
          { url: 'https://shop.test/agent.png' },
          { headers: { authorization: `Bearer ${accessToken}` } },
        )
      ).status,
    ).toBe(201)
  })

  it('blocks private IPs (SSRF), non-HTTPS links, redirects to private hosts, and reports upstream refusals', async () => {
    sites.resolveTo('inside.test', ['10.0.0.5'])
    expect(await addFromUrl({ url: 'https://inside.test/a.png' })).toEqual({
      status: 400,
      json: { error: 'Dazbee found no public website at inside.test; check the link, or ask the person for another' },
    })
    expect((await addFromUrl({ url: 'http://shop.test/a.png' })).json).toEqual({
      error: 'Dazbee fetches only https links; give the https link',
    })
    sites.resolveTo('shop.test', [PUBLIC_ADDRESS])
    sites.serve('shop.test', '/redir-private.png', (_req, res) =>
      res.writeHead(302, { location: 'https://inside.test/a.png' }).end(),
    )
    expect((await addFromUrl({ url: 'https://shop.test/redir-private.png' })).status).toBe(400)
    sites.serve('shop.test', '/private.png', (_request, response) => response.writeHead(403).end())
    expect((await addFromUrl({ url: 'https://shop.test/private.png' })).json).toEqual({
      error:
        'shop.test refused to give Dazbee this file (403): it may need a sign-in or turn servers away; ask the person for another link, or for the file itself',
    })
  })

  it('rejects non-image/corrupt/oversize/over-25MP/hostile-SVG payloads and bad request bodies', async () => {
    expect((await addFromUrl({ url: 'https://shop.test/a.png', tags: 'shoe' })).status).toBe(400)
    expect((await addFromUrl({})).status).toBe(400)

    serve('/page', '<!doctype html><html><body>Shoes</body></html>', 'text/html; charset=utf-8')
    expect(await addFromUrl({ url: 'https://shop.test/page' })).toEqual({
      status: 400,
      json: {
        error:
          'The link opens a web page, not a picture: give the link of the picture itself (open the picture on its own and copy its address)',
      },
    })

    serve('/anim.gif', 'GIF89a\x01\x00\x01\x00', 'image/gif')
    expect(await addFromUrl({ url: 'https://shop.test/anim.gif' })).toEqual({
      status: 400,
      json: { error: 'The file at that link is not a PNG, JPEG, WebP or SVG picture (it is image/gif)' },
    })

    serve('/broken.png', png(8, 8, `${run}-broken`).fill(0x55, 33), 'image/png')
    expect(await addFromUrl({ url: 'https://shop.test/broken.png' })).toEqual({
      status: 400,
      json: { error: 'The media file could not be decoded' },
    })

    const bigHeader = new Uint8Array(33)
    bigHeader.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
    new DataView(bigHeader.buffer).setUint32(16, 6_000)
    new DataView(bigHeader.buffer).setUint32(20, 5_000)
    bigHeader.set([8, 6, 0, 0, 0], 24)
    serve('/poster.png', bigHeader)
    expect(await addFromUrl({ url: 'https://shop.test/poster.png' })).toEqual({
      status: 400,
      json: { error: 'A picture is at most 25 megapixels here; ask for a smaller one' },
    })

    serve('/huge.svg', `<svg xmlns="http://www.w3.org/2000/svg">${' '.repeat(5_000_001)}</svg>`, 'image/svg+xml')
    expect((await addFromUrl({ url: 'https://shop.test/huge.svg' })).json).toEqual({
      error: 'An SVG file is at most 5 MB; ask for a smaller one',
    })
    sites.serve('shop.test', '/huge.png', (_req, res) =>
      res.writeHead(200, { 'content-length': String(31 * 1024 * 1024) }).end(),
    )
    expect((await addFromUrl({ url: 'https://shop.test/huge.png' })).json).toEqual({
      error: 'The file at that link is larger than 30 MB, the most Dazbee takes; ask for a smaller one',
    })

    serve('/blurs.svg', `${NESTED_BLURS}<!-- ${run} blurs -->`, 'image/svg+xml')
    expect(await addFromUrl({ url: 'https://shop.test/blurs.svg' })).toEqual({
      status: 400,
      json: { error: 'This SVG file is too complex to draw: its blurs and shadows nest more than 4 deep' },
    })
  })

  it('refuses Reviewer and view-only agent before fetching and enforces per-member hourly cap', async () => {
    const visits = sites.visits.length
    serve('/reviewer.png', png(2, 2, `${run}-reviewer`))
    expect((await addFromUrl({ url: 'https://shop.test/reviewer.png' }, { headers: authorization('r') })).status).toBe(
      403,
    )
    const access = await makeAccess(db, {
      userId: personA.id,
      workspaceId: workspace.id,
      brandIds: null,
      writes: false,
      clientId: null,
      clientName: 'Claude Code',
    })
    const { accessToken } = await issueTokens(db, access, new Date())
    expect(
      await addFromUrl(
        { url: 'https://shop.test/reviewer.png' },
        { headers: { authorization: `Bearer ${accessToken}` } },
      ),
    ).toEqual({ status: 403, json: { error: 'Only an Owner, Admin or Editor can do this' } })
    expect(sites.visits.length).toBe(visits)

    const limited = createApp({
      db,
      storage,
      sessionOf: sessionOfRequest({ db, secret: sessionSecret, dev: false }),
      syncSecret,
      build: 'test-build',
      outsideFetch: sites.settings,
      fromUrlPerHour: 2,
    })
    serve('/hourly.png', png(2, 3, `${run}-hourly`))
    const as = { headers: authorization('editor'), on: limited }
    expect((await addFromUrl({ url: 'https://shop.test/hourly.png' }, as)).status).toBe(201)
    expect((await addFromUrl({ url: 'https://shop.test/hourly.png' }, as)).status).toBe(201)
    expect(await addFromUrl({ url: 'https://shop.test/hourly.png' }, as)).toEqual({
      status: 429,
      json: { error: 'This member has added as many pictures from links as they may in an hour (2); try again later' },
    })
    expect((await addFromUrl({ url: 'https://shop.test/hourly.png' }, { on: limited })).status).toBe(201)
  })

  it('answers 503 when another from-url fetch is in flight or when 4 SVGs are queued', async () => {
    sites.resolveTo('slow.test', [PUBLIC_ADDRESS])
    let answer = () => {}
    sites.serve('slow.test', '/held.png', (_req, res) => {
      answer = () => res.end(png(2, 2, `${run}-held`))
    })
    const first = addFromUrl({ url: 'https://slow.test/held.png' })
    await vi.waitFor(() => expect(sites.visits.some(({ path }) => path === '/held.png')).toBe(true))
    expect(await addFromUrl({ url: 'https://shop.test/hourly.png' })).toEqual({
      status: 503,
      json: { error: 'Dazbee is busy adding another picture from a link; try again in a moment' },
    })
    answer()
    expect((await first).status).toBe(201)

    serve('/waits.svg', svg(`${run}-waits`), 'image/svg+xml')
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    void inDrawingTurn(() => held)
    const square = (i: number) =>
      new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/><!-- ${i} -->`)
    const others = Array.from({ length: 4 }, (_, i) => readSvgAsset(square(i), 32))
    expect(await addFromUrl({ url: 'https://shop.test/waits.svg' })).toEqual({
      status: 503,
      json: { error: 'Dazbee is reading other SVG files; add this one again in a minute' },
    })
    release()
    await Promise.all(others)
    expect((await addFromUrl({ url: 'https://shop.test/waits.svg' })).status).toBe(201)
  })
})
