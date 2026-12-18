// Editor sizing, ratio lock, frame dimension bounds, arithmetic expression parser (incl. DoS guards), and numeric field edits.
import { describe, expect, it } from 'vitest'

import type { DesignInput } from '@dazbee/schema'

import { LIMITS } from './limits.ts'
import { fieldEdit, fontSizeChange, parseTyped, sizePatch, sizeTo, sizeYouAreOn, typedSize } from './size.ts'

const DESIGN = {
  pages: { p2: { name: 'Two', order: 'a1' }, p1: { name: 'One', order: 'a0' } },
  frames: {
    story: { pageId: 'p1', name: 'Story', width: 1080, height: 1920, x: 1280, y: 0, order: 'a1' },
    sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
    banner: { pageId: 'p2', name: 'Banner', width: 1200, height: 628, x: 0, y: 0, order: 'a0' },
  },
} satisfies Pick<DesignInput, 'pages' | 'frames'>

const on = ({
  page = 'p1',
  picked = null,
  selected = null,
}: {
  page?: string
  picked?: string | null
  selected?: string | null
}) => ({
  shownPage: () => page,
  pickedFrame: () => picked,
  selectedFrame: () => selected,
})

describe('sizePatch, sizeTo & sizeYouAreOn', () => {
  it('scales the coupled axis when lockRatio is set, clamps within LIMITS, and supports whole-pixel frame sizing', () => {
    expect(sizePatch({ width: 200, height: 100, lockRatio: true }, 'width', 300)).toEqual({ width: 300, height: 150 })
    expect(sizePatch({ width: 200, height: 100 }, 'width', 300)).toEqual({ width: 300 })
    expect(sizePatch({ width: 10, height: 100, lockRatio: true }, 'width', 1e9)).toEqual({
      width: LIMITS.any / 10,
      height: LIMITS.any,
    })
    expect(sizeTo({ width: 300, height: 100 }, 'width', 100, true)).toEqual({ width: 100, height: 33.33 })
    expect(sizeTo({ width: 0, height: 100 }, 'width', 300, true)).toEqual({ width: 300 })
    expect(sizeTo({ width: 1080, height: 1350 }, 'width', 1082, true, { whole: true })).toEqual({
      width: 1082,
      height: 1353,
    })
  })

  it('resolves active frame size by picked -> selected -> page first -> cover -> default', () => {
    expect(sizeYouAreOn(on({ picked: 'story' }), DESIGN)).toMatchObject({ width: 1080, height: 1920 })
    expect(sizeYouAreOn(on({ page: 'p2' }), DESIGN)).toMatchObject({ width: 1200, height: 628 })
    expect(sizeYouAreOn(on({ page: 'p2', picked: 'gone', selected: 'gone' }), DESIGN)).toMatchObject({
      width: 1200,
      height: 628,
    })
    expect(sizeYouAreOn(on({}), { ...DESIGN, frames: {} })).toMatchObject({ width: 1080, height: 1080 })
  })
})

describe('typedSize', () => {
  it('accepts valid Latin/Arabic/Persian sizes within [50, 8000] and <=12:1 ratio, flagging each violated side', () => {
    expect(typedSize('', '250')).toBeNull()
    expect(typedSize(' 1080 ', '١٩٢٠')).toEqual({ width: 1080, height: 1920, issues: [] })
    expect(typedSize('۱۲۰۰', '628')).toEqual({ width: 1200, height: 628, issues: [] })
    expect(typedSize('50', '600')).toEqual({ width: 50, height: 600, issues: [] })
    expect(typedSize('49', '9000')?.issues).toEqual([
      { side: 'width', issue: 'short' },
      { side: 'height', issue: 'long' },
    ])
    expect(typedSize('50', '601')?.issues).toEqual([{ side: 'height', issue: 'ratio' }])
    for (const bad of ['300.5', '12px', '-300', '1e3', '0x64', 'Infinity'])
      expect(typedSize(bad, '250')?.issues, bad).toEqual([{ side: 'width', issue: 'whole' }])
  })
})

describe('parseTyped, fieldEdit & fontSizeChange', () => {
  it('evaluates precedence, parentheses, relative +/*// ops, commas, Arabic digits, units, and scientific notation', () => {
    expect(parseTyped('2+3*4')).toEqual({ set: 14 })
    expect(parseTyped('-(2+3)')).toEqual({ set: -5 })
    expect(parseTyped('10--5')).toEqual({ set: 15 })
    expect(parseTyped('+(2*5)')).toEqual({ shift: 10 })
    expect(parseTyped(' * 1.5')).toEqual({ scale: 1.5 })
    expect(parseTyped('/(1+1)')).toEqual({ scale: 0.5 })
    expect(parseTyped('1,5*2')).toEqual({ set: 3 })
    expect(parseTyped('١٢٫٥')).toEqual({ set: 12.5 })
    expect(parseTyped('10px + 5')).toEqual({ set: 15 })
    expect(parseTyped('2,5E-1')).toEqual({ set: 0.25 })
    expect(parseTyped('2em')).toEqual({ set: 2 })
  })

  it('rejects division by zero, overflow, malformed syntax, and deeply nested expressions without throwing', () => {
    for (const bad of [
      '',
      '5/0',
      '1/(2-2)',
      '/0',
      '1e400',
      'abc',
      '0x10',
      '++5',
      '(5',
      '9'.repeat(400),
      `${'('.repeat(5000)}1${')'.repeat(5000)}`,
      '-'.repeat(5000) + '1',
    ])
      expect(parseTyped(bad), bad.slice(0, 20)).toBeNull()
  })

  it('applies fieldEdit and fontSizeChange with scaling, clamping, and rounding', () => {
    const PERCENT = { scale: 100, min: 0, max: 1 }
    const after = (edit: ReturnType<typeof fieldEdit>, values: number[]) =>
      values.map((now) => ('set' in edit ? edit.set : edit.each(now)))
    expect(fieldEdit({ set: 40 }, PERCENT)).toEqual({ set: 0.4 })
    expect(fieldEdit({ set: 150 }, PERCENT)).toEqual({ set: 1 })
    expect(after(fieldEdit({ shift: 10 }, PERCENT), [0.5, 0.95])).toEqual([0.6, 1])
    expect(after(fieldEdit({ scale: 2 }, PERCENT), [0.3, 0.8])).toEqual([0.6, 1])
    expect([40, 64].map(fontSizeChange({ set: 12.34 }))).toEqual([12.3, 12.3])
    expect([0.5, 9000].map((v) => fontSizeChange({ set: v })(40))).toEqual([1, 2000])
    expect([13.3, 20].map(fontSizeChange({ scale: 1.5 }))).toEqual([20, 30])
  })
})
