// The stored shapes of a brand kit's looks, checked against a kit the brand kit lab built for a real brand: The Whole
// Truth's, turned into the stored shape, with no pictures.
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { BrandLooks, FullRead, MAX_LOOKS, PastAdScreen } from './brand-looks.ts'

const lab = JSON.parse(readFileSync(new URL('./fixtures/brand-looks-wholetruth.json', import.meta.url), 'utf8')) as {
  kit: BrandLooks
  screen: unknown
  read: unknown
}

describe('BrandLooks', () => {
  it('holds a kit the lab built whole: its core, every look with its rules and layouts, and the counts', () => {
    expect(BrandLooks.parse(lab.kit)).toEqual(lab.kit)
  })

  it('holds a past ad’s screen and full read whole, as the lab answered them', () => {
    expect(PastAdScreen.parse(lab.screen)).toEqual(lab.screen)
    expect(FullRead.parse(lab.read)).toEqual(lab.read)
  })

  it('holds at most five looks', () => {
    const six = Array.from({ length: MAX_LOOKS + 1 }, (_, i) => ({
      ...lab.kit.looks[i % lab.kit.looks.length],
      id: `look-${i}`,
    }))
    expect(BrandLooks.safeParse({ ...lab.kit, looks: six }).success).toBe(false)
  })
})
