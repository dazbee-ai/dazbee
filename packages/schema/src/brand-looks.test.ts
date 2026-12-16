// The stored shapes of a brand kit's looks, checked against a kit the brand kit lab built for a real brand: The Whole
// Truth's, turned into the stored shape, with no pictures.
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { BrandLooks, LookRead, PastAdScreen } from './brand-looks.ts'

const lab = JSON.parse(readFileSync(new URL('./fixtures/brand-looks-wholetruth.json', import.meta.url), 'utf8')) as {
  kit: unknown
  screen: unknown
  read: unknown
}

describe('BrandLooks', () => {
  it('holds a kit the lab built: its core, every look with its rules and layouts, and the counts', () => {
    const kit = BrandLooks.parse(lab.kit)
    expect(kit.looks.length).toBeGreaterThanOrEqual(3)
    expect(kit.looks.every((look) => look.layouts.length > 0 && look.leads.length >= 3)).toBe(true)
    expect(kit.core.voice.own_lines.length).toBeGreaterThan(0)
  })

  it('holds a past ad’s screen and full read as the lab answered them', () => {
    expect(PastAdScreen.parse(lab.screen).kind).toBeTruthy()
    expect(LookRead.parse(lab.read).texts.length).toBeGreaterThan(0)
  })
})
