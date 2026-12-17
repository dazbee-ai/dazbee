// The looks' rules worked out in code: how much a past ad counts, the designs a brand's past ads make once the
// families call has answered, and the looks kept once the group and assign calls have, with what is counted of each.
import { describe, expect, it } from 'vitest'

import type { FullRead } from '@dazbee/schema'

import { backdropStrengths, type Design, designsOf, keptLooks, strengthOf, weightOf, whereUsed } from './brand-looks.ts'

/** A past ad from `source` that ran `daysRunning` days, named `name`. */
function ad(name: string, source: 'meta' | 'instagram' | 'linkedin', daysRunning: number | null = null) {
  return { name, source, daysRunning }
}

describe('weightOf', () => {
  it('weighs a Meta ad by the days it ran, up to 180, and anything else as 1', () => {
    expect(weightOf(ad('new', 'meta', 0))).toBe(1)
    expect(weightOf(ad('unknown', 'meta'))).toBe(1)
    expect(weightOf(ad('three months', 'meta', 90))).toBe(3)
    expect(weightOf(ad('a year', 'meta', 365))).toBe(5)
    expect(weightOf(ad('post', 'instagram', 400))).toBe(1)
    expect(weightOf(ad('linkedin', 'linkedin', 400))).toBe(1)
  })
})

describe('designsOf', () => {
  const ads = [
    ad('post', 'instagram'),
    ad('short', 'meta', 10),
    ad('long', 'meta', 200),
    ad('linkedin', 'linkedin'),
    ad('alone', 'meta', 50),
  ]

  it('leads each family with its heaviest version, and keeps every ad in no family as a design of its own', () => {
    const designs = designsOf(ads, [{ members: [1, 2, 3], varies: ['colours'], note: 'one design' }])
    expect(designs.map((d) => [d.lead.name, d.repeats.map((r) => r.name)])).toEqual([
      ['long', ['short', 'post']],
      ['linkedin', []],
      ['alone', []],
    ])
  })

  it('leads a tie with the first version, and puts an ad in one family only, ignoring numbers out of range', () => {
    const designs = designsOf(ads, [
      { members: [4, 1, 9], varies: ['words'], note: 'a tie' },
      { members: [1, 5], varies: ['colours'], note: 'one taken' },
      { members: [0, 7], varies: ['colours'], note: 'none in range' },
    ])
    expect(designs.map((d) => [d.lead.name, d.repeats.map((r) => r.name)])).toEqual([
      ['linkedin', ['post']],
      ['alone', []],
      ['short', []],
      ['long', []],
    ])
  })
})

/** A full read whose backdrop is `backdrop`, named as a colour when `hex` is set. */
function readOf(backdrop: string, hex?: string): FullRead {
  return {
    picture_kind: 'flat graphic',
    purpose: 'offer',
    backdrop,
    colours: hex ? [{ hex, role: 'Backdrop' }] : [],
    colour_scheme: 'brand colours only',
    texts: [],
    layout: '',
    devices: [],
    ad_parts: [],
    product: '',
    imagery: '',
    mood: '',
    slides: { each: [], same_across: '' },
  }
}

/** A design led by a past ad from `source` that ran `days` days, with `repeats` more versions. */
function design(
  name: string,
  source: 'meta' | 'instagram',
  days: number,
  repeats = 0,
): Design<ReturnType<typeof lead>> {
  const ad = lead(name, source, days)
  return { lead: ad, repeats: Array.from({ length: repeats }, () => ad), varies: [] }
}

/** A lead past ad with a pale backdrop. */
function lead(name: string, source: 'meta' | 'instagram', days: number) {
  return { name, source, daysRunning: days, fullRead: readOf('a pale cream', '#FAF5EB') }
}

/** A look as the group call answers it. */
function grouped(name: string) {
  return { name, what_makes_it: '', tells_apart: '', examples: [], members: [] }
}

