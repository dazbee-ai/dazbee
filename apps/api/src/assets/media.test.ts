// Media uploads (video/audio), poster validation & brand isolation, MIME hint handling, byte-size
// enforcement, soft-deleted PATCH rejection, and cross-brand template media preservation.
import { describe, expect, it, vi } from 'vitest'

import {
  AssetSummary,
  DesignSummary,
  MAX_UPLOAD_BYTES,
  readImageHeader,
  SignedLink,
  TemplateSummary,
  UploadTicket,
} from '@dazbee/schema'

import { brand, call, db, run, sibling, storage, uploadImage, workspace } from '../test-api.ts'
import { png, sha256 } from '../test-files.ts'
import { ensureThumbnail, InvalidUpload, recordAsset } from './assets.ts'

/** Minimal ISO BMFF `ftyp` box (`isom` brand) with a unique trailing payload per test case. */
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

describe('media assets, poster isolation, and validation hardening', { timeout: 60_000 }, () => {
  it('validates posterAssetId, isolates posterAssetId across brands, and classifies audio/mp4 via upload hint', async () => {
    const posterBytes = png(12, 10, `${run}-poster`)
    const { asset: poster } = await uploadImage('a', brand.id, posterBytes, 'Poster.png')
    const { asset: siblingPoster } = await uploadImage('a', sibling.id, png(12, 10, `${run}-sib-poster`), 'Sib.png')
    const videoBytes = isoBmff(`${run}-clip-1`)

    // Invalid / cross-brand posterAssetId is refused on upload ticket creation.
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
      width: 640,
      height: 360,
      durationMs: 4200,
      posterAssetId: poster.id,
    })

    // Non-image asset (the video itself) cannot be used as another video's poster.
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

    // Sibling brand uploading the exact same video bytes must NOT inherit Brand A's posterAssetId.
    const siblingVideo = await uploadRaw(sibling.id, videoBytes, 'video/mp4', { name: 'Sibling.mp4' })
    expect(siblingVideo.mediaKind).toBe('video')
    expect(siblingVideo.posterAssetId).toBeNull()

    // Thumbnail for Brand A's video resolves to its poster image (12x10), not the 320x180 placeholder.
    const thumbLink = SignedLink.parse(
      (await call('a', 'GET', `/brands/${brand.id}/assets/${video.id}/thumbnail`)).json,
    )
    const thumbBytes = new Uint8Array(await (await fetch(thumbLink.url)).arrayBuffer())
    expect(readImageHeader(thumbBytes)).toMatchObject({ width: 12, height: 10 })

    // M4A with `isom` brand uploaded as `audio/mp4` uses the upload MIME hint and records as audio.
    const audioBytes = isoBmff(`${run}-m4a-1`, 'isom')
    const audio = await uploadRaw(brand.id, audioBytes, 'audio/mp4', { name: 'Voice.m4a', durationMs: 3100 })
    expect(audio).toMatchObject({ contentType: 'audio/mp4', mediaKind: 'audio', durationMs: 3100 })
  })

  it('rejects PATCH on soft-deleted assets, enforces per-type byte limits on record, and skips storage.get for media thumbnails', async () => {
    const { asset } = await uploadImage('a', brand.id, png(8, 8, `${run}-soft-del`), 'Temp.png')
    expect((await call('a', 'DELETE', `/brands/${brand.id}/assets/${asset.id}`)).status).toBe(204)
    expect((await call('a', 'PATCH', `/brands/${brand.id}/assets/${asset.id}`, { name: 'Ghost' })).status).toBe(404)

    // Oversized image (>30 MB) is refused even if uploaded under a higher-cap media upload ticket.
    const hugePng = new Uint8Array(MAX_UPLOAD_BYTES + 1)
    hugePng.set(png(4, 4, `${run}-oversize`), 0)
    const hugeHash = sha256(hugePng)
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
    await expect(recordAsset(db, fakeStorage, workspace.id, brand.id, hugeHash, 'Huge.png', hugePng)).rejects.toThrow(
      InvalidUpload,
    )
    expect(deleteSpy).toHaveBeenCalledTimes(1)

    // ensureThumbnail on a video asset must render its placeholder without downloading the original bytes.
    const videoStub: AssetSummary = {
      id: 'stub-video',
      brandId: brand.id,
      projectId: null,
      designId: null,
      boardId: null,
      folderId: null,
      sha256: '1'.repeat(64),
      contentType: 'video/mp4',
      mediaKind: 'video',
      durationMs: 2000,
      posterAssetId: null,
      byteSize: 1000,
      width: 640,
      height: 360,
      name: 'Stub.mp4',
      tags: [],
      createdAt: new Date().toISOString(),
    }
    await ensureThumbnail(fakeStorage, workspace.id, videoStub)
    expect(fakeStorage.get).not.toHaveBeenCalled()
    expect(fakeStorage.put).toHaveBeenCalledTimes(1)
  })

  it('preserves video mediaKind, durationMs, and brand-local posterAssetId when starting a workspace template in another brand', async () => {
    const { asset: poster } = await uploadImage('a', brand.id, png(16, 9, `${run}-tpl-poster`), 'TplPoster.png')
    const video = await uploadRaw(brand.id, isoBmff(`${run}-tpl-video`), 'video/mp4', {
      name: 'TplClip.mp4',
      width: 640,
      height: 360,
      durationMs: 5500,
      posterAssetId: poster.id,
    })

    const tplContent = {
      meta: { designId: 'any', name: 'Video tpl' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: { sq: { pageId: 'p1', name: 'Square', width: 400, height: 400, x: 0, y: 0, fills: [], order: 'a0' } },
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
            fills: [{ type: 'video', assetId: video.id, fit: 'fill' }],
          },
        },
      },
    }

    const tplRes = await call('a', 'POST', `/brands/${brand.id}/templates`, {
      name: `Video template ${run}`,
      scope: 'workspace',
      content: tplContent,
    })
    expect(tplRes.status).toBe(201)
    const tpl = TemplateSummary.parse(tplRes.json)

    const startedRes = await call('a', 'POST', `/brands/${sibling.id}/templates/${tpl.id}/designs`, {})
    expect(startedRes.status).toBe(201)
    DesignSummary.parse(startedRes.json)

    const siblingAssets = AssetSummary.array().parse((await call('a', 'GET', `/brands/${sibling.id}/assets`)).json)
    const copiedVideo = siblingAssets.find((a) => a.sha256 === video.sha256)
    const copiedPoster = siblingAssets.find((a) => a.sha256 === poster.sha256)
    expect(copiedVideo).toMatchObject({
      contentType: 'video/mp4',
      mediaKind: 'video',
      durationMs: 5500,
      posterAssetId: copiedPoster?.id,
    })
    expect(copiedVideo?.posterAssetId).not.toBe(poster.id)
  })
})
