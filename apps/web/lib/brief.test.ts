// The brand home's brief: the sizes its form sends, its design's name, and why a round didn't start.
import { describe, expect, it } from 'vitest'

import { isAiSize } from '@dazbee/schema'

import { en } from '@/lib/i18n/en.ts'

import { customAiSize, designName, refusalKey, refusedWords, STUDIO_FORMATS, studioFormatOf } from './brief.ts'

describe('designName', () => {
  it('is the first line, cut to 60 characters with an ellipsis', () => {
    expect(designName('Diwali sale\nwarm lights')).toBe('Diwali sale')
    expect(designName('x'.repeat(70))).toBe(`${'x'.repeat(59)}…`)
  })
})

describe('refusedWords', () => {
  it('says why a round didn’t start, and nothing for a key it doesn’t know', () => {
    expect(refusedWords('usedUp', en)).toBe(en.editor.brief.usedUp)
    expect(refusedWords('noWords', en)).toBe(en.editor.brief.noWords)
    expect(refusedWords('nope', en)).toBeNull()
    expect(refusedWords(undefined, en)).toBeNull()
  })
})

describe('STUDIO_FORMATS and refusalKey', () => {
  it('keeps all 8 studio home format slots inside AI ratio limits', () => {
    expect(STUDIO_FORMATS).toHaveLength(8)
    for (const fmt of STUDIO_FORMATS) {
      expect(isAiSize({ width: fmt.width, height: fmt.height })).toBe(true)
    }
  })

  it('maps API refusal codes to user-facing brief keys', () => {
    expect(refusalKey('used-up')).toBe('usedUp')
    expect(refusalKey('stopped')).toBe('paused')
    expect(refusalKey('not-allowed')).toBe('notAllowed')
    expect(refusalKey(null)).toBe('notStarted')
  })
})

describe('customAiSize', () => {
  it('takes whole sizes a round can make', () => {
    expect(customAiSize('1200', ' 900 ')).toEqual({ width: 1200, height: 900 })
  })

  it('refuses sizes out of the limits, past 3:1, not whole, or not numbers', () => {
    expect(customAiSize('10', '10')).toBeNull()
    expect(customAiSize('9000', '9000')).toBeNull()
    expect(customAiSize('728', '90')).toBeNull()
    expect(customAiSize('1080.5', '1080')).toBeNull()
    expect(customAiSize('', '1080')).toBeNull()
  })
})

describe('studioFormatOf', () => {
  it('names the Home size a design was made in', () => {
    expect(studioFormatOf(1080, 1350)).toBe('social')
    expect(studioFormatOf(1920, 1080)).toBe('video')
    expect(studioFormatOf(1240, 1754)).toBe('print')
  })

  it('names none for a size Home does not make', () => {
    expect(studioFormatOf(1350, 1080)).toBeNull()
    expect(studioFormatOf(728, 90)).toBeNull()
  })

  it('draws each slot in its size’s shape, at most 116 wide and 100 tall', () => {
    for (const fmt of STUDIO_FORMATS) {
      expect(fmt.previewW).toBeLessThanOrEqual(116)
      expect(fmt.previewH).toBeLessThanOrEqual(100)
      expect(Math.abs(fmt.previewW / fmt.previewH - fmt.width / fmt.height)).toBeLessThan(0.03)
    }
  })
})
