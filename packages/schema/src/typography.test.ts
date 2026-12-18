import { describe, expect, it } from 'vitest'

import { parseDesign } from './design.ts'
import { fontUses, textFontUses } from './font-uses.ts'
import { RunStyle, TextProps, TextStyle } from './layers.ts'
import { PHONE_WIDTH, READABLE_TEXT_PX, readableTextSize, shownScale, smallestLetters } from './readable-text.ts'
import { SIZE_PRESETS } from './sizes.ts'
import { minimal } from './test-design.ts'
import {
  Features,
  inColour,
  LetterSpacing,
  letterSpacingPx,
  shownGradient,
  shownImage,
  withRunStyle,
} from './typography.ts'
import type { TextLook } from './variables.ts'

const SWEEP = {
  type: 'linear' as const,
  from: { x: 0, y: 0 },
  to: { x: 1, y: 0 },
  stops: [
    { offset: 0, color: '#FF2E7EFF' },
    { offset: 1, color: '#3D6BFFFF' },
  ],
}
const PHOTO = { type: 'image' as const, assetId: 'photo', fit: 'fill' as const, opacity: 1 }

describe('typography', () => {
  it('validates LetterSpacing defaults/units and computes letterSpacingPx', () => {
    expect(LetterSpacing.parse({ unit: 'px', value: -1.5 })).toEqual({ unit: 'px', value: -1.5 })
    expect(LetterSpacing.parse({ unit: 'percent', value: 2 })).toEqual({ unit: 'percent', value: 2 })
    expect(LetterSpacing.safeParse(2).success).toBe(false)
    expect(LetterSpacing.safeParse({ unit: 'em', value: 2 }).success).toBe(false)
    expect(TextStyle.parse({ fontFamily: 'Inter', fontSize: 20, color: '#000000FF' }).letterSpacing).toEqual({
      unit: 'percent',
      value: 0,
    })
    expect([
      letterSpacingPx({ unit: 'px', value: 1.5 }, 40),
      letterSpacingPx({ unit: 'percent', value: 2 }, 50),
      letterSpacingPx({ unit: 'percent', value: -10 }, 30),
    ]).toEqual([1.5, 1, -3])
  })

  it('validates four-char printable ASCII OpenType Features tags', () => {
    expect(Features.parse({ liga: false, tnum: true, ss01: true })).toEqual({ liga: false, tnum: true, ss01: true })
    for (const tag of ['lig', 'ligat', 'ligä', 'li\u0000a', ''])
      expect(Features.safeParse({ [tag]: true }).success).toBe(false)
    const issues = RunStyle.safeParse({ features: { ligature: true } }).error?.issues ?? []
    expect(issues.length).toBeGreaterThan(0)
    expect(issues.every((i) => i.path[0] === 'features')).toBe(true)
  })

  it('validates text gradient/image fills, mutual exclusion in style and runs, and outline.under', () => {
    expect(
      TextStyle.parse({ fontFamily: 'Inter', fontSize: 20, color: '#000000FF', gradient: SWEEP }).gradient,
    ).toEqual(SWEEP)
    expect(
      RunStyle.parse({ gradient: { type: 'radial', center: { x: 0.5, y: 0.5 }, radius: 0.5, stops: SWEEP.stops } }),
    ).toBeDefined()
    expect(
      RunStyle.parse({ gradient: { type: 'angular', center: { x: 0.5, y: 0.5 }, angle: 0, stops: SWEEP.stops } }),
    ).toBeDefined()
    expect(RunStyle.safeParse({ gradient: { type: 'solid', color: '#000000FF' } }).success).toBe(false)
    expect(RunStyle.parse({ image: { type: 'image', assetId: 'photo' } }).image).toEqual(PHOTO)
    expect(RunStyle.safeParse({ image: { ...PHOTO, fit: 'tile', tileScale: 0.5 } }).success).toBe(true)
    expect(RunStyle.safeParse({ image: { ...PHOTO, fit: 'crop' } }).success).toBe(false)
    expect(RunStyle.parse({ outline: { width: 2, color: '#000000FF', under: true } }).outline?.under).toBe(true)

    const props = (style: object, runs: object[] = []) => ({
      x: 0,
      y: 0,
      width: 100,
      height: 40,
      text: 'Sale',
      style: { fontFamily: 'Inter', fontSize: 20, color: '#000000FF', ...style },
      runs,
    })
    expect(
      TextProps.safeParse(props({ gradient: SWEEP }, [{ start: 0, end: 2, style: { image: PHOTO } }])).success,
    ).toBe(true)
    const bothBase = TextProps.safeParse(props({ gradient: SWEEP, image: PHOTO }))
    expect(bothBase.success).toBe(false)
    expect(bothBase.error?.issues[0]?.path).toEqual(['style'])
    const bothRun = TextProps.safeParse(props({}, [{ start: 0, end: 2, style: { image: PHOTO, gradient: SWEEP } }]))
    expect(bothRun.success).toBe(false)
    expect(bothRun.error?.issues[0]?.path).toEqual(['runs', 0, 'style'])
  })

  it('resolves shownGradient, shownImage, and strips non-solid paints in inColour', () => {
    expect(shownGradient({ gradient: SWEEP })).toBe(SWEEP)
    expect(shownGradient({ gradient: { ...SWEEP, visible: false } })).toBeNull()
    expect(shownImage({ image: PHOTO })).toBe(PHOTO)
    expect(shownImage({ image: { ...PHOTO, visible: false } })).toBeNull()
    expect(inColour({ color: '#000000FF', gradient: SWEEP, fontSize: 20 }, '#FF0000FF')).toEqual({
      color: '#FF0000FF',
      fontSize: 20,
    })
    expect(inColour({ color: '#000000FF', image: PHOTO, fontSize: 20 }, '#FF0000FF')).toEqual({
      color: '#FF0000FF',
      fontSize: 20,
    })
  })

  it('merges feature tags and treats colour, gradient, and image as mutually exclusive paints in withRunStyle', () => {
    const base: RunStyle = { fontSize: 20, features: { liga: false, tnum: true } }
    expect(withRunStyle(base, { fontSize: 30, features: { tnum: false, zero: true } })).toEqual({
      fontSize: 30,
      features: { liga: false, tnum: false, zero: true },
    })
    const red = '#FF0000FF'
    const blue = '#0000FFFF'
    expect(withRunStyle<RunStyle>({ color: blue, gradient: SWEEP }, { color: red })).toEqual({ color: red })
    expect(withRunStyle<RunStyle>({ color: blue, image: PHOTO }, { gradient: SWEEP })).toEqual({
      color: blue,
      gradient: SWEEP,
    })
    expect(withRunStyle<RunStyle>({ color: blue, gradient: SWEEP }, { image: PHOTO })).toEqual({
      color: blue,
      image: PHOTO,
    })
    expect(withRunStyle<RunStyle>({ color: blue, image: PHOTO }, { fontSize: 30 })).toEqual({
      color: blue,
      image: PHOTO,
      fontSize: 30,
    })
  })
})

