import { describe, expect, it } from 'vitest'

import { filterAssets, isCutoutAsset, libraryShows, splitColumns } from './asset-filter.ts'

describe('asset-filter', () => {
  it('splits user vs AI assets, filters/sorts true media-type categories, and balances masonry columns', () => {
    const photo = { id: 'p1', name: 'Pour over', tags: ['coffee'], contentType: 'image/jpeg' as const }
    const cutout = { id: 'c1', name: 'Bean cutout', tags: ['cutout'], contentType: 'image/png' as const }
    const vector = { id: 'v1', name: 'Icon mark', tags: [], contentType: 'image/svg+xml' as const }
    const video = {
      id: 'vid1',
      name: 'Intro clip',
      tags: [],
      contentType: 'video/mp4' as const,
      mediaKind: 'video' as const,
    }
    const audio = {
      id: 'aud1',
      name: 'Jingle',
      tags: [],
      contentType: 'audio/mpeg' as const,
      mediaKind: 'audio' as const,
    }
    const ai = { id: 'a1', name: 'Generated', tags: ['ai'], contentType: 'image/png' as const }
    const filedAi = { id: 'a2', name: 'Saved take', tags: ['ai'], contentType: 'image/png' as const, folderId: 'f1' }
    const all = [photo, cutout, vector, video, audio, ai, filedAi]

    expect(libraryShows([photo, ai, filedAi], false)).toEqual([photo, filedAi])
    expect(libraryShows([photo, ai, filedAi], true)).toEqual([ai, filedAi])
    expect(libraryShows([photo, ai], 'all')).toEqual([photo, ai])
    expect([isCutoutAsset(cutout), isCutoutAsset(vector), isCutoutAsset(photo)]).toEqual([true, true, false])

    const ids = (opts: Parameters<typeof filterAssets>[1]) => filterAssets(all, opts).map((a) => a.id)
    expect(ids({ category: 'all' })).toEqual(['p1', 'c1', 'v1', 'vid1', 'aud1', 'a2'])
    expect(ids({ category: 'images' })).toEqual(['p1', 'c1', 'a2'])
    expect(ids({ category: 'vectors' })).toEqual(['v1'])
    expect(ids({ category: 'videos' })).toEqual(['vid1'])
    expect(ids({ category: 'audio' })).toEqual(['aud1'])
    expect(ids({ category: 'all', madeWithAi: true })).toEqual(['a1', 'a2'])
    expect(ids({ category: 'all', sort: 'name' })).toEqual(['c1', 'v1', 'vid1', 'aud1', 'p1', 'a2'])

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
