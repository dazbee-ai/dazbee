// Feed product resolution for Board rounds (Spec B, #488): extracts facts and photo key for a
// brand's own feed row and refuses rows from other brands or missing rows.
import { createHash } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { assets, brands, feedRows, feeds, newId } from '@dazbee/db'
import { originalKey } from '@dazbee/storage'

import { db, workspace } from '../test-api.ts'
import { resolvePickedProduct } from './picked-product.ts'
import { StartRefused } from './start-job.ts'

describe('resolvePickedProduct', () => {
  it('returns the row facts and photo storage key for a feed row owned by the brand', async () => {
    const brandId = newId()
    const otherBrandId = newId()
    await db.insert(brands).values([
      { id: brandId, workspaceId: workspace.id, name: 'Solis Drinks' },
      { id: otherBrandId, workspaceId: workspace.id, name: 'Other Brand' },
    ])
    const sha256 = createHash('sha256').update(`photo-${brandId}`).digest('hex')
    const photoAssetId = newId()
    await db.insert(assets).values({
      id: photoAssetId,
      workspaceId: workspace.id,
      brandId,
      name: 'Festive 12-pack',
      sha256,
      contentType: 'image/png',
      byteSize: 1200,
      width: 800,
      height: 800,
      tags: ['product'],
    })
    const feedId = newId()
    const rowId = newId()
    await db.insert(feeds).values({
      id: feedId,
      workspaceId: workspace.id,
      brandId,
      name: 'Products',
      fromScan: true,
      variables: [
        { id: 'product', name: 'Product', type: 'text' },
        { id: 'option', name: 'Option', type: 'text' },
        { id: 'price', name: 'Price', type: 'text' },
        { id: 'photo', name: 'Photo', type: 'image' },
      ],
    })
    await db.insert(feedRows).values({
      id: rowId,
      feedId,
      position: 0,
      values: { product: 'Festive Pack', option: '12 cans', price: '₹899', photo: photoAssetId },
    })

    const resolved = await resolvePickedProduct(db, workspace.id, brandId, { feedId, rowId })
    expect(resolved).toEqual({
      name: 'Festive Pack',
      facts: ['Product: Festive Pack', 'Option: 12 cans', 'Price: ₹899'],
      photoKey: originalKey(workspace.id, sha256),
    })

    // Cross-brand access is refused with 404.
    await expect(resolvePickedProduct(db, workspace.id, otherBrandId, { feedId, rowId })).rejects.toThrow(StartRefused)
    // Missing row is refused with 404.
    await expect(resolvePickedProduct(db, workspace.id, brandId, { feedId, rowId: newId() })).rejects.toThrow(
      StartRefused,
    )
  })
})
