import { describe, expect, it } from 'vitest'

import type { PastAdView } from '@dazbee/schema'

import { pastAdsShown } from './past-ads-shown.ts'

const ad = (id: string): PastAdView => ({ id, assetId: `asset-${id}`, source: 'meta', link: null, startedAt: null })

describe('pastAdsShown', () => {
  it('marks an ad removed on the page while the brand still lists it, and counts it out', () => {
    const { shown, count } = pastAdsShown([ad('a'), ad('b'), ad('c')], [ad('b')])
    expect(shown.map((s) => [s.ad.id, s.removed])).toEqual([
      ['a', false],
      ['b', true],
      ['c', false],
    ])
    expect(count).toBe(2)
  })

  it('keeps an ad removed on the page, with Undo, once the brand no longer lists it', () => {
    const { shown, count } = pastAdsShown([ad('a')], [ad('b')])
    expect(shown.map((s) => [s.ad.id, s.removed])).toEqual([
      ['a', false],
      ['b', true],
    ])
    expect(count).toBe(1)
  })
})
