import { describe, expect, it } from 'vitest'

import { MAX_SVG_BYTES, MAX_UPLOAD_BYTES } from '@dazbee/schema'

import { artworkFiles, artworkOf, artworks } from './artwork.ts'
import { ARTWORK_SET_IDS, ARTWORK_SETS, type ArtworkKind } from './artwork-sets.ts'
import { topicsOf } from './illustration-topics.ts'
import { illustrationOf, illustrations } from './illustrations.ts'
import { findGraphic, listGraphics, searchGraphics, searchGraphicsPage } from './search.ts'
import { ILLUSTRATION_SET_IDS, ILLUSTRATION_SETS } from './sets.ts'

describe('searchGraphics, findGraphic and pagination', () => {
  it('ranks exact icon matches round-robin across sets, matches multi-word/tags/plurals, respects set/limit and empty queries', () => {
    const star = searchGraphics('star', { kind: 'icon', limit: 4 }).map(({ id }) => id)
    expect(star.slice(0, 2)).toEqual(['tabler/star', 'phosphor/star'])
    expect(star.map((id) => id.split('/')[0])).toEqual(['tabler', 'phosphor', 'tabler', 'phosphor'])

    const arrows = searchGraphics('arrow right', { limit: 30 })
    expect(arrows.length).toBeGreaterThan(0)
    for (const { name, tags } of arrows) {
      const words = `${name} ${tags.join(' ')}`
      expect(words).toContain('arrow')
      expect(words).toContain('right')
    }

    expect(searchGraphics('trolley', { limit: 5, set: 'tabler' }).map(({ name }) => name)).toContain('shopping-cart')
    expect(searchGraphics('carts', { kind: 'icon', limit: 5 }).map(({ name }) => name)).toContain('shopping-cart')

    const phosphor = searchGraphics('arrow', { limit: 7, set: 'phosphor' })
    expect(phosphor).toHaveLength(7)
    expect(phosphor.every(({ set }) => set === 'phosphor')).toBe(true)

    expect(searchGraphics(' - ', { limit: 5 })).toEqual([])
    expect(searchGraphics('zzqqxx', { limit: 5 })).toEqual([])
  })

  it('filters by kind (icon, sticker, mixed) and finds every sticker set', () => {
    const first = (query: string) => searchGraphics(query, { kind: 'sticker', limit: 1 })[0]
    expect(first('rocket')).toMatchObject({ id: 'fluent-emoji/rocket', kind: 'sticker', styles: ['3d', 'flat'] })
    expect(first('standing peep')).toMatchObject({ set: 'open-peeps', styles: ['drawing'] })
    expect(first('humaaan')).toMatchObject({ set: 'humaaans', styles: ['drawing'] })
    expect(first('coffee doodle')).toMatchObject({ id: 'open-doodles/coffee' })

    const mixed = searchGraphics('person', { limit: 30 })
    expect([...new Set(mixed.map(({ kind }) => kind))]).toEqual(expect.arrayContaining(['icon', 'sticker']))
    expect([...new Set(mixed.map(({ set }) => set))]).toEqual(
      expect.arrayContaining(['tabler', 'phosphor', 'fluent-emoji', 'open-peeps', 'humaaans', 'open-doodles']),
    )

    expect(searchGraphics('heart', { kind: 'icon', limit: 50 }).every(({ kind }) => kind === 'icon')).toBe(true)
    const stickers = searchGraphics('heart', { kind: 'sticker', limit: 50 })
    expect(stickers.length).toBeGreaterThan(0)
    expect(stickers.every(({ kind }) => kind === 'sticker')).toBe(true)
  })

  it('searches illustrations with unDraw first, exact/plural/topic ranking, whole-word matching and set styles', () => {
    for (const word of ['delivery', 'payment', 'team', 'food', 'app']) {
      const found = searchGraphics(word, { kind: 'illustration', limit: 30 })
      expect(found[0]?.set, word).toBe('undraw')
      expect(new Set(found.map(({ set }) => set)), word).toEqual(new Set(ILLUSTRATION_SET_IDS))
      expect(
        found.every(({ kind }) => kind === 'illustration'),
        word,
      ).toBe(true)
    }

    const first = (query: string) => searchGraphics(query, { set: 'undraw', limit: 1 })[0]?.name
    expect(first('delivery')).toBe('delivery')
    expect(first('payment')).toBe('payments')
    expect(searchGraphics('food', { set: 'undraw', limit: 30 }).map(({ name }) => name)).toEqual(
      expect.arrayContaining(['breakfast', 'cooking']),
    )
    expect(
      searchGraphics('app', { kind: 'illustration', limit: 50 }).some(({ name }) => name.startsWith('apple')),
    ).toBe(false)
    for (const set of ILLUSTRATION_SET_IDS)
      for (const found of searchGraphics('team', { set, limit: 5 }))
        expect(found.styles).toEqual([ILLUSTRATION_SETS[set].style])
  })

  it('searches every artwork kind with round-robin Streamline sets and expected styles', () => {
    const queries: [string, ArtworkKind, string][] = [
      ['laptop', 'object', 'laptop'],
      ['rocket', '3d', 'rocket'],
      ['burst', 'shape', 'burst'],
      ['arrow', 'accent', 'arrow'],
      ['sparkle', 'effect', 'sparkle'],
      ['waves', 'background', 'wave'],
    ]
    for (const [query, kind, word] of queries) {
      const found = searchGraphics(query, { kind, limit: 20 })
      expect(found.length, `${kind}:${query}`).toBeGreaterThan(0)
      for (const graphic of found) {
        expect(graphic.kind).toBe(kind)
        expect([graphic.name, ...graphic.tags].join(' ')).toMatch(new RegExp(`(^|[^a-z])${word}`))
      }
    }

    expect(
      searchGraphics('laptop', { kind: 'object', limit: 4 })
        .slice(0, 3)
        .map(({ set }) => set),
    ).toEqual(['streamline-kameleon', 'streamline-plump', 'streamline-freehand'])
    expect(searchGraphics('rocket', { kind: '3d', limit: 1 })[0]?.styles).toEqual(ARTWORK_SETS['3dicons'].styles)
    expect(searchGraphics('waves', { kind: 'background', limit: 1 })[0]?.styles).toEqual(['pattern'])
  })

  it('finds graphics by id, rejects malformed/prototype ids, and paginates listGraphics and searchGraphicsPage', () => {
    expect(findGraphic('tabler/star')).toMatchObject({
      kind: 'icon',
      set: 'tabler',
      name: 'star',
      styles: ['outline', 'filled'],
    })
    expect(findGraphic('phosphor/star')?.styles).toEqual(['regular', 'thin', 'light', 'bold', 'fill', 'duotone'])
    expect(findGraphic('fluent-emoji/thumbs-up')).toMatchObject({ kind: 'sticker', styles: ['3d', 'flat'] })
    expect(findGraphic('open-doodles/coffee')).toMatchObject({ kind: 'sticker', styles: ['drawing'] })
    for (const id of [
      'material/star',
      'tabler/no-such-icon',
      'tabler',
      'tabler/star/extra',
      '/star',
      'constructor/x',
      'fluent-emoji/../tabler',
    ])
      expect(findGraphic(id)).toBeUndefined()

    const list1 = listGraphics({ kind: 'icon', offset: 0, limit: 10 })
    const list2 = listGraphics({ kind: 'icon', offset: 10, limit: 10 })
    expect(list1.total).toBeGreaterThan(5000)
    expect(list2.total).toBe(list1.total)
    expect(list1.items.slice(0, 4).map(({ set }) => set)).toEqual(['tabler', 'phosphor', 'tabler', 'phosphor'])
    const listIds = new Set(list1.items.map(({ id }) => id))
    expect(list2.items.every(({ id }) => !listIds.has(id))).toBe(true)

    const page1 = searchGraphicsPage('arrow', { kind: 'icon', offset: 0, limit: 12 })
    const page2 = searchGraphicsPage('arrow', { kind: 'icon', offset: 12, limit: 12 })
    expect(page1.total).toBeGreaterThan(24)
    expect(page2.total).toBe(page1.total)
    const searchIds = new Set(page1.items.map(({ id }) => id))
    expect(page2.items.every(({ id }) => !searchIds.has(id))).toBe(true)
  })
})

