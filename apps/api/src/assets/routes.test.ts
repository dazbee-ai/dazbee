// Image & SVG upload routes, validation, naming/tagging/search, and deletion/usage tracking against Postgres & storage.
import { beforeAll, describe, expect, it } from 'vitest'

import {
  AssetInUse,
  AssetLink,
  AssetSummary,
  BrandKit,
  DesignSummary,
  readImageHeader,
  SignedLink,
  TemplateSummary,
  UploadTicket,
} from '@dazbee/schema'
import { NESTED_BLURS } from '@dazbee/svg/test-hostile-files'

import { inDrawingTurn } from '../drawing/drawing-turn.ts'
import { brand, call, db, run, SHORT_ID, sibling, uploadImage } from '../test-api.ts'
import { png, sha256 } from '../test-files.ts'
import { appendAccepted, appendEntry } from '../workspace/test-journal.ts'
import { startSvgThread, SVG_START_LIMIT_MS } from './svg-assets.ts'

const SQUARE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="9" height="9"/></svg>'
const req = (method: string, path: string, body?: unknown) => call('a', method, path, body)

async function putSvg(text: string, mark: string) {
  const bytes = new TextEncoder().encode(`${text}<!-- ${run} ${mark} -->`)
  const ticket = UploadTicket.parse(
    (
      await req('POST', `/brands/${brand.id}/assets/uploads`, {
        sha256: sha256(bytes),
        byteSize: bytes.length,
        contentType: 'image/svg+xml',
      })
    ).json,
  )
  if (!ticket.upload) throw new Error('expected an upload URL')
  await fetch(ticket.upload.url, { method: 'PUT', body: bytes, headers: ticket.upload.headers })
  return sha256(bytes)
}

function holdDrawingTurn() {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  void inDrawingTurn(() => held)
  return release
}

beforeAll(() => startSvgThread(), SVG_START_LIMIT_MS)

