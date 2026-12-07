import { describe, expect, it } from 'vitest'

import { filterAssets, isCutoutAsset, isLogoAsset, libraryShows, splitColumns } from './asset-filter.ts'

describe('asset-filter', () => {
  it('splits user vs AI assets, classifies logos/cutouts, filters/sorts categories, and balances masonry columns', () => {
    const photo = { id: 'p1', name: 'Pour over', tags: ['coffee'], contentType: 'image/jpeg' as const }
    const cutout = { id: 'c1', name: 'Bean cutout', tags: ['cutout'], contentType: 'image/png' as const }
    const vector = { id: 'v1', name: 'Icon mark', tags: [], contentType: 'image/svg+xml' as const }
    const logo = { id: 'l1', name: 'Primary mark', tags: [], contentType: 'image/png' as const }
    const ai = { id: 'a1', name: 'Generated', tags: ['ai'], contentType: 'image/png' as const }
    const all = [photo, cutout, vector, logo, ai]

    expect(libraryShows([logo, ai], false)).toEqual([logo])
    expect(libraryShows([logo, ai], true)).toEqual([ai])
    expect([isLogoAsset(logo, 'l1'), isLogoAsset(photo, 'l1')]).toEqual([true, false])
    expect([isCutoutAsset(cutout), isCutoutAsset(vector), isCutoutAsset(photo)]).toEqual([true, true, false])

    const ids = (opts: Parameters<typeof filterAssets>[1]) =>
      filterAssets(all, { logoAssetId: 'l1', ...opts }).map((a) => a.id)
    expect(ids({ category: 'all' })).toEqual(['p1', 'c1', 'v1', 'l1'])
    expect(ids({ category: 'photos' })).toEqual(['p1'])
    expect(ids({ category: 'cutouts' })).toEqual(['c1', 'v1'])
    expect(ids({ category: 'logos' })).toEqual(['l1'])
    expect(ids({ category: 'all', sort: 'name' })).toEqual(['c1', 'v1', 'p1', 'l1'])

    const [left, right] = splitColumns(
      [
        { id: 'tall', aspect: 0.5 },
        { id: 'sq1', aspect: 1 },
        { id: 'sq2', aspect: 1 },
        { id: 'wide', aspect: 2 },
      ],
      (i) => i.aspect,
    )
    expect(left.map((i) => i.id)).toEqual(['tall', 'wide'])
    expect(right.map((i) => i.id)).toEqual(['sq1', 'sq2'])
  })
})
