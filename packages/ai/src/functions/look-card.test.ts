// The card call as the lab sent it: its words, and each design's pictures, labels and views.
import { describe, expect, it } from 'vitest'

import { FullRead } from '@dazbee/schema'

import { readOf } from '../features/test-brand-scan.ts'
import { cardCall, type CardDesign, spacedJson } from './look-card.ts'

/** The `n`th design: a paid ad, once made, unless `more` says otherwise. */
function design(n: number, more: Partial<CardDesign> = {}): CardDesign {
  return {
    source: 'meta',
    notes: `note ${n}`,
    fullRead: FullRead.parse(readOf(n, `Headline ${n}`)),
    versions: 1,
    varies: [],
    picture: `picture ${n}`,
    others: [],
    slides: [],
    ...more,
  }
}

describe('cardCall', () => {
  it('shows the first twelve designs in full with their notes, versions and slides, and the rest small', () => {
    const designs = Array.from({ length: 13 }, (_, i) => design(i + 1))
    designs[0] = design(1, { versions: 4, varies: ['colours'], others: ['other a', 'other b', 'other c'] })
    designs[1] = design(2, { source: 'instagram', slides: ['slide a', 'slide b'] })
    designs[12] = design(13, { versions: 2, varies: ['words'], others: ['other d'], slides: ['slide c'] })
    const call = cardCall(
      'Brand',
      { name: 'Studio', whatMakesIt: 'packs', backdrops: { 'mid colour': 13 } },
      designs,
      'rules',
    )
    if (call.kind !== 'text') throw new Error('a card call is text')

    expect(call.prompt).toBe(
      "Brand: Brand. Style: Studio — packs. 13 of the brand's designs use it (12 paid ads, 1 posts; a design made " +
        'several times counts once); all are shown, the clearest and most proven first in full detail. Their ' +
        'backdrops, measured across all 13: 13 mid colour.',
    )
    expect(call.pictures.slice(0, 6)).toEqual(['picture 1', 'other a', 'other b', 'picture 2', 'slide a', 'slide b'])
    expect(call.labels?.slice(1, 6)).toEqual([
      'Item 1, the same design again (colours)',
      'Item 1, the same design again (colours)',
      `Item 2 (note 2). Notes read from it: ${spacedJson(designs[1]?.fullRead)}`,
      'Item 2, slide 2',
      'Item 2, slide 3',
    ])
    expect(call.labels?.[0]?.startsWith('Item 1 (note 1; made 4 times (colours)). Notes read from it: {"')).toBe(true)
    // The thirteenth is shown small, without its notes read, its versions or slides.
    expect(call.pictures.at(-1)).toBe('picture 13')
    expect(call.labels?.at(-1)).toBe('Item 13 (note 13; made 2 times (words))')
    expect(call.views?.at(-1)).toEqual({ side: 384, detail: 'low' })
    expect(call.views?.slice(0, -1).every((view) => view.side === 1024 && view.detail === 'high')).toBe(true)
  })
})

describe('spacedJson', () => {
  it('writes JSON as Python’s json.dumps does, a space after each comma and colon, letters kept', () => {
    expect(spacedJson({ a: [1, 'é', { b: null }], c: true })).toBe('{"a": [1, "é", {"b": null}], "c": true}')
  })
})
