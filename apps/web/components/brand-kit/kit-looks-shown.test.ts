import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { BrandLooks, type LookPastAdView } from '@dazbee/schema'

import {
  adTag,
  designsLeft,
  layoutDesigns,
  looksInOrder,
  looksNotice,
  paidAdsOf,
  PEEK,
  peekOf,
  type ShownLook,
  type ShownLooks,
} from './kit-looks-shown.ts'

/** The Whole Truth's looks, as the brand kit lab built them. */
const LAB = BrandLooks.parse(
  (
    JSON.parse(
      readFileSync(
        new URL('../../../../packages/schema/src/fixtures/brand-looks-wholetruth.json', import.meta.url),
        'utf8',
      ),
    ) as { kit: unknown }
  ).kit,
)

/** A kit with `looks`, nothing off. */
const kitOf = (looks: ShownLook[], off: string[] = []): ShownLooks => ({ ...LAB, looks, off })

/** A look of the lab's with `changes`. */
const lookOf = (changes: Partial<ShownLook>): ShownLook => ({ ...(LAB.looks[0] as ShownLook), ...changes })

const design = (id: string, changes: Partial<LookPastAdView> = {}): LookPastAdView => ({
  id,
  assetId: `asset-${id}`,
  source: 'meta',
  link: null,
  daysRunning: 30,
  repeats: 0,
  lookId: null,
  removed: false,
  ...changes,
})

const layout = (pastAds: string[]) => ({ ...(LAB.looks[0]?.layouts[0] as ShownLook['layouts'][number]), pastAds })

describe('looksInOrder', () => {
  it('puts the looks with most paid ads first, then most designs, each keeping the colour of its place in the kit', () => {
    const looks = kitOf(
      [
        lookOf({ id: 'a', adShare: 0.2, designs: 9 }),
        lookOf({ id: 'b', adShare: 0.5, designs: 2 }),
        lookOf({ id: 'c', adShare: 0.2, designs: 12 }),
      ],
      ['c'],
    )
    expect(looksInOrder(looks).map(({ look, colour, off }) => [look.id, colour, off])).toEqual([
      ['b', 'var(--chart-2)', false],
      ['c', 'var(--chart-3)', true],
      ['a', 'var(--chart-1)', false],
    ])
  })
})

describe('paidAdsOf', () => {
  it('sums the paid ads of every look, and is 0 for a brand with posts only', () => {
    expect(paidAdsOf(kitOf([lookOf({ ads: 7 }), lookOf({ ads: 3 })]))).toBe(10)
    expect(paidAdsOf(kitOf([lookOf({ ads: 0, posts: 12 })]))).toBe(0)
  })
})

describe('adTag', () => {
  it('tags an Instagram post a post and a Meta or LinkedIn ad an ad with its days, when they are known', () => {
    expect(adTag(design('a', { source: 'instagram', daysRunning: 40 }))).toEqual({ kind: 'post' })
    expect(adTag(design('b', { source: 'meta', daysRunning: 128 }))).toEqual({ kind: 'ad', days: 128 })
    expect(adTag(design('c', { source: 'linkedin', daysRunning: null }))).toEqual({ kind: 'ad', days: null })
  })
})

describe('layoutDesigns', () => {
  it('shows a layout’s designs in its order, the removed ones too, and skips one the page doesn’t have', () => {
    const designs = new Map([design('a'), design('b', { removed: true })].map((d) => [d.id, d]))
    expect(layoutDesigns(layout(['b', 'gone', 'a']), designs).map((d) => d.id)).toEqual(['b', 'a'])
  })
})

describe('peekOf', () => {
  it('shows each design of the look once, across its layouts, none removed', () => {
    const designs = new Map([design('a'), design('b', { removed: true }), design('c')].map((d) => [d.id, d]))
    const look = lookOf({ layouts: [layout(['a', 'b']), layout(['a', 'c'])] })
    expect(peekOf(look, designs).map((d) => d.id)).toEqual(['a', 'c'])
  })

  it('shows at most a row’s worth of designs', () => {
    const ids = Array.from({ length: PEEK + 5 }, (_, i) => `d${i}`)
    const designs = new Map(ids.map((id) => [id, design(id)]))
    expect(peekOf(lookOf({ layouts: [layout(ids)] }), designs)).toHaveLength(PEEK)
  })
})

describe('designsLeft', () => {
  it('counts a look’s designs less those removed, each once though two layouts show it', () => {
    const designs = new Map([design('a'), design('b', { removed: true }), design('c')].map((d) => [d.id, d]))
    const look = lookOf({ designs: 3, layouts: [layout(['a', 'b']), layout(['b', 'c'])] })
    expect(designsLeft(look, designs)).toBe(2)
    expect(designsLeft(lookOf({ designs: 3, layouts: [layout(['a', 'c'])] }), designs)).toBe(3)
  })
})

describe('looksNotice', () => {
  it('says no looks were found, every look is off, or nothing', () => {
    expect(looksNotice(kitOf([]))).toBe('none')
    expect(looksNotice(kitOf([lookOf({ id: 'a' }), lookOf({ id: 'b' })], ['a', 'b']))).toBe('all-off')
    expect(looksNotice(kitOf([lookOf({ id: 'a' }), lookOf({ id: 'b' })], ['a']))).toBeNull()
  })
})
