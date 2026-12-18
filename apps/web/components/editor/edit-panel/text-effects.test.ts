// Edit-panel text paint, 3D extrusion, curves/bounce/letter-turn, and raise invariants against ONE shared editor instance.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Editor } from '@dazbee/editor'
import { type TestEditor, testEditor } from '@dazbee/editor/test-editor'
import { frameDesign } from '@dazbee/editor/test-matrix'
import { type ImagePaint, type Paint, type TextProps } from '@dazbee/schema'

import {
  CURVE_START,
  curveAmountPatch,
  pickBounce,
  pickCurve,
  sharedCurve,
  sharedTurn,
  turnAllPatch,
} from '@/components/editor/edit-panel/text-tab/curves.ts'
import { sharedRaise, textWithRaise } from '@/components/editor/edit-panel/text-tab/raise.ts'

import { depthPatch, EXTRUSION_START, pickExtrusion, sharedExtrusion, sidesPatch } from './extrusion.ts'
import { set, type Style, type Target, textStyle } from './target.ts'
import { colourTexts, pickTextPaint, shownTextPaint, textPaint } from './text-paint.ts'

const PIXEL = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)
const STYLE = {
  fontFamily: 'Noto Sans',
  fontWeight: 400,
  fontStyle: 'normal',
  fontSize: 40,
  color: '#112233FF',
  letterSpacing: { unit: 'percent', value: 0 },
} as const
const PHOTO = { type: 'image', assetId: 'photo-1', fit: 'fill', opacity: 1 } as const
const TILED = { type: 'image', assetId: 'pattern-1', fit: 'tile', tileScale: 0.5, opacity: 1 } as const
const LINEAR: Paint = {
  type: 'linear',
  from: { x: 0, y: 0 },
  to: { x: 1, y: 0 },
  stops: [
    { offset: 0, color: '#FF0000FF' },
    { offset: 1, color: '#0000FFFF' },
  ],
}
const RED: Paint = { type: 'solid', color: '#FF0000FF' }

const DESIGN = frameDesign({
  name: 'Text Effects',
  nodes: {
    plain: {
      type: 'text',
      parentId: 'sq',
      index: 'a0',
      name: 'Plain',
      props: { x: 100, y: 100, width: 300, height: 60, text: 'Summer', boxMode: 'fixed', style: STYLE },
    },
    filled: {
      type: 'text',
      parentId: 'sq',
      index: 'a1',
      name: 'Filled',
      props: {
        x: 100,
        y: 200,
        width: 300,
        height: 60,
        text: 'Hats',
        boxMode: 'fixed',
        style: { ...STYLE, image: PHOTO },
      },
    },
    words: {
      type: 'text',
      parentId: 'sq',
      index: 'a2',
      name: 'Words',
      props: {
        x: 100,
        y: 300,
        width: 300,
        height: 60,
        text: 'FRESH BREW',
        boxMode: 'fixed',
        style: { ...STYLE, image: PHOTO },
        runs: [
          { start: 0, end: 6, style: { color: '#1A1420FF', fontWeight: 700 } },
          { start: 6, end: 10, style: { image: TILED } },
        ],
      },
    },
    wide: {
      type: 'text',
      parentId: 'sq',
      index: 'a3',
      name: 'Wide',
      props: { x: 100, y: 400, width: 200, height: 60, text: 'SALE', boxMode: 'autoWidth', style: STYLE },
    },
    kept: {
      type: 'text',
      parentId: 'sq',
      index: 'a4',
      name: 'Kept',
      props: {
        x: 100,
        y: 500,
        width: 240,
        height: 200,
        text: 'Summer sale on every hat',
        boxMode: 'fixed',
        list: 'bullet',
        align: 'justify',
        wrapStyle: 'balance',
        maxLines: 2,
        shrinkToFit: { min: 20, max: 40 },
        style: STYLE,
      },
    },
    turned: {
      type: 'text',
      parentId: 'sq',
      index: 'a5',
      name: 'Turned',
      props: {
        x: 100,
        y: 750,
        width: 200,
        height: 60,
        text: 'Hats',
        boxMode: 'autoWidth',
        style: { ...STYLE, turn: 10 },
        runs: [
          { start: 1, end: 2, style: { turn: -20 } },
          { start: 2, end: 3, style: { turn: 10, fontWeight: 700 } },
        ],
      },
    },
    price: {
      type: 'text',
      parentId: 'sq',
      index: 'a6',
      name: 'Price',
      props: {
        x: 100,
        y: 850,
        width: 200,
        height: 60,
        text: '$99',
        boxMode: 'autoWidth',
        style: STYLE,
        runs: [
          { start: 0, end: 1, style: { raise: 30 } },
          { start: 1, end: 3, style: { underline: true } },
        ],
      },
    },
  },
})

