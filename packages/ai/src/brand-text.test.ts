import { describe, expect, it } from 'vitest'

import type { BrandFacts } from '@dazbee/schema'

import { brandText } from './brand-text.ts'
import { testKit as kit } from './test-kit.ts'

const FACTS: BrandFacts = {
  name: 'Sleepy Owl',
  colors: ['#1B1B1B', '#F2C94C'],
  fonts: ['Poppins'],
  voice: '',
}

describe('brandText', () => {
  it('writes the facts, the core, then each look, the one most used in paid ads first', () => {
    const text = brandText(FACTS, kit())
    expect(text).toContain("The brand's facts:\n- Name: Sleepy Owl")
    expect(text).toContain('- Product lines: Cold brew packs (physical)')
    expect(text).toContain('- How it sounds: warm; crisp; Short lines.')
    expect(text).toContain('- Its own lines: Wake up slow')
    expect(text).toContain('- Pack studio (mostly ads, 80% of its paid ads): Pack studio: one pack on a flat colour.')
    expect(text).toContain('  - Lettering: headline: bold condensed sans, upper case; black; 8% of the height')
    expect(text).toContain('  - Layouts: Pack hero: A launch. Headline on top, pack below.')
    expect(text.indexOf('Name:')).toBeLessThan(text.indexOf('In one line:'))
    expect(text.indexOf('- Pack studio')).toBeLessThan(text.indexOf('- Text cards'))
  })

  it("leaves out the core's voice when the person wrote their own in the kit", () => {
    const text = brandText({ ...FACTS, voice: 'Calm and dry.' }, kit())
    expect(text).toContain('- Voice: Calm and dry.')
    expect(text).not.toMatch(/How it sounds|Its own lines|How its ads sound|Wake up slow/)
  })

  it('leaves out empty parts, and the kit parts when there is no kit', () => {
    const summary = kit()
    summary.core.offers_seen = []
    summary.core.audience = ''
    expect(brandText(FACTS, summary)).not.toMatch(/Offers seen|Audience/)
    expect(brandText(FACTS, null)).not.toMatch(/What the brand is like|looks/)
    expect(brandText({ name: '', colors: [], fonts: [], voice: '' }, null)).toBe('')
  })

  it('stays within its bound, dropping whole lines from the end', () => {
    const summary = kit()
    summary.core.positioning = 'x'.repeat(900)
    const text = brandText(FACTS, summary, 400)
    expect(text.length).toBeLessThanOrEqual(400)
    expect(text).toContain('- Name: Sleepy Owl')
    expect(text).not.toContain('xxx')
    expect(text.endsWith('\n')).toBe(false)
  })
})
