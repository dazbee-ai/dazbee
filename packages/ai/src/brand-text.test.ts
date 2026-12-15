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

  it("writes the brand style in place of the scanned look, kinds of ad, devices, dos and don'ts, keeping edits", () => {
    const profile = fullProfile()
    profile.dos = { scanned: ['Show the pack'], edited: ['Name the flavour'] }
    profile.style = {
      answer: {
        summary: 'One pack on a flat colour, a short bold headline.',
        fixed_colours: [{ hex: '#F2C94C', name: 'Owl yellow', role: 'logo' }],
        colour_sets: [
          {
            name: 'Yellow',
            backdrop: '#F2C94C',
            second_tone: '#E0B43A',
            headline: '#1B1B1B',
            small_text: '#1B1B1B',
            accent: '#FFFFFF',
            ads: [1, 3],
          },
        ],
        colour_rule: 'One flat colour a pack.',
        type_roles: [
          {
            role: 'headline',
            looks: 'bold condensed sans',
            case: 'upper',
            alignment: 'left',
            colour: 'black',
            size: '8% of the height',
            closest_font: 'Barlow Condensed',
          },
        ],
        text_styles: [],
        layouts: [
          { name: 'Pack hero', ads: [1, 2, 3], recipe: 'Headline on top.', product: 'cut out', when: 'launches' },
        ],
        devices: [],
        photography: '',
        copy: 'A headline and the logo.',
        always: ['Logo at the foot'],
        never: ['People'],
      },
      pastAds: ['a', 'b', 'c'],
      readAt: '2026-12-15T00:00:00.000Z',
    }
    const text = brandText(FACTS, profile)
    expect(text).toContain('- Look: One pack on a flat colour, a short bold headline.')
    expect(text).toContain(
      '- Colour sets its ads use: Yellow (2 of its ads): backdrop #F2C94C, second tone #E0B43A, headline #1B1B1B',
    )
    expect(text).toContain('(closest font Barlow Condensed)')
    expect(text).toContain(
      '- Kinds of ad it runs: Pack hero (3 of its ads): Headline on top. Product: cut out: launches',
    )
    expect(text).toContain('- Do: Name the flavour')
    expect(text).toContain('- Never: People')
    expect(text).not.toMatch(/Bold owl illustrations|Owl mascot|Stock photos|Product hero/)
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
