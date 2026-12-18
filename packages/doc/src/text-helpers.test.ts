import { describe, expect, it } from 'vitest'

import { type Layer, parseLayer, type RunStyle, withRunStyle } from '@dazbee/schema'

import { fittedText, type MeasureText } from './fitted-text.ts'
import { testMeasure } from './test-measure.ts'
import { seeded } from './test-walk.ts'
import { scaled, scaleText, smallestSize } from './text-scale.ts'
import { applyTextOp, matchesIn, replaceOps, replaceRangeOps, type TextOp, type TextValue } from './text-value.ts'

const STYLE = {
  fontFamily: 'Noto Sans',
  fontSize: 64,
  fontWeight: 800,
  fontStyle: 'normal' as const,
  color: '#111111FF',
  letterSpacing: { unit: 'px' as const, value: 2 },
  lineHeight: 1.2,
  outline: { width: 3, color: '#000000FF' },
}

function textLayer(props: Record<string, unknown> = {}, bindings?: Record<string, string>): Layer {
  const parsed = parseLayer({
    type: 'text',
    parentId: 'sq',
    index: 'a0',
    link: 'title',
    name: 'Title',
    props: {
      x: 100,
      y: 100,
      width: 600,
      height: 100,
      text: 'Hello',
      style: { fontFamily: 'Noto Sans', fontSize: 60, color: '#111111FF' },
      ...props,
    },
    ...(bindings ? { bindings } : {}),
  })
  if (!parsed.success) throw new Error(parsed.errors.join('; '))
  return parsed.layer
}

describe('fittedText', () => {
  it('fits autoHeight, autoWidth, and curved text, skips fixed/non-text, and resolves bound fonts', () => {
    expect(fittedText(textLayer(), testMeasure)).toEqual({ width: 600, height: 72 })
    expect(fittedText(textLayer({ boxMode: 'autoWidth' }), testMeasure)).toEqual({ width: 150, height: 72 })
    expect(fittedText(textLayer({ boxMode: 'fixed' }), testMeasure)).toBeUndefined()

    const asked: (number | null)[] = []
    const curveMeasure: MeasureText = (props, width) => {
      asked.push(width)
      return props.curve ? { width: 321, height: 123 } : testMeasure(props, width)
    }
    expect(fittedText(textLayer({ boxMode: 'fixed', curve: { shape: 'circle', amount: 50 } }), curveMeasure)).toEqual({
      width: 321,
      height: 123,
    })
    expect(asked).toEqual([null])

    const families: string[] = []
    const fontMeasure: MeasureText = (props, width) => {
      families.push(props.style.fontFamily)
      return testMeasure(props, width)
    }
    const bound = textLayer({}, { fontFamily: 'brand:heading' })
    fittedText(bound, fontMeasure, { 'brand:heading': 'Inter' })
    fittedText(bound, fontMeasure, { 'brand:heading': '  ' })
    expect(families).toEqual(['Inter', 'Noto Sans'])
  })
})

describe('scaleText & smallestSize', () => {
  it('scales font sizes, px letterSpacing, outlines, runs, shrinkToFit, and tiled images while leaving percent/curve/extrusion', () => {
    expect(scaled(STYLE, 1)).toBe(STYLE)
    const percent = { ...STYLE, letterSpacing: { unit: 'percent' as const, value: 4 } }
    expect(scaled(percent, 1.5)).toMatchObject({ fontSize: 96, letterSpacing: { unit: 'percent', value: 4 } })

    const tile = (tileScale?: number) => ({
      type: 'image' as const,
      assetId: 'marble',
      fit: 'tile' as const,
      opacity: 1,
      ...(tileScale === undefined ? {} : { tileScale }),
    })
    const out = scaleText(
      {
        style: { ...STYLE, image: tile(0.5) },
        runs: [
          { start: 0, end: 6, style: { fontSize: 120, image: tile(9) } },
          { start: 7, end: 11, style: { color: '#FF3D6EFF' } },
        ],
        paragraphSpacing: 10,
        shrinkToFit: { min: 12, max: 64 },
      },
      1.25,
    )
    expect(out).toMatchObject({
      style: { fontSize: 80, letterSpacing: { unit: 'px', value: 2.5 }, outline: { width: 3.8 }, image: tile(0.63) },
      runs: [
        { start: 0, end: 6, style: { fontSize: 150, image: tile(10) } },
        { start: 7, end: 11, style: { color: '#FF3D6EFF' } },
      ],
      paragraphSpacing: 12.5,
      shrinkToFit: { min: 15, max: 80 },
    })
    expect(
      scaleText(
        { style: STYLE, runs: [], curve: { shape: 'arcUp', amount: 50 } } as Parameters<typeof scaleText>[0],
        2,
      ),
    ).not.toHaveProperty('curve')
    expect(
      smallestSize({
        style: STYLE,
        runs: [{ start: 0, end: 2, style: { fontSize: 20 } }],
        shrinkToFit: { min: 8, max: 64 },
      }),
    ).toBe(8)
  })
})

