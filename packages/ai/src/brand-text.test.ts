import { describe, expect, it } from 'vitest'

import type { BrandFacts, BrandProfile } from '@dazbee/schema'

import { brandText } from './brand-text.ts'

const FACTS: BrandFacts = {
  name: 'Sleepy Owl',
  colors: ['#1B1B1B', '#F2C94C'],
  fonts: ['Poppins'],
  voice: 'Warm, a little cheeky',
}

/** A profile where every field holds something. */
function fullProfile(): BrandProfile {
  const text = (scanned: string) => ({ scanned })
  const list = (scanned: string[]) => ({ scanned })
  return {
    oneLine: text('Cold brew coffee for people who sleep in'),
    audience: text('Young city professionals'),
    pains: list(['No time to brew', 'Bitter instant coffee']),
    positioning: text('Café coffee at home, no machine'),
    productLines: { scanned: [{ name: 'Cold brew packs', kind: 'physical' }] },
    offersSeen: list(['Buy 2 get 1']),
    voice: text('Profile voice, never written'),
    look: text('Bold owl illustrations on cream'),
    adKinds: { scanned: [{ name: 'Product hero', look: 'Pack on a plain colour', when: 'Launches' }] },
    dos: list(['Show the pack']),
    donts: list(['Stock photos']),
    loudness: text('Calm'),
    devices: list(['Owl mascot']),
    finishWords: list(['flat', 'illustrated']),
    scannedAt: '2026-12-15T00:00:00.000Z',
  }
}

describe('brandText', () => {
  it('writes the facts, then every profile field, with the kit voice and never the profile voice', () => {
    const text = brandText(FACTS, fullProfile())
    expect(text).toContain("The brand's facts:\n- Name: Sleepy Owl")
    expect(text).toContain('- Voice: Warm, a little cheeky')
    expect(text).not.toContain('Profile voice')
    expect(text).toContain('- Product lines: Cold brew packs (physical)')
    expect(text).toContain('- Kinds of ad it runs: Product hero: Pack on a plain colour: Launches')
    expect(text).toContain('- Their pains: No time to brew; Bitter instant coffee')
    expect(text.indexOf('Name:')).toBeLessThan(text.indexOf('In one line:'))
  })

  it("prefers the person's edit over the scanned text", () => {
    const profile = fullProfile()
    profile.audience = { scanned: 'Young city professionals', edited: 'Night-shift nurses' }
    profile.dos = { scanned: ['Show the pack'], edited: [] }
    const text = brandText(FACTS, profile)
    expect(text).toContain('- Audience: Night-shift nurses')
    expect(text).not.toContain('Young city professionals')
    expect(text).not.toContain('- Do:')
  })

  it('leaves out empty fields, and the profile part when there is no profile', () => {
    const profile = fullProfile()
    profile.loudness = { scanned: '' }
    profile.offersSeen = { scanned: [] }
    expect(brandText(FACTS, profile)).not.toMatch(/How loud|Offers seen/)
    expect(brandText(FACTS, null)).not.toContain('What the brand is like')
    expect(brandText({ name: '', colors: [], fonts: [], voice: '' }, null)).toBe('')
  })

  it('stays within its bound, dropping whole lines from the end', () => {
    const profile = fullProfile()
    profile.look = { scanned: 'x'.repeat(900) }
    const text = brandText(FACTS, profile, 400)
    expect(text.length).toBeLessThanOrEqual(400)
    expect(text).toContain('- Name: Sleepy Owl')
    expect(text).not.toContain('xxx')
    expect(text.endsWith('\n')).toBe(false)
  })
})
