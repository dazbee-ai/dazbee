// Pure stagger delay calculations and grapheme-safe, RTL-preserving text unit splitting.
import type { StaggerSpec, TextSplitUnit } from '@dazbee/schema'

import type { TextUnitRange } from './pose.ts'

const WHITESPACE_ONLY = /^\s+$/

/** Shared grapheme segmenter so emoji, Devanagari conjuncts, and combining marks stay whole. */
const GRAPHEME_SEGMENTER =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null

/**
 * Returns the start delay (seconds) for each of `count` staggered items according to `spec`:
 * `start`, `center`, `end`, `edges`, or deterministic seeded `random`.
 */
export function staggerOffsets(count: number, spec: StaggerSpec): number[] {
  if (count <= 0) return []
  if (count === 1 || spec.each <= 0) return Array.from({ length: count }, () => 0)
  const each = spec.each
  switch (spec.from) {
    case 'start':
      return Array.from({ length: count }, (_, i) => i * each)
    case 'end':
      return Array.from({ length: count }, (_, i) => (count - 1 - i) * each)
    case 'center': {
      const mid = (count - 1) / 2
      return Array.from({ length: count }, (_, i) => Math.abs(i - mid) * each)
    }
    case 'edges': {
      const mid = (count - 1) / 2
      return Array.from({ length: count }, (_, i) => (mid - Math.abs(i - mid)) * each)
    }
    case 'random': {
      const order = Array.from({ length: count }, (_, i) => i)
      let state = (spec.seed + 0x6d2b79f5) >>> 0
      for (let i = count - 1; i > 0; i--) {
        state = nextUint32(state)
        const j = state % (i + 1)
        const tmp = order[i] as number
        order[i] = order[j] as number
        order[j] = tmp
      }
      const delays = new Array<number>(count)
      for (let rank = 0; rank < count; rank++) {
        delays[order[rank] as number] = rank * each
      }
      return delays
    }
  }
}

/**
 * Splits `text` into logical UTF-16 ranges for `unit` (`none`, `lines`, `words`, `chars`).
 * Logical UTF-16 order naturally preserves reading order for both LTR and RTL scripts (Arabic,
 * Hebrew), while `Intl.Segmenter` keeps multi-code-unit graphemes intact.
 */
export function splitTextUnits(text: string, unit: TextSplitUnit): TextUnitRange[] {
  if (text.length === 0) return []
  switch (unit) {
    case 'none':
      return [{ start: 0, end: text.length }]
    case 'lines':
      return splitLines(text)
    case 'words':
      return splitWords(text)
    case 'chars':
      return splitChars(text)
  }
}

/**
 * Maps a glyph's UTF-16 start offset to the index of its owning unit in `ranges` via binary
 * search; returns -1 when no range contains `offset` (e.g. skipped whitespace).
 */
export function unitIndexForOffset(ranges: readonly TextUnitRange[], offset: number): number {
  let lo = 0
  let hi = ranges.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const r = ranges[mid] as TextUnitRange
    if (offset < r.start) hi = mid - 1
    else if (offset >= r.end) lo = mid + 1
    else return mid
  }
  return -1
}

function splitLines(text: string): TextUnitRange[] {
  const ranges: TextUnitRange[] = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      if (i > start) ranges.push({ start, end: i })
      start = i + 1
    }
  }
  if (start < text.length) ranges.push({ start, end: text.length })
  return ranges
}

function splitWords(text: string): TextUnitRange[] {
  const ranges: TextUnitRange[] = []
  let wordStart = -1
  for (let i = 0; i < text.length; i++) {
    const ws = WHITESPACE_ONLY.test(text[i] ?? '')
    if (!ws && wordStart < 0) wordStart = i
    else if (ws && wordStart >= 0) {
      ranges.push({ start: wordStart, end: i })
      wordStart = -1
    }
  }
  if (wordStart >= 0) ranges.push({ start: wordStart, end: text.length })
  return ranges
}

function splitChars(text: string): TextUnitRange[] {
  const ranges: TextUnitRange[] = []
  if (GRAPHEME_SEGMENTER) {
    for (const seg of GRAPHEME_SEGMENTER.segment(text)) {
      if (WHITESPACE_ONLY.test(seg.segment)) continue
      ranges.push({ start: seg.index, end: seg.index + seg.segment.length })
    }
    return ranges
  }
  let i = 0
  while (i < text.length) {
    const code = text.codePointAt(i) ?? 0
    const len = code > 0xffff ? 2 : 1
    const ch = text.slice(i, i + len)
    if (!WHITESPACE_ONLY.test(ch)) ranges.push({ start: i, end: i + len })
    i += len
  }
  return ranges
}

function nextUint32(state: number): number {
  let x = (state + 0x6d2b79f5) >>> 0
  x = Math.imul(x ^ (x >>> 15), 1 | x) >>> 0
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
  return (x ^ (x >>> 14)) >>> 0
}