const PIECES = ['a', 'b', ' ', 'é', '😀', '👍🏽']
const RUN_STYLES: Partial<{ [K in keyof RunStyle]: RunStyle[K][] }> = {
  fontFamily: ['Noto Sans', 'Inter'],
  fontWeight: [400, 700],
  color: ['#FF0000FF', '#00FF00FF'],
  underline: [true, false],
  features: [{ liga: false }, { tnum: true, liga: true }],
  gradient: [
    {
      type: 'linear',
      from: { x: 0, y: 0 },
      to: { x: 1, y: 0 },
      stops: [
        { offset: 0, color: '#FF0000FF' },
        { offset: 1, color: '#0000FFFF' },
      ],
    },
  ],
}

interface Unit {
  unit: string
  style: RunStyle
}

const sortedObj = (v: unknown): unknown =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(
        Object.entries(v)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, val]) => [k, sortedObj(val)]),
      )
    : Array.isArray(v)
      ? v.map(sortedObj)
      : v

function modelOp(value: TextValue, op: TextOp): TextValue {
  const units: Unit[] = [...Array(value.text.length).keys()].map((n) => ({
    unit: value.text.charAt(n),
    style: Object.assign({}, ...value.runs.filter((r) => r.start <= n && n < r.end).map((r) => r.style)),
  }))
  const at = Math.min(op.at, units.length)
  const end = op.kind === 'insert' ? at : Math.min(at + op.length, units.length)
  const high = (u: string | undefined) => u !== undefined && /[\uD800-\uDBFF]/.test(u)
  const low = (u: string | undefined) => u !== undefined && /[\uDC00-\uDFFF]/.test(u)
  for (const cut of new Set([at, end])) {
    const [b, a] = [units[cut - 1], units[cut]]
    if (b && a && high(b.unit) && low(a.unit)) b.unit = a.unit = '\uFFFD'
  }
  if (op.kind === 'insert') {
    const style = at > 0 ? (units[at - 1]?.style ?? {}) : {}
    units.splice(
      at,
      0,
      ...[...op.text].flatMap((ch) =>
        [...Array(ch.length).keys()].map((k) => ({ unit: ch.charAt(k), style: { ...style } })),
      ),
    )
  } else if (op.kind === 'delete') units.splice(at, end - at)
  else {
    for (let n = at; n < end; n++) {
      const unit = units[n]
      if (unit) unit.style = withRunStyle(unit.style, op.style)
    }
  }
  const runs: TextValue['runs'] = []
  units.forEach(({ style }, n) => {
    if (Object.keys(style).length === 0) return
    const last = runs.at(-1)
    if (last && last.end === n && JSON.stringify(sortedObj(last.style)) === JSON.stringify(sortedObj(style)))
      last.end = n + 1
    else runs.push({ start: n, end: n + 1, style })
  })
  return { text: units.map((u) => u.unit).join(''), runs }
}

function randomOp(random: () => number, length: number): TextOp {
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)] as T
  const kind =
    length === 0
      ? 'insert'
      : pick(
          length > 40 ? (['insert', 'delete', 'style'] as const) : (['insert', 'insert', 'delete', 'style'] as const),
        )
  if (kind === 'insert') return { kind, at: Math.floor(random() * (length + 1)), text: pick(PIECES) + pick(PIECES) }
  const at = Math.floor(random() * length)
  const span = 1 + Math.floor(random() * Math.min(length - at, 5))
  if (kind === 'delete') return { kind, at, length: span }
  const key = pick(Object.keys(RUN_STYLES) as (keyof typeof RUN_STYLES)[])
  return { kind, at, length: span, style: { [key]: pick(RUN_STYLES[key] as unknown[]) } as RunStyle }
}