describe('keptLooks', () => {
  const designs = [
    design('a1', 'meta', 180, 2),
    design('a2', 'meta', 0),
    design('a3', 'instagram', 0),
    design('a4', 'meta', 90),
    design('b1', 'instagram', 0),
    design('b2', 'instagram', 0),
    design('b3', 'instagram', 0),
    design('c1', 'meta', 45),
    design('c2', 'meta', 45),
  ]
  const placed = new Map([
    [0, { look: 'A', fit: 2 }],
    [1, { look: 'A', fit: 3 }],
    [2, { look: 'A', fit: 3 }],
    [3, { look: 'A', fit: 3 }],
    [4, { look: 'B', fit: 1 }],
    [5, { look: 'B', fit: 1 }],
    [6, { look: 'B', fit: 1 }],
    [7, { look: 'C', fit: 3 }],
    [8, { look: 'C', fit: 3 }],
  ])

  it('keeps a look of three designs or more, its designs by fit times weight, and counts each over the looks kept', () => {
    const looks = keptLooks([grouped('A'), grouped('B'), grouped('C')], designs, placed)
    expect(looks.map((look) => look.grouped.name)).toEqual(['A', 'B'])
    const [a, b] = looks
    // a4: 3 × 3 = 9; a1: 2 × 5 = 10; a2 and a3: 3 × 1, a2 first.
    expect(a?.members.map((member) => member.lead.name)).toEqual(['a1', 'a4', 'a2', 'a3'])
    expect(a).toMatchObject({ designs: 4, pastAdCount: 6, ads: 3, posts: 1, longestRunningAdDays: 180 })
    // Weights: A 5 + 1 + 1 + 3 = 10 of 13; its ads 9 of 9; its post 1 of 4.
    expect([a?.share, a?.adShare, a?.postShare, a?.whereUsed]).toEqual([0.77, 1, 0.25, 'mostly ads'])
    expect([b?.share, b?.adShare, b?.postShare, b?.whereUsed]).toEqual([0.23, 0, 0.75, 'posts only'])
    expect(b?.backdropStrengths).toEqual({ 'pale tint': 3 })
  })

  it('rounds a share that is exactly half way to its even hundredth, as the lab does', () => {
    // Three designs of twenty-four make a share of exactly 0.125: the lab's Python rounds it to 0.12.
    const posts = Array.from({ length: 24 }, (_, i) => design(`p${i}`, 'instagram', 0))
    const looks = keptLooks(
      [grouped('A'), grouped('B')],
      posts,
      new Map(posts.map((_, i) => [i, { look: i < 3 ? 'A' : 'B', fit: 3 }])),
    )
    expect(looks.map((look) => [look.share, look.postShare])).toEqual([
      [0.12, 0.12],
      [0.88, 0.88],
    ])
  })

  it('leaves out a design the assign call put in no look kept', () => {
    const looks = keptLooks([grouped('A')], designs, new Map([...placed].filter(([i]) => i !== 1)))
    expect(looks[0]?.members.map((member) => member.lead.name)).toEqual(['a1', 'a4', 'a3'])
  })
})

describe('whereUsed', () => {
  it('says where a look is used from its shares of the paid ads and the posts', () => {
    expect(whereUsed(0.5, 0.5, 0, 3)).toBe('posts only')
    expect(whereUsed(0.5, 0.5, 3, 0)).toBe('ads only')
    expect(whereUsed(0.4, 0.2, 3, 3)).toBe('mostly ads')
    expect(whereUsed(0.2, 0.4, 3, 3)).toBe('mostly posts')
    expect(whereUsed(0.3, 0.2, 3, 3)).toBe('ads and posts')
  })
})

describe('backdropStrengths', () => {
  it('tells each backdrop’s strength from the colour named as the backdrop, else from its words', () => {
    expect(strengthOf('#FAF5EB')).toBe('pale tint')
    expect(strengthOf('#111111')).toBe('deep')
    expect(strengthOf('#E53935')).toBe('saturated')
    expect(strengthOf('#8A8A8A')).toBe('mid tone')
    expect(
      backdropStrengths([
        readOf('a photo of a kitchen'),
        readOf('deep navy #0B1A3A'),
        readOf('red', '#E53935'),
        readOf('navy', '#0B1A3A'),
      ]),
    ).toEqual({ deep: 2, 'a photo': 1, saturated: 1 })
  })
})