describe('artwork and illustration catalogs', () => {
  it('validates artworks, artworkOf and artworkFiles metadata and upload limits', () => {
    const all = artworks()
    for (const set of ARTWORK_SET_IDS) {
      const listed = all.filter((each) => each.set === set)
      expect(listed.length).toBeGreaterThan(20)
      for (const { files, tags } of listed) {
        expect(Object.keys(files)).toEqual(ARTWORK_SETS[set].styles)
        expect(tags.length).toBeGreaterThan(0)
      }
    }
    const [first] = all
    expect(first && artworkOf(first.set, first.name)).toEqual(first)
    expect(artworkOf('coolshapes', 'no-such-shape')).toBeUndefined()

    const files = artworkFiles()
    expect(files.length).toBe(all.reduce((sum, { files: each }) => sum + Object.keys(each).length, 0))
    for (const { set, sha256, byteSize, width, height, blend } of files) {
      expect(sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(byteSize).toBeGreaterThan(0)
      expect(byteSize).toBeLessThanOrEqual(ARTWORK_SETS[set].format === 'svg' ? MAX_SVG_BYTES : MAX_UPLOAD_BYTES)
      expect(Math.min(width, height)).toBeGreaterThan(0)
      if (blend) expect(ARTWORK_SETS[set].kind).toBe('effect')
    }
  })

  it('validates illustrations, illustrationOf and topicsOf', () => {
    const all = illustrations()
    for (const set of ILLUSTRATION_SET_IDS) expect(all.filter((each) => each.set === set).length).toBeGreaterThan(400)
    expect(all.filter(({ set }) => set === 'undraw').length).toBeGreaterThan(1300)
    for (const { source, sha256, byteSize, width, height, tags, topics } of all) {
      expect(source).toMatch(/^(svgs\/[^/]+\.svg|https:\/\/[^\s]+\.svg)$/)
      expect(sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(byteSize).toBeGreaterThan(0)
      expect(byteSize).toBeLessThanOrEqual(MAX_SVG_BYTES)
      expect(Math.min(width, height)).toBeGreaterThan(0)
      expect(tags.length).toBeGreaterThan(0)
      expect(topics.every((topic) => !tags.includes(topic))).toBe(true)
    }

    expect(illustrationOf('undraw', 'delivery')).toMatchObject({ set: 'undraw', source: 'svgs/delivery.svg' })
    expect(illustrationOf('undraw', 'no-such-scene')).toBeUndefined()

    expect(topicsOf(['breakfast'])).toEqual(['food'])
    expect(topicsOf(['Mobile', 'Pay'])).toEqual(expect.arrayContaining(['app', 'payment']))
    expect(topicsOf(['ice', 'cream'])).toEqual(['food'])
    expect(topicsOf(['delivery'])).toEqual(['delivery'])
    expect(topicsOf(['apple'])).toEqual([])
  })
})