describe('readable-text', () => {
  it('computes shownScale and readableTextSize for Google Display, mobile-scaled, and all SIZE_PRESETS', () => {
    expect([shownScale(300, 250), shownScale(728, 90), shownScale(PHONE_WIDTH, 640), shownScale(200, 200)]).toEqual([
      1, 1, 1, 1,
    ])
    expect(shownScale(1080, 1080)).toBe(1080 / PHONE_WIDTH)
    expect(readableTextSize(300, 250)).toBe(READABLE_TEXT_PX)
    expect(readableTextSize(1080, 1080)).toBe(33)
    expect(readableTextSize(1280, 720)).toBeCloseTo(39.11, 2)
    for (const { width, height } of SIZE_PRESETS)
      expect(readableTextSize(width, height)).toBeGreaterThanOrEqual(READABLE_TEXT_PX)
  })

  it('finds smallestLetters across scaled non-whitespace runs and returns undefined for whitespace-only text', () => {
    const parse = (words: string, runs: object[]) =>
      TextProps.parse({
        x: 0,
        y: 0,
        width: 300,
        height: 100,
        text: words,
        runs,
        style: { fontFamily: 'Noto Sans', fontSize: 40, fontWeight: 700, color: '#111111FF' },
      })
    expect(
      smallestLetters(
        parse('Sale ends soon', [
          { start: 4, end: 5, style: { fontSize: 8 } },
          { start: 5, end: 9, style: { fontSize: 20, fontWeight: 400 } },
        ]),
        0.5,
      ),
    ).toEqual({ size: 10, weight: 400 })
    expect(smallestLetters(parse('   ', []), 1)).toBeUndefined()
  })
})

