// Unit tests for extracting displayable products from a brand's Products feed (#492).
import { describe, expect, it } from 'vitest'

import type { FeedDetail } from '@dazbee/schema'

import { extractFeedProducts } from './use-brand-products.ts'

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
