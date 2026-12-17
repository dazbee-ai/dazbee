import { describe, expect, it } from 'vitest'

import { BrandScanProgress, ScanTile, StoredScanProgress } from './brand-scan-progress.ts'
import { PAST_AD_SOURCES } from './past-ads.ts'

describe('BrandScanProgress', () => {
  it('takes a tile from every place a past ad comes from, and no other', () => {
    expect(ScanTile.shape.source.options).toEqual([...PAST_AD_SOURCES])
  })

  it('reads a stored progress without where its pictures are stored', () => {
    const stored = StoredScanProgress.parse({
      step: 'screening',
      colours: ['#7a2a4f'],
      logo: 0,
      looks: [],
      tiles: [{ key: 'meta:1', source: 'meta', picture: 1, pastAdId: null, setAside: false, lead: null, look: null }],
      pictures: ['workspaces/w/temporary/j/logo', 'workspaces/w/temporary/j/1'],
    })
    expect(BrandScanProgress.parse(stored)).not.toHaveProperty('pictures')
  })
})
