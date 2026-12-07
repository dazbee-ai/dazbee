import { describe, expect, it } from 'vitest'

import {
  bestTextContrast,
  contrastRatio,
  hexToHsl,
  hexToHsv,
  hslToHex,
  hsvToHex,
  parseHslInput,
  parseRgbInput,
} from './colour-math.ts'

describe('colour-math', () => {
  it('round-trips HSV/HSL, parses valid RGB/HSL inputs, and computes WCAG contrast + best brand text colour', () => {
    for (const hex of ['#F2C230', '#3355FF', '#1B1E1C', '#FFFFFF', '#000000']) expect(hsvToHex(hexToHsv(hex))).toBe(hex)
    const hsl = hexToHsl('#F2C230')
    expect(hsl.h).toBeGreaterThanOrEqual(40)
    expect(hsl.h).toBeLessThanOrEqual(50)
    expect(hslToHex({ h: 0, s: 100, l: 50 })).toBe('#FF0000')

    expect([parseRgbInput('242, 194, 48'), parseRgbInput('rgb(51, 85, 255)'), parseRgbInput('300, 0, 0')]).toEqual([
      '#F2C230',
      '#3355FF',
      null,
    ])
    expect([parseHslInput('0, 100%, 50%'), parseHslInput('hsl(120, 100%, 50%)'), parseHslInput('400, 50, 50')]).toEqual(
      ['#FF0000', '#00FF00', null],
    )

    expect([Math.round(contrastRatio('#000000', '#FFFFFF')), contrastRatio('#1B1E1C', '#1B1E1C')]).toEqual([21, 1])
    const check = bestTextContrast(
      '#F2C230',
      [
        { name: 'White', value: '#FFFFFFFF' },
        { name: 'Cocoa', value: '#4A2412FF' },
      ],
      { white: 'White', dark: 'Ink' },
    )
    expect(check).toMatchObject({ fgName: 'Cocoa', level: 'good' })
    expect(check.ratio).toBeGreaterThan(7)
  })
})
