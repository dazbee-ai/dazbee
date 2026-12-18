// Video/audio media assets (poster validation & isolation, MIME hints, byte caps, cross-brand template copy)
// and bundled asset library (PNG/SVG copy, hostile SVG refusal, incremental storage, preview links).
import { describe, expect, it, vi } from 'vitest'

import {
  AssetSummary,
  MAX_UPLOAD_BYTES,
  readImageHeader,
  SignedLink,
  TemplateSummary,
  UploadTicket,
} from '@dazbee/schema'
import { originalKey } from '@dazbee/storage'

import { bundledKey } from '../storage-keys.ts'
import { brand, call, db, run, sibling, storage, uploadImage, workspace } from '../test-api.ts'
import { png, sha256 } from '../test-files.ts'
import { ensureThumbnail, findAsset, InvalidUpload, recordAsset } from './assets.ts'
import { addBundledAsset, NotBundled, type ReadBundled, storeBundled } from './bundled.ts'

const SVG_READER_LAYERS = 5_000

function isoBmff(tag: string, majorBrand = 'isom'): Uint8Array {
  const payload = new TextEncoder().encode(tag)
  const out = new Uint8Array(16 + payload.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, 16)
  out.set(new TextEncoder().encode('ftyp'), 4)
  out.set(new TextEncoder().encode(majorBrand), 8)
  view.setUint32(12, 0)
  out.set(payload, 16)
  return out
}

async function uploadRaw(
  brandId: string,
  bytes: Uint8Array,
  contentType: 'video/mp4' | 'audio/mp4',
  extra: Record<string, unknown> = {},
) {
  const hash = sha256(bytes)
  const ticketRes = await call('a', 'POST', `/brands/${brandId}/assets/uploads`, {
    sha256: hash,
    byteSize: bytes.length,
    contentType,
    ...extra,
  })
  expect(ticketRes.status).toBe(200)
  const ticket = UploadTicket.parse(ticketRes.json)
  if (ticket.asset) return ticket.asset
  if (ticket.upload) {
    const put = await fetch(ticket.upload.url, { method: 'PUT', body: bytes, headers: ticket.upload.headers })
    expect(put.ok).toBe(true)
  }
  const recRes = await call('a', 'POST', `/brands/${brandId}/assets`, { sha256: hash, ...extra })
  expect(recRes.status).toBe(201)
  return AssetSummary.parse(recRes.json)
}