describe('image & SVG uploads', { timeout: 60_000 }, () => {
  it('uploads, deduplicates per brand/workspace, isolates access, enforces signed URL bounds, and scales thumbnails without leaking', async () => {
    const bytes = png(3, 2, run)
    const first = await uploadImage('a', brand.id, bytes)
    expect(first.uploaded).toBe(true)
    expect(first.asset.id).toMatch(SHORT_ID)
    expect(first.asset).toMatchObject({
      brandId: brand.id,
      sha256: sha256(bytes),
      contentType: 'image/png',
      byteSize: bytes.length,
      width: 3,
      height: 2,
    })
    const link = AssetLink.parse((await req('GET', `/brands/${brand.id}/assets/${first.asset.id}`)).json)
    expect(new Uint8Array(await (await fetch(link.url)).arrayBuffer())).toEqual(bytes)
    expect(
      AssetSummary.array()
        .parse((await req('GET', `/brands/${brand.id}/assets`)).json)
        .map((a) => a.id),
    ).toContain(first.asset.id)

    expect(await uploadImage('a', brand.id, bytes)).toEqual({ asset: first.asset, uploaded: false })
    const sib = await uploadImage('a', sibling.id, bytes)
    expect(sib.uploaded).toBe(false)
    expect(sib.asset.id).not.toBe(first.asset.id)

    expect((await call('b', 'GET', `/brands/${brand.id}/assets/${first.asset.id}`)).status).toBe(404)
    expect((await req('GET', `/brands/${sibling.id}/assets/${first.asset.id}`)).status).toBe(404)
    expect((await call('b', 'GET', `/brands/${brand.id}/assets`)).status).toBe(404)
    expect(
      (
        await call('b', 'POST', `/brands/${brand.id}/assets/uploads`, {
          sha256: first.asset.sha256,
          byteSize: 1,
          contentType: 'image/png',
        })
      ).status,
    ).toBe(404)
    expect((await call(null, 'GET', `/brands/${brand.id}/assets/${first.asset.id}`)).status).toBe(401)

    const signedBytes = png(6, 6, `${run}-signed`)
    const ticket = UploadTicket.parse(
      (
        await req('POST', `/brands/${brand.id}/assets/uploads`, {
          sha256: sha256(signedBytes),
          byteSize: signedBytes.length,
          contentType: 'image/png',
        })
      ).json,
    )
    if (!ticket.upload) throw new Error('expected an upload URL')
    expect(
      (await fetch(ticket.upload.url, { method: 'PUT', body: signedBytes, headers: { 'content-type': 'image/jpeg' } }))
        .status,
    ).toBe(403)
    expect(
      (
        await fetch(ticket.upload.url, {
          method: 'PUT',
          body: new Uint8Array([...signedBytes, 0]),
          headers: ticket.upload.headers,
        })
      ).status,
    ).toBe(403)
    const elsewhere = new URL(ticket.upload.url)
    elsewhere.pathname = elsewhere.pathname.replace(/[^/]+$/, 'b'.repeat(64))
    expect((await fetch(elsewhere, { method: 'PUT', body: signedBytes, headers: ticket.upload.headers })).status).toBe(
      403,
    )

    const { asset: big } = await uploadImage('a', brand.id, png(960, 600, `${run}-big`))
    const bigThumb = SignedLink.parse((await req('GET', `/brands/${brand.id}/assets/${big.id}/thumbnail`)).json)
    expect(readImageHeader(new Uint8Array(await (await fetch(bigThumb.url)).arrayBuffer()))).toEqual({
      contentType: 'image/png',
      width: 320,
      height: 200,
    })
    const { asset: small } = await uploadImage('a', brand.id, png(40, 30, `${run}-small`))
    const smallThumb = SignedLink.parse((await req('GET', `/brands/${brand.id}/assets/${small.id}/thumbnail`)).json)
    expect(readImageHeader(new Uint8Array(await (await fetch(smallThumb.url)).arrayBuffer()))).toMatchObject({
      width: 40,
      height: 30,
    })
    expect((await req('GET', `/brands/${sibling.id}/assets/${big.id}/thumbnail`)).status).toBe(404)
  })

  it('validates upload integrity (missing, non-image, >100MP, SHA-256 lie, size/MIME limits) and SVG safety/concurrency', async () => {
    for (const bad of [
      { sha256: 'a'.repeat(64), byteSize: 31 * 1024 * 1024, contentType: 'image/png' },
      { sha256: 'a'.repeat(64), byteSize: 10, contentType: 'image/gif' },
      { sha256: 'a'.repeat(64), byteSize: 6_000_000, contentType: 'image/svg+xml' },
    ])
      expect((await req('POST', `/brands/${brand.id}/assets/uploads`, bad)).status).toBe(400)

    expect(await req('POST', `/brands/${brand.id}/assets`, { sha256: 'f'.repeat(64) })).toEqual({
      status: 400,
      json: { error: 'Nothing was uploaded for that SHA-256' },
    })

    const putBad = async (bytes: Uint8Array, declaredSha = sha256(bytes), contentType = 'image/png') => {
      const t = UploadTicket.parse(
        (
          await req('POST', `/brands/${brand.id}/assets/uploads`, {
            sha256: declaredSha,
            byteSize: bytes.length,
            contentType,
          })
        ).json,
      )
      if (!t.upload) throw new Error('expected upload')
      await fetch(t.upload.url, { method: 'PUT', body: bytes, headers: t.upload.headers })
      return req('POST', `/brands/${brand.id}/assets`, { sha256: declaredSha })
    }

    expect((await putBad(new TextEncoder().encode(`not an image ${run}`))).json).toEqual({
      error: 'The upload is not a supported image, SVG, video, or audio file',
    })

    const huge = new Uint8Array(33)
    huge.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
    new DataView(huge.buffer).setUint32(16, 10_000)
    new DataView(huge.buffer).setUint32(20, 10_001)
    huge.set([8, 6, 0, 0, 0], 24)
    huge.set(new TextEncoder().encode(run.slice(0, 4)), 29)
    expect(await putBad(huge)).toEqual({
      status: 400,
      json: { error: 'This image is too big: at most 16,384 pixels a side and 100 megapixels' },
    })

    const real = png(2, 2, `${run}-real`)
    const claimedBytes = png(2, 2, `${run}-claimed`)
    const claimed = sha256(claimedBytes)
    expect((await putBad(real, claimed)).json).toEqual({ error: 'The uploaded bytes do not match their SHA-256' })
    expect(await uploadImage('a', brand.id, claimedBytes)).toMatchObject({ uploaded: true, asset: { sha256: claimed } })

    const svg = new TextEncoder().encode(
      `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 60 40"><!-- ${run} --><rect width="60" height="40" fill="#E0204F"/></svg>`,
    )
    const { asset: svgAsset } = await uploadImage('a', brand.id, svg, 'Logo', 'image/svg+xml')
    expect(svgAsset).toMatchObject({ contentType: 'image/svg+xml', width: 120, height: 80, name: 'Logo' })
    const svgThumb = SignedLink.parse((await req('GET', `/brands/${brand.id}/assets/${svgAsset.id}/thumbnail`)).json)
    expect(readImageHeader(new Uint8Array(await (await fetch(svgThumb.url)).arrayBuffer()))).toMatchObject({
      contentType: 'image/png',
      width: 320,
      height: 213,
    })

    const broken = png(8, 8, `${run}-broken`).fill(0x55, 33)
    const brokenSvg = new TextEncoder().encode(
      `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><image href="data:image/png;base64,${Buffer.from(broken).toString('base64')}" width="30" height="40"/><rect x="30" width="30" height="40" fill="#E0204F"/></svg>`,
    )
    expect((await uploadImage('a', brand.id, brokenSvg, 'Broken photo', 'image/svg+xml')).asset).toMatchObject({
      contentType: 'image/svg+xml',
      width: 60,
      height: 40,
    })

    expect(
      (
        await putBad(
          new TextEncoder().encode(`<html><body><script>alert('${run}')</script></body></html>`),
          undefined,
          'image/svg+xml',
        )
      ).json,
    ).toEqual({ error: 'The upload is not a supported image, SVG, video, or audio file' })

    expect(await req('POST', `/brands/${brand.id}/assets`, { sha256: await putSvg(NESTED_BLURS, 'refused') })).toEqual({
      status: 400,
      json: { error: 'This SVG file is too complex to draw: its blurs and shadows nest more than 4 deep' },
    })

    const sameSha = await putSvg(SQUARE_SVG, 'six')
    const relSix = holdDrawingTurn()
    const six = Array.from({ length: 6 }, () => req('POST', `/brands/${brand.id}/assets`, { sha256: sameSha }))
    await new Promise((r) => setTimeout(r, 80))
    relSix()
    const sixRes = await Promise.all(six)
    expect(sixRes.map((a) => a.status)).toEqual([201, 201, 201, 201, 201, 201])
    expect(new Set(sixRes.map((a) => AssetSummary.parse(a.json).id)).size).toBe(1)

    const five = await Promise.all(Array.from({ length: 5 }, (_, i) => putSvg(SQUARE_SVG, `busy ${i}`)))
    const relFive = holdDrawingTurn()
    const record = (sha: string) => req('POST', `/brands/${brand.id}/assets`, { sha256: sha })
    const asks = five.map(record)
    const firstBusy = await Promise.race(asks.map(async (ask, i) => ({ answer: await ask, i })))
    expect(firstBusy.answer).toEqual({
      status: 503,
      json: { error: 'Dazbee is reading other SVG files; add this one again in a minute' },
    })
    relFive()
    const allFive = await Promise.all(asks)
    expect(allFive.filter((_, i) => i !== firstBusy.i).map((a) => a.status)).toEqual([201, 201, 201, 201])
    expect((await record(five[firstBusy.i] as string)).status).toBe(201)
  })

  it('renames, tags, searches (LIKE-escaped, brand-isolated), excludes ai-part, and validates PATCH/query bounds', async () => {
    const { asset } = await uploadImage('a', brand.id, png(7, 3, `${run}-named`), `Summer sale ${run}.png`)
    const tagged = await req('PATCH', `/brands/${brand.id}/assets/${asset.id}`, { tags: ['Beach ', 'hero', 'beach'] })
    expect(tagged.status).toBe(200)
    expect(AssetSummary.parse(tagged.json).tags).toEqual(['beach', 'hero'])
    const { asset: plain } = await uploadImage('a', brand.id, png(7, 4, `${run}-plain`), `Winter ${run}.png`)

    const search = async (q: string) =>
      AssetSummary.array()
        .parse((await req('GET', `/brands/${brand.id}/assets?q=${encodeURIComponent(q)}`)).json)
        .map((a) => a.id)
    expect(await search(`SALE ${run}`)).toEqual([asset.id])
    expect(await search(`bea ${run}`)).toEqual([asset.id])
    expect(await search('each')).not.toContain(asset.id)
    expect(await search(`${run}.png`)).toEqual([plain.id, asset.id])
    expect(await search(`winter hero ${run}`)).toEqual([])
    expect(await search(`%${run}`)).toEqual([])

    const renamed = AssetSummary.parse(
      (await req('PATCH', `/brands/${brand.id}/assets/${plain.id}`, { name: `  Winter hero ${run} ` })).json,
    )
    expect(renamed.name).toBe(`Winter hero ${run}`)
    expect(await search(`winter hero ${run}`)).toEqual([plain.id])

    const { asset: part } = await uploadImage('a', brand.id, png(9, 3, `${run}-part`), `Part ${run}.png`)
    await req('PATCH', `/brands/${brand.id}/assets/${part.id}`, { tags: ['ai-part'] })
    expect(
      AssetSummary.array()
        .parse((await req('GET', `/brands/${brand.id}/assets`)).json)
        .map((a) => a.id),
    ).not.toContain(part.id)

    expect((await uploadImage('a', sibling.id, png(7, 3, `${run}-named`))).asset).toMatchObject({ name: '', tags: [] })
    expect((await req('PATCH', `/brands/${sibling.id}/assets/${asset.id}`, { name: 'No' })).status).toBe(404)
    expect((await call('b', 'PATCH', `/brands/${brand.id}/assets/${asset.id}`, { name: 'No' })).status).toBe(404)
    for (const bad of [{ name: '   ' }, { tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, {}])
      expect((await req('PATCH', `/brands/${brand.id}/assets/${asset.id}`, bad)).status).toBe(400)
    expect((await req('GET', `/brands/${brand.id}/assets?q=${'x'.repeat(201)}`)).status).toBe(400)
  })

  it('tracks asset uses (designs, templates, brand logo, unfolded sync journals), guards deletion with 409, and restores on re-upload', async () => {
    const withPhoto = (assetId: string) => ({
      meta: { designId: 'any', name: 'Any' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: { sq: { pageId: 'p1', name: 'Square', width: 400, height: 400, x: 0, y: 0, fills: [], order: 'a0' } },
      nodes: {
        photo: {
          type: 'graphic',
          parentId: 'sq',
          link: 'photo',
          index: 'a0',
          name: 'Photo',
          props: {
            x: 0,
            y: 0,
            width: 200,
            height: 200,
            shape: { kind: 'rect' },
            fills: [{ type: 'image', assetId, fit: 'fill' }],
          },
        },
      },
    })
    const listedIds = async () =>
      AssetSummary.array()
        .parse((await req('GET', `/brands/${brand.id}/assets`)).json)
        .map((a) => a.id)

    const unusedBytes = png(10, 10, `${run}-unused`)
    const unused = (await uploadImage('a', brand.id, unusedBytes)).asset
    expect((await req('GET', `/brands/${brand.id}/assets/${unused.id}/uses`)).json).toEqual([])
    expect((await call('b', 'DELETE', `/brands/${brand.id}/assets/${unused.id}`)).status).toBe(404)
    expect((await req('DELETE', `/brands/${sibling.id}/assets/${unused.id}`)).status).toBe(404)
    expect((await req('DELETE', `/brands/${brand.id}/assets/${unused.id}`)).status).toBe(204)
    expect(await listedIds()).not.toContain(unused.id)
    expect((await req('PATCH', `/brands/${brand.id}/assets/${unused.id}`, { name: 'Ghost' })).status).toBe(404)
    expect((await req('DELETE', `/brands/${brand.id}/assets/${unused.id}`)).status).toBe(404)
    expect((await req('GET', `/brands/${brand.id}/assets/${unused.id}`)).status).toBe(200)
    expect((await uploadImage('a', brand.id, unusedBytes)).asset.id).toBe(unused.id)
    expect(await listedIds()).toContain(unused.id)

    const photoNode = withPhoto('unused').nodes.photo
    const emptyDesign = async (name: string) =>
      DesignSummary.parse(
        (await req('POST', `/brands/${brand.id}/designs`, { name, content: { ...withPhoto('x'), nodes: {} } })).json,
      )
    const placed = (assetId: string) => ({
      op: 'create' as const,
      part: 'layer' as const,
      id: 'photo',
      record: { ...photoNode, props: { ...photoNode.props, fills: [{ type: 'image', assetId, fit: 'fill' }] } },
    })
    const shown = (await uploadImage('a', brand.id, png(12, 12, `${run}-journal`))).asset
    const dShown = await emptyDesign(`Journal ${run}`)
    await appendAccepted(db, dShown.id, [placed(shown.id)])
    expect((await req('GET', `/brands/${brand.id}/assets/${shown.id}/uses`)).json).toEqual([
      { kind: 'design', id: dShown.id, name: `Journal ${run}` },
    ])

    const gone = (await uploadImage('a', brand.id, png(13, 13, `${run}-gone`))).asset
    const dGone = await emptyDesign(`Removed ${run}`)
    await appendAccepted(db, dGone.id, [placed(gone.id)])
    await appendAccepted(db, dGone.id, [{ op: 'delete', part: 'layer', id: 'photo' }])
    expect((await req('GET', `/brands/${brand.id}/assets/${gone.id}/uses`)).json).toEqual([])

    const dead = (await uploadImage('a', brand.id, png(14, 14, `${run}-dead`))).asset
    const dDead = await emptyDesign(`Stopped ${run}`)
    await appendEntry(db, dDead.id, ({ entry, seq }) => ({
      entry,
      kind: 'accepted',
      member: { userId: 'test-writer', workspaceId: 'test-workspace' },
      changeSet: { seq: seq + 5, author: 1, changeSetId: 9, changes: [placed(dead.id)] },
      bytes: 10,
    }))
    expect((await req('GET', `/brands/${brand.id}/assets/${dead.id}/uses`)).json).toEqual([])

    const used = (await uploadImage('a', brand.id, png(11, 11, `${run}-used`))).asset
    const design = DesignSummary.parse(
      (await req('POST', `/brands/${brand.id}/designs`, { name: `Shop ${run}`, content: withPhoto(used.id) })).json,
    )
    const template = TemplateSummary.parse(
      (
        await req('POST', `/brands/${brand.id}/templates`, {
          name: `Shop tpl ${run}`,
          scope: 'brand',
          content: withPhoto(used.id),
        })
      ).json,
    )
    const refused = await req('DELETE', `/brands/${brand.id}/assets/${used.id}`)
    expect(refused.status).toBe(409)
    expect(AssetInUse.parse(refused.json).usedIn).toEqual([
      { kind: 'design', id: design.id, name: `Shop ${run}` },
      { kind: 'template', id: template.id, name: `Shop tpl ${run}` },
    ])
    expect((await req('DELETE', `/brands/${brand.id}/designs/${design.id}`)).status).toBe(204)
    expect((await req('DELETE', `/brands/${brand.id}/templates/${template.id}`)).status).toBe(204)

    const kit = BrandKit.parse((await req('GET', `/brands/${brand.id}/kit`)).json)
    expect((await req('PUT', `/brands/${brand.id}/kit`, { ...kit, logoAssetId: used.id })).status).toBe(200)
    expect(AssetInUse.parse((await req('DELETE', `/brands/${brand.id}/assets/${used.id}`)).json).usedIn).toEqual([
      { kind: 'logo', id: brand.id, name: '' },
    ])
    expect((await req('PUT', `/brands/${brand.id}/kit`, { ...kit, logoAssetId: null })).status).toBe(200)
    expect((await req('DELETE', `/brands/${brand.id}/assets/${used.id}`)).status).toBe(204)
  })
})
