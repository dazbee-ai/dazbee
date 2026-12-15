// The round plan's call: what every call of a preset starts with alike, and what a brief adds after it.
import { describe, expect, it } from 'vitest'

import type { RoundInput } from '@dazbee/schema'

import { LIKED_DRAFT, ROUND_DIRECTOR } from '../prompts/ads/round-director.ts'
import { planCall } from './round-plan.ts'

/** A round's input with `changes` over a plain brief. */
function roundOf(changes: Partial<RoundInput>): RoundInput {
  return {
    words: 'A spring sale for a coffee shop',
    pictures: [],
    size: { width: 1080, height: 1080 },
    brand: { name: 'Harbour Coffee', colors: ['#103b2a'], fonts: ['Fraunces'], voice: 'Warm and plain' },
    ...changes,
  } as RoundInput
}

describe('planCall', () => {
  it('gives the planner the brand profile after its facts, and none for a brand never scanned', () => {
    const text = (scanned: string) => ({ scanned })
    const profile = {
      oneLine: text('Coffee roasted by the harbour'),
      audience: text('Commuters'),
      pains: { scanned: [] },
      positioning: text(''),
      productLines: { scanned: [{ name: 'Beans', kind: 'physical' as const }] },
      offersSeen: { scanned: [] },
      voice: text(''),
      look: text('Ink drawings on kraft paper'),
      adKinds: { scanned: [] },
      dos: { scanned: [] },
      donts: { scanned: [] },
      loudness: text('Quiet'),
      devices: { scanned: [] },
      finishWords: { scanned: [] },
      scannedAt: '2026-12-15T00:00:00.000Z',
    }
    const scanned = planCall(roundOf({ profile }), null, ROUND_DIRECTOR)
    const never = planCall(roundOf({}), null, ROUND_DIRECTOR)
    if (scanned.kind !== 'text' || never.kind !== 'text') throw new Error('the round plan is a text call')
    expect(scanned.prompt).toContain('- Look: Ink drawings on kraft paper')
    expect(scanned.prompt.indexOf("The brand's facts:")).toBeLessThan(scanned.prompt.indexOf('What the brand is like:'))
    expect(never.prompt).not.toContain('What the brand is like:')
  })

  it('starts every call of a preset alike: the director and the answer’s shape, whatever the brief', () => {
    const plain = planCall(roundOf({}), null, ROUND_DIRECTOR)
    const other = planCall(
      roundOf({
        words: 'Winter boots, 30% off',
        pictures: ['a'],
        logoKey: 'logo',
        size: { width: 1080, height: 1920 },
      }),
      { kind: 'liked', key: 'liked' },
      ROUND_DIRECTOR,
    )
    expect(plain.kind === 'text' && other.kind === 'text').toBe(true)
    if (plain.kind !== 'text' || other.kind !== 'text') return
    expect(plain.instructions).toBe(ROUND_DIRECTOR)
    expect(other.instructions).toBe(ROUND_DIRECTOR)
    expect(other.schema).toEqual(plain.schema)
    // Nothing of a brief is in the part the calls share.
    expect(other.instructions).not.toContain('Winter boots')
  })

  it('puts what a brief adds after the director, the advertiser’s own words last', () => {
    const call = planCall(
      roundOf({ pictures: ['a'], logoKey: 'logo' }),
      { kind: 'liked', key: 'liked' },
      ROUND_DIRECTOR,
    )
    if (call.kind !== 'text') throw new Error('the round plan is a text call')
    const at = (part: string) => call.prompt.indexOf(part)
    const order = [
      at('The canvas: square, 1080 × 1080 px.'),
      at("The brand's facts:"),
      at('The attached pictures, in order:'),
      at(LIKED_DRAFT),
      at('What the advertiser asks for:\nA spring sale for a coffee shop'),
    ]
    expect(order.every((position) => position >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(call.prompt.endsWith('What the advertiser asks for:\nA spring sale for a coffee shop')).toBe(true)
    expect(call.pictures).toEqual(['liked', 'a', 'logo'])
  })

  it('includes optional project brief text and creative angle before the advertiser’s words', () => {
    const call = planCall(
      roundOf({
        projectBrief: 'Diwali gifting push for corporate teams',
        idea: 'Swap the sweets — Less sugar. More fizz.',
      }),
      null,
      ROUND_DIRECTOR,
    )
    if (call.kind !== 'text') throw new Error('the round plan is a text call')
    expect(call.prompt).toContain('Project brief:\nDiwali gifting push for corporate teams')
    expect(call.prompt).toContain('Creative angle for all four ads:\nSwap the sweets — Less sugar. More fizz.')
    expect(call.prompt.indexOf('Project brief:')).toBeLessThan(call.prompt.indexOf('Creative angle'))
    expect(call.prompt.indexOf('Creative angle')).toBeLessThan(call.prompt.indexOf('What the advertiser asks for:'))
  })

  it('includes a picked feed product’s facts and real photo when provided', () => {
    const call = planCall(
      roundOf({
        product: {
          name: 'Festive Pack',
          facts: ['Product: Festive Pack', 'Price: ₹899'],
          photoKey: 'workspaces/w/originals/prod',
        },
      }),
      null,
      ROUND_DIRECTOR,
    )
    if (call.kind !== 'text') throw new Error('the round plan is a text call')
    expect(call.prompt).toContain("Picked product from the brand's feed:\n- Product: Festive Pack\n- Price: ₹899")
    expect(call.prompt).toContain("the picked product's real photo")
    expect(call.pictures).toEqual(['workspaces/w/originals/prod'])
  })
})
