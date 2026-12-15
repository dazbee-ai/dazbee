// The logo a round's drafts are given: a PNG or JPEG kit logo as stored, an SVG one drawn to a PNG and stored once.
import { createHash } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { assets, newId } from '@dazbee/db'
import { readImageHeader } from '@dazbee/schema'
import { originalKey } from '@dazbee/storage'

import { brand, db, storage } from '../test-api.ts'
import { png } from '../test-files.ts'
import { logoPictureKey } from './flow.ts'

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="120" height="40" fill="#1774ff"/></svg>'

/** Stores `bytes` as an asset of the brand of `contentType`; its id. */
async function storeAsset(bytes: Uint8Array, contentType: 'image/png' | 'image/svg+xml') {
  const id = newId()
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  await storage.put(originalKey(brand.workspaceId, sha256), bytes, contentType)
  await db.insert(assets).values({
    id,
    workspaceId: brand.workspaceId,
    brandId: brand.id,
    sha256,
    contentType,
    byteSize: bytes.byteLength,
    width: 120,
    height: 40,
  })
  return { id, key: originalKey(brand.workspaceId, sha256) }
}

describe('logoPictureKey', () => {
  it('gives a PNG logo as stored, and an SVG logo as a PNG drawn from it', async () => {
    const raster = await storeAsset(png(120, 40, 'logo'), 'image/png')
    expect(await logoPictureKey(db, storage, brand.workspaceId, brand.id, raster.id)).toBe(raster.key)

    const vector = await storeAsset(new TextEncoder().encode(SVG), 'image/svg+xml')
    const key = await logoPictureKey(db, storage, brand.workspaceId, brand.id, vector.id)
    expect(key).toBeDefined()
    expect(key).not.toBe(vector.key)
    const drawn = await storage.get(key ?? '')
    expect(drawn && readImageHeader(drawn)?.contentType).toBe('image/png')
    expect(await logoPictureKey(db, storage, brand.workspaceId, brand.id, vector.id)).toBe(key)
  })

  it('gives nothing for a logo of another brand or one missing', async () => {
    const raster = await storeAsset(png(120, 40, 'another logo'), 'image/png')
    expect(await logoPictureKey(db, storage, brand.workspaceId, 'another-brand', raster.id)).toBeUndefined()
    expect(await logoPictureKey(db, storage, brand.workspaceId, brand.id, newId())).toBeUndefined()
  })
})