describe('font-uses', () => {
  const makeTextLayer = (props: object, bindings?: Record<string, string>) => {
    const parsed = parseDesign({
      ...minimal(),
      nodes: {
        t: {
          type: 'text',
          parentId: 'sq',
          link: 't',
          index: 'a0',
          name: 'T',
          ...(bindings ? { bindings } : {}),
          props: {
            x: 0,
            y: 0,
            width: 10,
            height: 10,
            text: 'Big sale today',
            style: { fontFamily: 'Inter', fontSize: 20, color: '#000000FF' },
            ...props,
          },
        },
      },
    })
    if (!parsed.success || parsed.design.nodes.t?.type !== 'text') throw new Error('expected text layer')
    return parsed.design.nodes.t
  }

  it('deduplicates fontUses across texts including script fallback fonts', () => {
    const d = minimal()
    const props = (words: string, style: object, runs: unknown[] = []) => ({
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      text: words,
      style: { fontFamily: 'Inter', fontSize: 20, color: '#000000FF', ...style },
      runs,
    })
    Object.assign(d.nodes, {
      a: {
        type: 'text',
        parentId: 'sq',
        link: 'a',
        index: 'a5',
        name: 'A',
        props: props('Sale 新品', {}, [{ start: 0, end: 4, style: { fontWeight: 700 } }]),
      },
      b: { type: 'text', parentId: 'sq', link: 'b', index: 'a6', name: 'B', props: props('Sale', { fontWeight: 700 }) },
    })
    const parsed = parseDesign(d)
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    expect(fontUses(parsed.design)).toEqual([
      { family: 'Inter', weight: 400, style: 'normal' },
      { family: 'Inter', weight: 700, style: 'normal' },
      { family: 'Noto Sans SC', weight: 400, style: 'normal' },
      { family: 'Noto Sans SC', weight: 700, style: 'normal' },
    ])
  })

  it('merges overlapping runs, emits Hebrew/emoji script fonts, applies brand textStyle, and memoizes', () => {
    const overlapping = makeTextLayer({
      runs: [
        { start: 0, end: 8, style: { fontWeight: 700 } },
        { start: 4, end: 14, style: { fontStyle: 'italic' } },
        { start: 9, end: 14, style: { fontFamily: 'Lobster' } },
      ],
    })
    expect(textFontUses(overlapping)).toEqual([
      { family: 'Inter', weight: 400, style: 'normal' },
      { family: 'Inter', weight: 700, style: 'normal' },
      { family: 'Inter', weight: 400, style: 'italic' },
      { family: 'Inter', weight: 700, style: 'italic' },
      { family: 'Lobster', weight: 400, style: 'italic' },
    ])
    expect(textFontUses(overlapping)).toBe(textFontUses(overlapping))

    const scripts = makeTextLayer({ text: 'שלום 🎉', runs: [{ start: 0, end: 2, style: { fontWeight: 900 } }] })
    expect(textFontUses(scripts)).toEqual([
      { family: 'Inter', weight: 400, style: 'normal' },
      { family: 'Inter', weight: 900, style: 'normal' },
      { family: 'Noto Color Emoji', weight: 400, style: 'normal' },
      { family: 'Noto Color Emoji', weight: 900, style: 'normal' },
      { family: 'Noto Sans Hebrew', weight: 400, style: 'normal' },
      { family: 'Noto Sans Hebrew', weight: 900, style: 'normal' },
    ])

    const look: TextLook = {
      fontFamily: 'Anton',
      fontWeight: 800,
      fontStyle: 'italic',
      lineHeight: 1.2,
      letterSpacing: { unit: 'px', value: 0 },
      textCase: 'none',
    }
    expect(textFontUses(makeTextLayer({}, { textStyle: 'brand:headline' }), { 'brand:headline': look })).toEqual([
      { family: 'Anton', weight: 800, style: 'italic' },
    ])
  })
})
