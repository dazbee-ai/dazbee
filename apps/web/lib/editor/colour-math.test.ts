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
  it('round-trips hex through HSV and HSL', () => {
    for (const hex of ['#F2C230', '#3355FF', '#1B1E1C', '#FFFFFF', '#000000']) {
      expect(hsvToHex(hexToHsv(hex))).toBe(hex)
    }
    const hsl = hexToHsl('#F2C230')
    expect(hsl.h).toBeGreaterThanOrEqual(40)
    expect(hsl.h).toBeLessThanOrEqual(50)
    expect(hslToHex({ h: 0, s: 100, l: 50 })).toBe('#FF0000')
  })

  it('parses RGB and HSL inputs and rejects out-of-range values', () => {
    expect(parseRgbInput('242, 194, 48')).toBe('#F2C230')
    expect(parseRgbInput('rgb(51, 85, 255)')).toBe('#3355FF')
    expect(parseRgbInput('300, 0, 0')).toBeNull()

    expect(parseHslInput('0, 100%, 50%')).toBe('#FF0000')
    expect(parseHslInput('hsl(120, 100%, 50%)')).toBe('#00FF00')
    expect(parseHslInput('400, 50, 50')).toBeNull()
  })

  it('computes WCAG 2.1 contrast ratios and picks the best brand text colour', () => {
    expect(Math.round(contrastRatio('#000000', '#FFFFFF'))).toBe(21)
    expect(contrastRatio('#1B1E1C', '#1B1E1C')).toBe(1)

    const check = bestTextContrast(
      '#F2C230',
      [
        { name: 'White', value: '#FFFFFFFF' },
        { name: 'Cocoa', value: '#4A2412FF' },
      ],
      { white: 'White', dark: 'Ink' },
    )
    expect(check.fgName).toBe('Cocoa')
    expect(check.level).toBe('good')
    expect(check.ratio).toBeGreaterThan(7)
  })
})