describe('media assets & bundled assets', { timeout: 60_000 }, () => {
  it('validates video/audio media, poster isolation, byte caps, lazy media thumbnails, and cross-brand template video copy', async () => {
    const { asset: poster } = await uploadImage('a', brand.id, png(12, 10, `${run}-poster`), 'Poster.png')
    const { asset: siblingPoster } = await uploadImage('a', sibling.id, png(12, 10, `${run}-sib-poster`), 'Sib.png')
    const videoBytes = isoBmff(`${run}-clip-1`)

    for (const badPoster of ['no-such-poster', siblingPoster.id]) {
      expect(
        (
          await call('a', 'POST', `/brands/${brand.id}/assets/uploads`, {
            sha256: sha256(videoBytes),
            byteSize: videoBytes.length,
            contentType: 'video/mp4',
            posterAssetId: badPoster,
          })
        ).status,
      ).toBe(400)
    }

    const video = await uploadRaw(brand.id, videoBytes, 'video/mp4', {
      name: 'Launch.mp4',
      width: 640,
      height: 360,
      durationMs: 4200,
      posterAssetId: poster.id,
    })
    expect(video).toMatchObject({
      contentType: 'video/mp4',
      mediaKind: 'video',
      durationMs: 4200,
      posterAssetId: poster.id,
    })

    const otherVideoBytes = isoBmff(`${run}-clip-2`)
    expect(
      (
        await call('a', 'POST', `/brands/${brand.id}/assets/uploads`, {
          sha256: sha256(otherVideoBytes),
          byteSize: otherVideoBytes.length,
          contentType: 'video/mp4',
          posterAssetId: video.id,
        })
      ).status,
    ).toBe(400)
    const sibVideo = await uploadRaw(sibling.id, videoBytes, 'video/mp4', { name: 'Sibling.mp4' })
    expect(sibVideo.posterAssetId).toBeNull()

    const thumbLink = SignedLink.parse(
      (await call('a', 'GET', `/brands/${brand.id}/assets/${video.id}/thumbnail`)).json,
    )
    expect(readImageHeader(new Uint8Array(await (await fetch(thumbLink.url)).arrayBuffer()))).toMatchObject({
      width: 12,
      height: 10,
    })
    const audio = await uploadRaw(brand.id, isoBmff(`${run}-m4a-1`, 'isom'), 'audio/mp4', {
      name: 'Voice.m4a',
      durationMs: 3100,
    })
    expect(audio).toMatchObject({ contentType: 'audio/mp4', mediaKind: 'audio', durationMs: 3100 })

    const hugePng = new Uint8Array(MAX_UPLOAD_BYTES + 1)
    hugePng.set(png(4, 4, `${run}-oversize`), 0)
    const deleteSpy = vi.fn(async () => undefined)
    const fakeStorage = {
      ...storage,
      delete: deleteSpy,
      exists: vi.fn(async () => false),
      put: vi.fn(async () => undefined),
      get: vi.fn(async () => {
        throw new Error('storage.get must not be called for media thumbnails')
      }),
    }
    await expect(
      recordAsset(db, fakeStorage, workspace.id, brand.id, sha256(hugePng), 'Huge.png', hugePng),
    ).rejects.toThrow(InvalidUpload)
    expect(deleteSpy).toHaveBeenCalledTimes(1)
    await ensureThumbnail(fakeStorage, workspace.id, { ...video, posterAssetId: null })
    expect(fakeStorage.get).not.toHaveBeenCalled()
    expect(fakeStorage.put).toHaveBeenCalledTimes(1)

    const tplVideo = await uploadRaw(brand.id, isoBmff(`${run}-tpl-video`), 'video/mp4', {
      name: 'TplClip.mp4',
      width: 640,
      height: 360,
      durationMs: 5500,
      posterAssetId: poster.id,
    })
    const tpl = TemplateSummary.parse(
      (
        await call('a', 'POST', `/brands/${brand.id}/templates`, {
          name: `Video tpl ${run}`,
          scope: 'workspace',
          content: {
            meta: { designId: 'any', name: 'Video tpl' },
            pages: { p1: { name: 'Page 1', order: 'a0' } },
            frames: {
              sq: { pageId: 'p1', name: 'Square', width: 400, height: 400, x: 0, y: 0, fills: [], order: 'a0' },
            },
            nodes: {
              clip: {
                type: 'graphic',
                parentId: 'sq',
                link: 'clip',
                index: 'a0',
                name: 'Clip',
                props: {
                  x: 0,
                  y: 0,
                  width: 320,
                  height: 180,
                  shape: { kind: 'rect' },
                  fills: [{ type: 'video', assetId: tplVideo.id, fit: 'fill' }],
                },
              },
            },
          },
        })
      ).json,
    )
    expect((await call('a', 'POST', `/brands/${sibling.id}/templates/${tpl.id}/designs`, {})).status).toBe(201)
    const siblingAssets = AssetSummary.array().parse((await call('a', 'GET', `/brands/${sibling.id}/assets`)).json)
    const copiedVideo = siblingAssets.find((a) => a.sha256 === tplVideo.sha256)
    const copiedPoster = siblingAssets.find((a) => a.sha256 === poster.sha256)
    expect(copiedVideo).toMatchObject({
      contentType: 'video/mp4',
      mediaKind: 'video',
      durationMs: 5500,
      posterAssetId: copiedPoster?.id,
    })
    expect(copiedVideo?.posterAssetId).not.toBe(poster.id)
  })

  it('copies/dedups bundled PNG and SVG assets, refuses hostile/unbundled hashes, stores incrementally, and serves preview links', async () => {
    const file = (mark: string) => {
      const bytes = png(5, 4, `bundled-${run}-${mark}`)
      return { sha256: sha256(bytes), bytes }
    }
    const svgFile = (mark: string, rects = 1) => {
      const shapes = Array.from(
        { length: rects },
        (_, i) => `<rect x="${i % 100}" width="1" height="1" fill="#6c63ff"/>`,
      )
      const bytes = new TextEncoder().encode(
        `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><desc>${run}-${mark}</desc>${shapes.join('')}</svg>`,
      )
      return { sha256: sha256(bytes), bytes }
    }

    const sticker = file('sticker')
    await storage.put(bundledKey(sticker.sha256), sticker.bytes, 'image/png')
    const input = { sha256: sticker.sha256, name: 'Rocket · Fluent Emoji', tags: ['sticker', 'emoji'] }
    const added = await addBundledAsset(db, storage, workspace.id, brand.id, input)
    expect(added).toMatchObject({
      brandId: brand.id,
      sha256: sticker.sha256,
      contentType: 'image/png',
      width: 5,
      height: 4,
    })
    expect(await addBundledAsset(db, storage, workspace.id, brand.id, { ...input, tags: ['fluent'] })).toMatchObject({
      id: added.id,
      tags: ['sticker', 'emoji', 'fluent'],
    })
    expect((await addBundledAsset(db, storage, workspace.id, sibling.id, input)).id).not.toBe(added.id)

    const scene = svgFile('scene')
    await storage.put(bundledKey(scene.sha256), scene.bytes, 'image/svg+xml')
    expect(
      await addBundledAsset(db, storage, workspace.id, brand.id, {
        sha256: scene.sha256,
        name: 'Scene',
        tags: ['svg'],
      }),
    ).toMatchObject({ contentType: 'image/svg+xml', width: 400, height: 300 })

    const hostile = svgFile('hostile', SVG_READER_LAYERS + 1)
    await storage.put(bundledKey(hostile.sha256), hostile.bytes, 'image/svg+xml')
    await expect(
      addBundledAsset(db, storage, workspace.id, brand.id, { sha256: hostile.sha256, name: 'Hostile' }),
    ).rejects.toThrow(InvalidUpload)
    expect(await findAsset(db, workspace.id, brand.id, { sha256: hostile.sha256 })).toBeNull()
    expect(await storage.exists(originalKey(workspace.id, hostile.sha256))).toBe(false)

    const uploaded = file('uploaded')
    await storage.put(originalKey(workspace.id, uploaded.sha256), uploaded.bytes, 'image/png')
    await expect(
      addBundledAsset(db, storage, workspace.id, brand.id, { sha256: uploaded.sha256, name: 'Up' }),
    ).rejects.toThrow(NotBundled)
    await expect(
      addBundledAsset(db, storage, workspace.id, brand.id, { sha256: file('missing').sha256, name: 'Missing' }),
    ).rejects.toThrow(NotBundled)

    const batch = [file('a'), file('b')]
    const asked: number[] = []
    const readFrom =
      (files: { sha256: string; bytes: Uint8Array }[]): ReadBundled<{ sha256: string }> =>
      async (wanted, onFile) => {
        asked.push(wanted.length)
        for (const { sha256: want } of wanted) {
          const found = files.find((e) => e.sha256 === want)
          if (found) await onFile(found, found.bytes)
        }
      }
    expect(await storeBundled(storage, batch, readFrom(batch))).toEqual({ stored: 2, already: 0 })
    expect(await storeBundled(storage, batch, readFrom(batch))).toEqual({ stored: 0, already: 2 })
    expect(asked).toEqual([2])

    const ok = await call('a', 'GET', `/bundled/${sticker.sha256}`)
    expect(ok.status).toBe(200)
    expect(new Uint8Array(await (await fetch(SignedLink.parse(ok.json).url)).arrayBuffer())).toEqual(sticker.bytes)
    expect((await call('a', 'GET', `/bundled/${'0'.repeat(64)}`)).status).toBe(404)
    expect((await call('a', 'GET', '/bundled/not-a-hash')).status).toBe(400)
  })
})
