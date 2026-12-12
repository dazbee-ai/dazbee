import { describe, expect, it } from 'vitest'

import { splitTextUnits, staggerOffsets, unitIndexForOffset } from './stagger.ts'

describe('staggerOffsets', () => {
  it('computes start, end, center, edges, and deterministic random delays', () => {
    expect(staggerOffsets(4, { each: 0.1, from: 'start', seed: 1 })).toEqual([0, 0.1, 0.2, 0.30000000000000004])
    expect(staggerOffsets(4, { each: 0.1, from: 'end', seed: 1 })[0]).toBeCloseTo(0.3, 6)
    expect(staggerOffsets(4, { each: 0.1, from: 'end', seed: 1 })[3]).toBeCloseTo(0, 6)

    const center = staggerOffsets(5, { each: 0.1, from: 'center', seed: 1 })
    expect(center[2]).toBeCloseTo(0, 6)
    expect(center[0]).toBeCloseTo(0.2, 6)
    expect(center[4]).toBeCloseTo(0.2, 6)

    const edges = staggerOffsets(5, { each: 0.1, from: 'edges', seed: 1 })
    expect(edges[0]).toBeCloseTo(0, 6)
    expect(edges[4]).toBeCloseTo(0, 6)
    expect(edges[2]).toBeCloseTo(0.2, 6)

    const r1 = staggerOffsets(6, { each: 0.05, from: 'random', seed: 7 })
    const r2 = staggerOffsets(6, { each: 0.05, from: 'random', seed: 7 })
    expect(r1).toEqual(r2)
    expect([...r1].sort((a, b) => a - b)).toEqual([0, 0.05, 0.1, 0.15000000000000002, 0.2, 0.25])
  })
})

describe('splitTextUnits and unitIndexForOffset', () => {
  it('keeps multi-code-unit emoji graphemes intact and preserves RTL logical order', () => {
    const emojiText = 'Hi 👨‍👩‍👧‍👦!'
    const chars = splitTextUnits(emojiText, 'chars')
    expect(chars.map((r) => emojiText.slice(r.start, r.end))).toEqual(['H', 'i', '👨‍👩‍👧‍👦', '!'])
    expect(unitIndexForOffset(chars, 0)).toBe(0)
    expect(unitIndexForOffset(chars, 3)).toBe(2)

    const rtl = 'مرحبا بالعالم'
    const rtlWords = splitTextUnits(rtl, 'words')
    expect(rtlWords.map((r) => rtl.slice(r.start, r.end))).toEqual(['مرحبا', 'بالعالم'])

    const multiLine = 'Line one\nLine two\nLine three'
    const lines = splitTextUnits(multiLine, 'lines')
    expect(lines.map((r) => multiLine.slice(r.start, r.end))).toEqual(['Line one', 'Line two', 'Line three'])
  })
})