describe('text-value operations', () => {
  it('handles huge pastes without stack overflow, merges runs, splits surrogates safely, and clamps out-of-range offsets', () => {
    const big = 'x'.repeat(200_000)
    const pasted = applyTextOp(
      { text: 'Hi', runs: [{ start: 0, end: 2, style: { color: '#FF0000FF' } }] },
      { kind: 'insert', at: 2, text: big },
    )
    expect(pasted.text.length).toBe(big.length + 2)
    expect(pasted.runs).toEqual([{ start: 0, end: big.length + 2, style: { color: '#FF0000FF' } }])

    const merged = applyTextOp(
      {
        text: 'abc',
        runs: [
          { start: 0, end: 1, style: { fontWeight: 700 } },
          { start: 2, end: 3, style: { fontWeight: 700 } },
        ],
      },
      { kind: 'style', at: 1, length: 1, style: { fontWeight: 700 } },
    )
    expect(merged.runs).toEqual([{ start: 0, end: 3, style: { fontWeight: 700 } }])

    expect(applyTextOp({ text: 'a😀b', runs: [] }, { kind: 'insert', at: 2, text: 'x' }).text).toBe('a\uFFFDx\uFFFDb')
    expect(
      applyTextOp(
        { text: 'ab', runs: [{ start: 0, end: 2, style: { fontWeight: 700 } }] },
        { kind: 'insert', at: 5, text: 'c' },
      ).text,
    ).toBe('abc')

    const grad = RUN_STYLES.gradient?.[0]
    if (!grad) throw new Error('missing gradient fixture')
    expect(
      applyTextOp(
        { text: 'Sale', runs: [{ start: 0, end: 4, style: { gradient: grad, features: { liga: false } } }] },
        {
          kind: 'style',
          at: 0,
          length: 2,
          style: { color: '#00FF00FF', features: { tnum: true } },
        },
      ).runs,
    ).toEqual([
      { start: 0, end: 2, style: { color: '#00FF00FF', features: { liga: false, tnum: true } } },
      { start: 2, end: 4, style: { gradient: grad, features: { liga: false } } },
    ])
  })

  it.each([1, 2])('matches the unit reference model across 150 random edits (seed %i)', (seed) => {
    const random = seeded(seed)
    let value: TextValue = { text: 'Summer sale', runs: [{ start: 0, end: 6, style: { fontWeight: 800 } }] }
    let model = value
    for (let step = 0; step < 150; step++) {
      const op = randomOp(random, value.text.length)
      value = applyTextOp(value, op)
      model = modelOp(model, op)
      expect(value).toEqual(model)
    }
  })

  it('finds case-insensitive non-overlapping matches skipping surrogate halves and replaces ranges preserving style', () => {
    expect(matchesIn('Sale, sale, SALE!', 'sale')).toEqual([0, 6, 12])
    expect(matchesIn('a😀b', String.fromCharCode(0xd83d))).toEqual([])
    expect(matchesIn('a😀b😀', '😀')).toEqual([1, 4])

    const BOLD = { fontWeight: 700 } as const
    const repRange = (v: TextValue, s: number, e: number, ins: string) =>
      replaceRangeOps(v.text, s, e, ins).reduce(applyTextOp, v)
    expect(repRange({ text: 'Big sale', runs: [{ start: 4, end: 8, style: BOLD }] }, 4, 8, 'deal')).toEqual({
      text: 'Big deal',
      runs: [{ start: 4, end: 8, style: BOLD }],
    })
    expect(repRange({ text: 'a😀bc', runs: [{ start: 1, end: 3, style: BOLD }] }, 1, 4, 'XY')).toEqual({
      text: 'aXYc',
      runs: [{ start: 1, end: 3, style: BOLD }],
    })

    const repAll = (v: TextValue, f: string, r: string) => replaceOps(v.text, f, r).reduce(applyTextOp, v)
    expect(repAll({ text: 'Big sale, BIG deals', runs: [{ start: 10, end: 13, style: BOLD }] }, 'big', 'Huge')).toEqual(
      {
        text: 'Huge sale, Huge deals',
        runs: [{ start: 11, end: 15, style: BOLD }],
      },
    )
    expect(repAll({ text: 'cat cat', runs: [] }, 'cat', 'cats').text).toBe('cats cats')
  })
})
