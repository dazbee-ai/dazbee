import { describe, expect, it } from 'vitest'

import {
  coercePastedValue,
  formatCellForClipboard,
  isCellInRange,
  normalizeRange,
  parseTsvClipboard,
  serializeTsvClipboard,
} from './clipboard.ts'

describe('StudioDataGrid clipboard utilities', () => {
  it('parses and serializes multi-cell TSV including quoted tabs and newlines', () => {
    const raw = 'Matcha Latte\t#2e7d32\ttrue\r\n"Cold\nBrew"\t#4e342e\tfalse\r\n'
    const parsed = parseTsvClipboard(raw)
    expect(parsed).toEqual([
      ['Matcha Latte', '#2e7d32', 'true'],
      ['Cold\nBrew', '#4e342e', 'false'],
    ])
    expect(serializeTsvClipboard(parsed)).toBe('Matcha Latte\t#2e7d32\ttrue\n"Cold\nBrew"\t#4e342e\tfalse')
  })

  it('normalizes reversed ranges and tests membership', () => {
    const range = normalizeRange({ row: 4, col: 3 }, { row: 1, col: 0 })
    expect(range).toEqual({ r1: 1, r2: 4, c1: 0, c2: 3 })
    expect(isCellInRange(range, 2, 2)).toBe(true)
    expect(isCellInRange(range, 0, 2)).toBe(false)
  })

  it('coerces pasted text, colors, booleans, and rejects invalid values', () => {
    expect(coercePastedValue('Hello', 'text')).toEqual({ ok: true, value: 'Hello' })
    expect(coercePastedValue('F0A', 'color')).toEqual({ ok: true, value: '#ff00aa' })
    expect(coercePastedValue('#112233', 'color')).toEqual({ ok: true, value: '#112233' })
    expect(coercePastedValue('not-a-color', 'color')).toEqual({ ok: false })
    expect(coercePastedValue('YES', 'boolean')).toEqual({ ok: true, value: true })
    expect(coercePastedValue('hide', 'boolean')).toEqual({ ok: true, value: false })
    expect(coercePastedValue('maybe', 'boolean')).toEqual({ ok: false })
    expect(formatCellForClipboard(true)).toBe('true')
    expect(formatCellForClipboard(null)).toBe('')
  })
})
