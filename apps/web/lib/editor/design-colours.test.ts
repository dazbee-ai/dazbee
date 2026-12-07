// The colours and gradients a design uses: compact row, kit matching, OKLab closeness, and swap impact.
import { describe, expect, it } from 'vitest'

import {
  closestKitColour,
  countSwapImpact,
  DESIGN_COLOURS_SHOWN,
  designColours,
  designColourUsages,
  designGradientUsages,
  oklabDistance,
} from './design-colours.ts'

const solid = (color: string) => ({ type: 'solid', color })

describe('designColours', () => {
  it('deduplicates frame/layer solid fills, strokes and text as #RRGGBB and caps at DESIGN_COLOURS_SHOWN', () => {
    const colours = designColours({
      frames: { sq: { fills: [solid('#fff8f0ff')] }, wide: { fills: [solid('#FFF8F0FF'), solid('#2A6FDBFF')] } },
      nodes: {
        a: {
          props: {
            fills: [solid('#C2106CFF'), { type: 'image', assetId: 'x' }],
            strokes: [{ paint: solid('#15121AFF') }],
          },
        },
        b: { props: { style: { color: '#c2106c80' } } },
        c: { props: { fills: [{ type: 'linear', stops: [] }] } },
      },
    })
    expect(colours).toEqual(['#FFF8F0', '#2A6FDB', '#C2106C', '#15121A'])

    const many = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [
        `n${i}`,
        { props: { fills: [solid(`#0000${String(i).padStart(2, '0')}FF`)] } },
      ]),
    )
    expect(designColours({ frames: {}, nodes: many })).toHaveLength(DESIGN_COLOURS_SHOWN)
  })
})

describe('oklabDistance, closestKitColour, designColourUsages, designGradientUsages & countSwapImpact', () => {
  it('flags near-duplicate hues, aggregates layer/gradient usages, and counts unlocked swap impact', () => {
    expect(oklabDistance('#F4C531', '#F2C230')).toBeLessThan(0.02)
    expect(oklabDistance('#F4C531', '#1B3B2B')).toBeGreaterThan(0.3)

    const kit = [
      { token: 'primary', name: 'Primary', value: '#1B3B2BFF', hex: '#1B3B2B' },
      { token: 'accent', name: 'Accent', value: '#F2C230FF', hex: '#F2C230' },
      { token: 'text', name: 'Text', value: '#1B1E1CFF', hex: '#1B1E1C' },
    ]
    expect(closestKitColour('#F4C531', kit)?.token).toBe('accent')
    expect(closestKitColour('#2B2B2B', kit)?.token).toBe('text')
    expect([closestKitColour('#F2C230', kit), closestKitColour('#3355FF', kit)]).toEqual([null, null])

    const design = {
      frames: {
        sq: { fills: [solid('#1B3B2BFF')] },
        wide: {
          fills: [
            {
              type: 'linear',
              from: { x: 0, y: 0 },
              to: { x: 1, y: 1 },
              stops: [
                { offset: 0, color: '#1B3B2BFF' },
                { offset: 1, color: '#3C7A4AFF' },
              ],
            },
          ],
        },
      },
      nodes: {
        n1: { parentId: 'sq', props: { fills: [solid('#F4C531FF')] } },
        n2: { parentId: 'wide', props: { fills: [solid('#F4C53180')] } },
        n3: { parentId: 'sq', lock: { style: true }, props: { fills: [solid('#F4C531FF')] } },
        n4: { parentId: 'sq', props: { style: { color: '#1B3B2BFF' } } },
      },
    }
    const usages = designColourUsages(design, kit.slice(0, 2), { primary: 'Primary', accent: 'Accent' })
    expect(usages).toMatchObject([
      { hex: '#F4C531', layerCount: 3, kitColor: null, closest: { token: 'accent' } },
      { hex: '#1B3B2B', layerCount: 2, closest: null, kitColor: { token: 'primary' } },
    ])

    const grads = designGradientUsages(design)
    expect(grads).toMatchObject([{ type: 'linear', stops: ['#1B3B2B', '#3C7A4A'], layerCount: 1 }])
    expect(grads[0]?.css).toContain('linear-gradient(135deg')

    expect(countSwapImpact(design, '#F4C531')).toBe(2)
    expect(countSwapImpact(design, '#F4C531', ['sq'])).toBe(1)
    expect(countSwapImpact(design, '#1B3B2B', ['sq'])).toBe(2)
  })
})
