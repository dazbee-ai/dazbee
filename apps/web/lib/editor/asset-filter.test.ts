import { describe, expect, it } from 'vitest'

import { filterAssets, isCutoutAsset, isLogoAsset, libraryShows, splitColumns } from './asset-filter.ts'

describe('libraryShows', () => {
  const mine = { id: 'mine', tags: ['logo'] }
  const made = { id: 'made', tags: ['ai'] }

  it('lists the person’s own images, and the AI’s under Made with AI', () => {
    expect(libraryShows([mine, made], false)).toEqual([mine])
    expect(libraryShows([mine, made], true)).toEqual([made])
  })
})

describe('filterAssets', () => {
  const photo = { id: 'p1', name: 'Pour over', tags: ['coffee'], contentType: 'image/jpeg' as const }
  const cutout = { id: 'c1', name: 'Bean cutout', tags: ['cutout'], contentType: 'image/png' as const }
  const vector = { id: 'v1', name: 'Icon mark', tags: [], contentType: 'image/svg+xml' as const }
  const logo = { id: 'l1', name: 'Primary mark', tags: [], contentType: 'image/png' as const }
  const ai = { id: 'a1', name: 'Generated', tags: ['ai'], contentType: 'image/png' as const }
  const all = [photo, cutout, vector, logo, ai]

  it('identifies logos and cut-outs accurately', () => {
    expect(isLogoAsset(logo, 'l1')).toBe(true)
    expect(isLogoAsset(photo, 'l1')).toBe(false)
    expect(isCutoutAsset(cutout)).toBe(true)
    expect(isCutoutAsset(vector)).toBe(true)
    expect(isCutoutAsset(photo)).toBe(false)
  })

  it('filters by category and sorts by name', () => {
    expect(filterAssets(all, { category: 'all', logoAssetId: 'l1' }).map((a) => a.id)).toEqual(['p1', 'c1', 'v1', 'l1'])
    expect(filterAssets(all, { category: 'photos', logoAssetId: 'l1' }).map((a) => a.id)).toEqual(['p1'])
    expect(filterAssets(all, { category: 'cutouts', logoAssetId: 'l1' }).map((a) => a.id)).toEqual(['c1', 'v1'])
    expect(filterAssets(all, { category: 'logos', logoAssetId: 'l1' }).map((a) => a.id)).toEqual(['l1'])
    expect(filterAssets(all, { category: 'all', sort: 'name', logoAssetId: 'l1' }).map((a) => a.id)).toEqual([
      'c1',
      'v1',
      'p1',
      'l1',
    ])
  })
})

describe('splitColumns', () => {
  it('balances two columns by inverse aspect ratio', () => {
    const items = [
      { id: 'tall', aspect: 0.5 }, // h = 2.0 -> left (2.0)
      { id: 'sq1', aspect: 1 }, // h = 1.0 -> right (1.0)
      { id: 'sq2', aspect: 1 }, // h = 1.0 -> right (2.0)
      { id: 'wide', aspect: 2 }, // h = 0.5 -> left (2.5)
    ]
    const [left, right] = splitColumns(items, (i) => i.aspect)
    expect(left.map((i) => i.id)).toEqual(['tall', 'wide'])
    expect(right.map((i) => i.id)).toEqual(['sq1', 'sq2'])
  })
})