function targetOf(ed: TestEditor, ids: string[]): Target {
  const design = ed.core.design()
  return {
    editor: ed.core as unknown as Editor,
    ids,
    props: ids.map((id) => ed.core.drawnPropsOf(id)) as Target['props'],
    types: ids.map((id) => design.nodes[id]?.type ?? ''),
    names: ids.map((id) => design.nodes[id]?.name ?? ''),
    range: (ed.core.textSelectionStyles() as Style[] | null) ?? undefined,
  }
}

const styleOf = (ed: TestEditor, id: string) => ed.core.drawnPropsOf(id).style as Style

describe('edit-panel text paint, extrusion, curves, and raise', () => {
  let ed: TestEditor
  beforeAll(async () => {
    ed = await testEditor(DESIGN, { sources: { assetBytes: () => Promise.resolve(PIXEL) } })
  })
  afterAll(() => ed.end())

  it('switches whole-text and per-run text paint (image/gradient/solid) atomically in one undo step', () => {
    expect(textPaint({ ...STYLE, image: { ...PHOTO, visible: false } } as Style)).toEqual({
      type: 'solid',
      color: '#112233FF',
    })
    expect(shownTextPaint(targetOf(ed, ['filled', 'plain']))).toBe('mixed')

    ed.core.select(['words'])
    expect(colourTexts(targetOf(ed, ['words']), '#FF0000')).toBe(true)
    expect(shownTextPaint(targetOf(ed, ['words']))).toEqual(RED)
    expect((ed.core.drawnPropsOf('words').runs as { style: Style }[])[0]?.style.fontWeight).toBe(700)
    ed.core.session.undo()
    expect(shownTextPaint(targetOf(ed, ['words']))).toBe('mixed')

    ed.core.select(['filled'])
    expect(pickTextPaint(targetOf(ed, ['filled']), () => LINEAR)).toBe(true)
    expect(styleOf(ed, 'filled')).toEqual({ ...STYLE, gradient: LINEAR })
    expect(pickTextPaint(targetOf(ed, ['filled']), () => ({ type: 'solid', color: '#D9D9D9FF' }))).toBe(true)
    expect(styleOf(ed, 'filled')).toEqual({ ...STYLE, color: '#D9D9D9FF' })
    ed.core.session.undo()
    ed.core.session.undo()
    expect(styleOf(ed, 'filled')).toEqual({ ...STYLE, image: PHOTO })

    // Cropped image normalizes to fill on text, and editing a typed run scopes paint to that run.
    ed.core.select(['plain'])
    const cropped: ImagePaint = { ...PHOTO, fit: 'crop', crop: { x: 0, y: 0, width: 1, height: 1 } }
    expect(pickTextPaint(targetOf(ed, ['plain']), () => cropped)).toBe(true)
    expect(styleOf(ed, 'plain').image).toEqual(PHOTO)
    ed.core.session.undo()

    ed.core.perform('goIn')
    ed.modules.typing.selectText({ start: 1, end: 3 })
    expect(pickTextPaint(targetOf(ed, ['plain']), () => PHOTO)).toBe(true)
    expect(ed.core.drawnPropsOf('plain').runs).toEqual([{ start: 1, end: 3, style: { image: PHOTO } }])
    ed.core.session.undo()
    ed.core.select([])
  })

  it('toggles 3D extrusion and updates depth per-layer, refitting autoWidth boxes in one undo step', () => {
    const before = ed.core.drawnPropsOf('wide')
    expect(set(targetOf(ed, ['wide', 'kept']), (now) => pickExtrusion(now, true))).toBe(true)
    const wide = ed.core.drawnPropsOf('wide')
    expect(wide.extrusion).toEqual(EXTRUSION_START)
    expect(sharedExtrusion(targetOf(ed, ['wide', 'kept']).props)).toEqual({
      depth: 15,
      angle: 45,
      sides: 'shade',
      color: undefined,
    })
    expect(sidesPatch({ style: STYLE, extrusion: EXTRUSION_START }, 'colour')).toMatchObject({
      extrusion: { color: expect.any(String) },
    })

    expect(set(targetOf(ed, ['wide']), (now) => depthPatch(now, (d) => d + 10))).toBe(true)
    expect(ed.core.drawnPropsOf('wide').extrusion).toEqual({ depth: 25, angle: 45 })
    expect(Number(ed.core.drawnPropsOf('wide').width)).toBeGreaterThan(Number(wide.width))
    ed.core.session.undo()
    expect(set(targetOf(ed, ['wide', 'kept']), (now) => pickExtrusion(now, false))).toBe(true)
    expect(Number(wide.width)).toBeGreaterThan(Number(ed.core.drawnPropsOf('wide').width))
    ed.core.session.undo()
    ed.core.session.undo()
    expect(ed.core.drawnPropsOf('wide')).toEqual(before)
  })

  it('applies curve & bounce preserving box center and straight-text settings, and turns whole text or typed run atomically', () => {
    const beforeKept = ed.core.drawnPropsOf('kept')
    const centre = () => {
      const { x, y, width, height } = ed.core.drawnPropsOf('kept') as Record<string, number>
      return [(x ?? 0) + (width ?? 0) / 2, (y ?? 0) + (height ?? 0) / 2]
    }
    const [cx = 0, cy = 0] = centre()
    for (const step of [
      (now: Record<string, unknown>) => pickCurve(now, 'circle'),
      (now: Record<string, unknown>) => curveAmountPatch(now, () => 90),
      (now: Record<string, unknown>) => pickCurve(now, 'none'),
    ]) {
      expect(set(targetOf(ed, ['kept']), step)).toBe(true)
      const [x = 0, y = 0] = centre()
      expect(Math.abs(x - cx)).toBeLessThan(1)
      expect(Math.abs(y - cy)).toBeLessThan(1)
    }
    const restored = ed.core.drawnPropsOf('kept')
    expect([restored.width, restored.height, restored.list, restored.maxLines]).toEqual([240, 200, 'bullet', 2])
    ed.core.session.undo()
    ed.core.session.undo()
    ed.core.session.undo()
    expect(sharedCurve(targetOf(ed, ['kept']).props)).toEqual({ choice: 'none', amount: null })
    expect(CURVE_START).toBeGreaterThan(0)
    expect(ed.core.drawnPropsOf('kept')).toEqual(beforeKept)

    const beforeWide = ed.core.drawnPropsOf('wide')
    expect(set(targetOf(ed, ['wide']), (now) => pickBounce(now, 'wavy'))).toBe(true)
    const bouncedHeight = Number(ed.core.drawnPropsOf('wide').height)
    expect(set(targetOf(ed, ['wide']), (now) => pickBounce(now, 'none'))).toBe(true)
    expect(bouncedHeight).toBeGreaterThan(Number(ed.core.drawnPropsOf('wide').height))
    ed.core.session.undo()
    ed.core.session.undo()
    expect(ed.core.drawnPropsOf('wide')).toEqual(beforeWide)

    // Whole-text turn preserves non-turn run styles; typed-run turn scopes only to selection.
    const beforeTurned = ed.core.drawnPropsOf('turned')
    expect(set(targetOf(ed, ['turned']), (now) => turnAllPatch(now, 45))).toBe(true)
    expect(sharedTurn(targetOf(ed, ['turned']).props)).toBe(45)
    expect(
      (ed.core.drawnPropsOf('turned').runs as { style: { fontWeight?: number } }[]).some(
        (r) => r.style.fontWeight === 700,
      ),
    ).toBe(true)
    ed.core.session.undo()
    expect(ed.core.drawnPropsOf('turned')).toEqual(beforeTurned)

    ed.core.select(['wide'])
    ed.core.perform('goIn')
    ed.modules.typing.selectText({ start: 1, end: 3 })
    expect(textStyle(targetOf(ed, ['wide'])).setStyle('turn', 25)).toBe(true)
    expect(ed.core.drawnPropsOf('wide').runs).toEqual([{ start: 1, end: 3, style: { turn: 25 } }])
    ed.core.session.undo()
    ed.core.select([])
  })

  it('sets whole-text raise across mixed runs while preserving underline, in one undo step', () => {
    expect(sharedRaise([ed.core.drawnPropsOf('price')])).toBe('mixed')
    expect(set(targetOf(ed, ['price']), (now) => textWithRaise(now as TextProps, 15))).toBe(true)
    const now = ed.core.drawnPropsOf('price') as TextProps
    expect(sharedRaise([now])).toBe(15)
    expect(now.runs.some((r) => r.style.underline)).toBe(true)
    ed.core.session.undo()
    expect(sharedRaise([ed.core.drawnPropsOf('price')])).toBe('mixed')
  })
})
