// Unit tests for reading displayable products from a brand's Products feed, narrowing them by a
// search, and the chip and feed row a picked one is sent as.
import { describe, expect, it } from 'vitest'

import type { FeedDetail } from '@dazbee/schema'

import {
  type BrandFeedProduct,
  extractFeedProducts,
  matchProducts,
  pickedProductOf,
  productChipOf,
  productKey,
} from './brand-products.ts'

function product(rowId: string, name: string, option = '', photoAssetId: string | null = null): BrandFeedProduct {
  return { feedId: 'feed-1', rowId, feedName: 'Products', name, option, price: '', photoAssetId }
}

describe('extractFeedProducts', () => {
  it('reads product name, option, price/currency, and photo asset id keyed by variable id', () => {
    const feed: FeedDetail = {
      id: 'feed-1',
      name: 'Products',
      variables: [
        { id: 'v_prod', name: 'Product', type: 'text' },
        { id: 'v_opt', name: 'Option', type: 'text' },
        { id: 'v_price', name: 'Price', type: 'text' },
        { id: 'v_curr', name: 'Currency', type: 'text' },
        { id: 'v_photo', name: 'Photo', type: 'image' },
      ],
      rows: [
        {
          id: 'row-1',
          values: {
            v_prod: 'Cold Brew 6-Pack',
            v_opt: 'Original',
            v_price: '799',
            v_curr: 'INR',
            v_photo: 'asset-photo-1',
          },
        },
      ],
      createdAt: '2026-12-15T00:00:00.000Z',
      updatedAt: '2026-12-15T00:00:00.000Z',
    }
    expect(extractFeedProducts(feed)).toEqual([
      {
        feedId: 'feed-1',
        rowId: 'row-1',
        feedName: 'Products',
        name: 'Cold Brew 6-Pack',
        option: 'Original',
        price: 'INR 799',
        photoAssetId: 'asset-photo-1',
      },
    ])
  })
})

describe('productChipOf', () => {
  it('shows the product’s name, option and photo, and leaves out what it lacks', () => {
    expect(productChipOf(product('row-1', 'Cold Brew', '6-Pack', 'asset-1'))).toEqual({
      kind: 'product',
      feedId: 'feed-1',
      rowId: 'row-1',
      label: 'Cold Brew',
      option: '6-Pack',
      photoAssetId: 'asset-1',
    })
    expect(productChipOf(product('row-2', 'Matcha'))).toEqual({
      kind: 'product',
      feedId: 'feed-1',
      rowId: 'row-2',
      label: 'Matcha',
    })
  })
})

describe('pickedProductOf and productKey', () => {
  it('names the product by its feed and row', () => {
    expect(pickedProductOf(productChipOf(product('row-1', 'Cold Brew')))).toEqual({ feedId: 'feed-1', rowId: 'row-1' })
    expect(productKey(product('row-1', 'Cold Brew'))).toBe('feed-1:row-1')
  })
})

describe('matchProducts', () => {
  const all = [product('a', 'Cold Brew', 'Oat'), product('b', 'Matcha Tin', 'Ceremonial'), product('c', 'Oat Bar')]

  it('keeps every product for an empty search, up to the limit', () => {
    expect(matchProducts(all, '  ').map((p) => p.rowId)).toEqual(['a', 'b', 'c'])
    expect(matchProducts(all, '', 2).map((p) => p.rowId)).toEqual(['a', 'b'])
  })

  it('finds a search in the name or the option, in any case', () => {
    expect(matchProducts(all, 'OAT').map((p) => p.rowId)).toEqual(['a', 'c'])
    expect(matchProducts(all, 'ceremonial').map((p) => p.rowId)).toEqual(['b'])
    expect(matchProducts(all, 'nothing')).toEqual([])
  })
})
