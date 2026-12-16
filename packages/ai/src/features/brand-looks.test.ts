// The looks' rules worked out in code: how much a past ad counts, and the designs a brand's past ads make once the
// families call has answered.
import { describe, expect, it } from 'vitest'

import { designsOf, weightOf } from './brand-looks.ts'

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
