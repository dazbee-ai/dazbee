// Tests for the `ideas` AI function (Spec B, #490): strict JSON schema, prompt builder,
// project brief & picked product injection, and `formatIdeaAngle` formatting.
import { describe, expect, it } from 'vitest'

import { answerSchema, type BrandFacts, type BrandProfile, IdeasAnswer } from '@dazbee/schema'

import { formatIdeaAngle, ideas, ideasCall } from './ideas.ts'

const BRAND: BrandFacts = {
  name: 'Nori Roasters',
  colors: ['Deep Espresso #231815', 'Warm Oat #F5EFE6'],
  fonts: ['Display: Fraunces', 'Body: Inter'],
  voice: 'Warm, direct, craft-focused.',
}

const PROFILE: BrandProfile = {
  oneLine: { scanned: 'Small-batch cold brew coffee cans' },
  audience: { scanned: 'Busy creative professionals' },
  pains: { scanned: ['Afternoon slump'] },
  positioning: { scanned: 'Smooth low-acid energy without cafe queues' },
  productLines: { scanned: [{ name: 'Cold Brew Cans', kind: 'physical' }] },
  offersSeen: { scanned: [] },
  voice: { scanned: 'Warm and crisp' },
  look: { scanned: 'Editorial product shots on warm stone' },
  adKinds: { scanned: [] },
  dos: { scanned: ['Zero sugar'] },
  donts: { scanned: ['Never invent prices'] },
  loudness: { scanned: 'Quiet editorial' },
  devices: { scanned: [] },
  finishWords: { scanned: ['clean'] },
  scannedAt: '2026-12-15T00:00:00.000Z',
}

describe('ideas', () => {
  it('declares luna preset on gpt-6-luna with strict IdeasAnswer JSON schema', () => {
    expect(ideas.kind).toBe('text')
    expect(ideas.presets.luna?.model).toBe('gpt-6-luna')
    const schema = answerSchema(IdeasAnswer)
    expect(schema.type).toBe('object')
    expect(schema.additionalProperties).toBe(false)
    expect(schema.required).toEqual(['angles', 'note'])
  })

  it('builds a text-only call including brand facts, profile, project brief, product facts, and request', () => {
    const call = ideasCall({
      brand: BRAND,
      profile: PROFILE,
      projectBrief: 'Diwali corporate gifting push. Highlight 6-pack boxes.',
      product: {
        name: 'Cold Brew 6-Pack',
        facts: ['Product: Cold Brew 6-Pack', 'Option: Unsweetened', 'Price: INR 799'],
      },
      request: 'Focus on office gifting',
    })
    expect(call.kind).toBe('text')
    if (call.kind !== 'text') throw new Error('expected text call')
    expect(call.pictures).toEqual([])
    expect(call.prompt).toContain('Nori Roasters')
    expect(call.prompt).toContain('Small-batch cold brew coffee cans')
    expect(call.prompt).toContain('Project brief:\nDiwali corporate gifting push')
    expect(call.prompt).toContain("Picked product from the brand's feed:")
    expect(call.prompt).toContain('Price: INR 799')
    expect(call.prompt).toContain('What the advertiser asks for:\nFocus on office gifting')
    expect(call.instructions).toContain('NEVER invent prices')
  })

  it('supports running directly from a project brief with no extra request words', () => {
    const call = ideasCall({
      brand: BRAND,
      profile: PROFILE,
      projectBrief: 'Summer cold brew trial push for first-time buyers.',
    })
    expect(call.kind).toBe('text')
    if (call.kind !== 'text') throw new Error('expected text call')
    expect(call.prompt).toContain('Summer cold brew trial push')
    expect(call.prompt).toContain('directly from the brand profile and project brief')
  })

  it('formats a structured IdeaAngle cleanly for RoundInput.idea and sticky notes', () => {
    const formatted = formatIdeaAngle({
      id: '1',
      title: 'Swap the sweets',
      audience: 'Team leads ordering Diwali client gifts',
      pain: 'Everyone sends the same forgettable mithai box',
      hook: 'The Diwali gift that actually stays on their desk.',
      offer: 'Free tasting card in every 6-pack',
    })
    expect(formatted).toBe(
      [
        'Swap the sweets',
        'For: Team leads ordering Diwali client gifts',
        'Pain: Everyone sends the same forgettable mithai box',
        'Hook: The Diwali gift that actually stays on their desk.',
        'Offer: Free tasting card in every 6-pack',
      ].join('\n'),
    )
  })
})
