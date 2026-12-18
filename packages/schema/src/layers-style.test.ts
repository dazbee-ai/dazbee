import { describe, expect, it } from 'vitest'

import { AutoLayout, Constraints, gridColumns, Layer, layoutOf, ratioLocked, UnplacedLayer } from './layers.ts'
import {
  boundFillIndex,
  changeFill,
  ImageCrop,
  ImagePaint,
  type Paint,
  paintColour,
  showingFillIndex,
} from './paint.ts'
import { alphaOf, byCodeUnits, FractionalIndex, Id, inOrder, isNonEmpty, withAlpha, withHex } from './primitives.ts'
import { keepsEachCorner, LayerStyle, restyle, styleOf } from './style.ts'

const RED = '#E0262BFF'
const NAVY = '#14213DFF'
const WHITE: Paint = { type: 'solid', color: '#FFFFFFFF' }
const HIDDEN: Paint = { type: 'solid', color: '#000000FF', visible: false }
const IMAGE: Paint = { type: 'image', assetId: 'photo', fit: 'fill', opacity: 1 }
const GREY: Paint = { type: 'solid', color: '#D9D9D9FF' }

const graphic = (props: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  Layer.parse({
    type: 'graphic',
    parentId: 'f',
    link: 'g',
    index: 'a0',
    name: 'Shape',
    ...extra,
    props: {
      x: 10,
      y: 20,
      width: 100,
      height: 50,
      rotation: 15,
      shape: { kind: 'rect', cornerRadius: 8 },
      fills: [{ type: 'solid', color: RED }],
      strokes: [{ paint: { type: 'solid', color: NAVY }, width: 2 }],
      effects: [{ type: 'layerBlur', radius: 4 }],
      opacity: 0.5,
      blendMode: 'multiply',
      ...props,
    },
  })

const textLayer = (style: Record<string, unknown> = {}, props: Record<string, unknown> = {}, extra = {}) =>
  Layer.parse({
    type: 'text',
    parentId: 'f',
    link: 't',
    index: 'a1',
    name: 'Text',
    ...extra,
    props: {
      x: 0,
      y: 0,
      width: 300,
      height: 80,
      text: 'Sale',
      style: { fontFamily: 'Inter', fontSize: 40, color: NAVY, ...style },
      ...props,
    },
  })

describe('primitives', () => {
  it('orders strings and records by UTF-16 code units without mutating input', () => {
    expect(['b', 'a', 'B', 'A'].sort(byCodeUnits)).toEqual(['A', 'B', 'a', 'b'])
    expect(byCodeUnits('😀', '\uFFFF')).toBe(-1)
    expect([isNonEmpty(['a']), isNonEmpty([])]).toEqual([true, false])

    const pages = {
      p3: { order: 'a2' },
      p1: { order: 'a0' },
      p2b: { order: 'a1' },
      p2a: { order: 'a1' },
    }
    const keysBefore = Object.keys(pages)
    expect(inOrder(pages).map(([id]) => id)).toEqual(['p1', 'p2a', 'p2b', 'p3'])
    expect(Object.keys(pages)).toEqual(keysBefore)
    expect(inOrder({ b: { order: 'a' }, a: { order: 'B' }, Z: { order: 'a' } }).map(([id]) => id)).toEqual([
      'a',
      'Z',
      'b',
    ])
  })

  it('converts colour alpha and RGB hex components with clamping', () => {
    expect(alphaOf('#FF000080')).toBeCloseTo(128 / 255)
    expect([alphaOf('#ff0000ff'), alphaOf('#FF000000'), alphaOf('#FF0000')]).toEqual([1, 0, 1])
    expect([
      withAlpha('#12AB34FF', 0.5),
      withAlpha('#12ab34', 0),
      withAlpha('#12AB3400', 2),
      withAlpha('#12AB34FF', -1),
    ]).toEqual(['#12AB3480', '#12ab3400', '#12AB34FF', '#12AB3400'])
    expect([withHex('#12AB3480', '#FFFFFF'), withHex('#12AB34', '#000000')]).toEqual(['#FFFFFF80', '#000000FF'])
  })

  it('validates FractionalIndex and Id bounds while blocking __proto__', () => {
    expect(FractionalIndex.safeParse('a0V').success).toBe(true)
    expect(FractionalIndex.safeParse('a'.repeat(128)).success).toBe(true)
    for (const bad of ['', 'a-0', 'a'.repeat(129)]) expect(FractionalIndex.safeParse(bad).success).toBe(false)

    for (const ok of ['a', 'feed-square_2', 'constructor', 'x'.repeat(64)]) expect(Id.safeParse(ok).success).toBe(true)
    for (const bad of ['', 'bad id!', 'x'.repeat(65)]) expect(Id.safeParse(bad).success).toBe(false)
    expect(Id.safeParse('__proto__').error?.issues.map((i) => i.message)).toEqual(['an id is never "__proto__"'])
  })
})

describe('paint', () => {
  it('validates ImageCrop positive size (allowing negative origin) and ImagePaint tileScale bounds', () => {
    expect(ImageCrop.safeParse({ x: -120, y: -40, width: 900, height: 600 }).success).toBe(true)
    expect(ImageCrop.safeParse({ x: 0, y: 0, width: 0, height: 600 }).success).toBe(false)
    expect(ImageCrop.safeParse({ x: 0, y: 0, width: 900, height: -1 }).success).toBe(false)

    for (const tileScale of [0.01, 0.5, 10])
      expect(ImagePaint.parse({ ...IMAGE, fit: 'tile', tileScale })).toMatchObject({ tileScale })
    expect(ImagePaint.parse(IMAGE)).not.toHaveProperty('tileScale')
    for (const tileScale of [0.0099, 10.01, 0, -1])
      expect(ImagePaint.safeParse({ ...IMAGE, tileScale }).success).toBe(false)
  })

  it('finds topmost visible fills and updates or appends fills immutably via changeFill and paintColour', () => {
    expect([boundFillIndex([WHITE, IMAGE, HIDDEN]), boundFillIndex([IMAGE])]).toEqual([0, -1])
    expect([showingFillIndex([WHITE, IMAGE, HIDDEN]), showingFillIndex([HIDDEN]), showingFillIndex([])]).toEqual([
      1, -1, -1,
    ])

    const fills = [WHITE, IMAGE]
    expect(changeFill(fills, 0, () => HIDDEN, GREY)).toEqual([HIDDEN, IMAGE])
    expect(fills).toEqual([WHITE, IMAGE])
    expect(changeFill([IMAGE], -1, paintColour('#2f6bff'), GREY)).toEqual([
      IMAGE,
      { type: 'solid', color: '#2F6BFFFF' },
    ])
    expect(paintColour('#2f6bff')({ ...WHITE, opacity: 0.5 })).toEqual({
      type: 'solid',
      color: '#2F6BFFFF',
      opacity: 0.5,
    })
    expect(paintColour('#2F6BFF')(IMAGE)).toEqual({ type: 'solid', color: '#2F6BFFFF' })
  })
})

describe('layers', () => {
  const place = { parentId: 'sq', link: 'l', index: 'a0', name: 'L' }
  const box = { x: 0, y: 0, width: 10, height: 10 }
  const text = { ...box, text: 'Hi', style: { fontFamily: 'Noto Sans', fontSize: 12, color: '#000000FF' } }
  const shape = { ...box, shape: { kind: 'rect' } }

  it('validates Constraints axes and AutoLayout wrap/grid column bounds', () => {
    expect(Constraints.parse({ horizontal: 'leftRight', vertical: 'topBottom' })).toEqual({
      horizontal: 'leftRight',
      vertical: 'topBottom',
    })
    expect(
      Constraints.safeParse({ horizontal: 'top', vertical: 'top' }).error?.issues.map((i) => i.path.join('.')),
    ).toEqual(['horizontal'])
    expect(Constraints.safeParse({ horizontal: 'left' }).error?.issues.map((i) => i.path.join('.'))).toEqual([
      'vertical',
    ])

    expect(
      AutoLayout.parse({ direction: 'row', gap: 8, wrap: true, lineGap: -4, alignLines: 'space-between' }),
    ).toMatchObject({ direction: 'row', wrap: true, lineGap: -4, alignLines: 'space-between' })
    expect(AutoLayout.safeParse({ direction: 'row', alignLines: 'center' }).success).toBe(false)
    expect(AutoLayout.parse({ direction: 'grid', columns: 12 })).toMatchObject({ columns: 12 })
    for (const columns of [0, 13, 2.5]) expect(AutoLayout.safeParse({ direction: 'grid', columns }).success).toBe(false)

    expect([gridColumns({}), gridColumns({ columns: 4 })]).toEqual([2, 4])
    expect([layoutOf({}), layoutOf({ layout: { direction: 'grid' } })]).toEqual(['free', 'grid'])
  })

  it('enforces layer-type rules for wrapStyle, flip, lockRatio, min/max size limits, and constraints', () => {
    const parsedText = Layer.parse({ ...place, type: 'text', props: text })
    expect(parsedText.type === 'text' && parsedText.props.wrapStyle).toBe('auto')
    expect(Layer.safeParse({ ...place, type: 'text', props: { ...text, wrapStyle: 'even' } }).success).toBe(false)

    const limits = { minWidth: 300, maxWidth: 200, minHeight: 0, maxHeight: 40 }
    for (const [type, props] of [
      ['graphic', shape],
      ['text', text],
      ['box', box],
    ] as const) {
      const parsed = Layer.parse({ ...place, type, props: { ...props, flipX: true, lockRatio: true, ...limits } }).props
      expect(parsed).toMatchObject({ flipX: true, lockRatio: true, ...limits })
      expect(Layer.safeParse({ ...place, type, props: { ...props, maxWidth: -1 } }).success).toBe(false)
    }

    const groupProps = Layer.parse({
      ...place,
      type: 'group',
      props: {
        ...box,
        flipX: true,
        lockRatio: true,
        ...limits,
        constraints: { horizontal: 'right', vertical: 'center' },
      },
    }).props
    expect(groupProps).toMatchObject({ constraints: { horizontal: 'right', vertical: 'center' } })
    for (const key of ['flipX', 'lockRatio', 'maxWidth']) expect(groupProps).not.toHaveProperty(key)
    expect(
      Layer.parse({ ...place, type: 'boolean', props: { ...box, flipY: true, lockRatio: true } }).props,
    ).not.toHaveProperty('lockRatio')
    expect([ratioLocked({ lockRatio: true }), ratioLocked({ lockRatio: false }), ratioLocked({ width: 10 })]).toEqual([
      true,
      false,
      false,
    ])
  })

  it('parses UnplacedLayer into Layer once placed and rejects invalid props or unknown types', () => {
    const raw = { type: 'graphic', name: 'Shape', props: shape, role: 'badge', lock: { move: true } }
    const unplaced = UnplacedLayer.parse(raw)
    expect(unplaced).not.toHaveProperty('parentId')
    expect(Layer.parse({ ...unplaced, ...place })).toEqual(Layer.parse({ ...raw, ...place }))

    const issues = (v: unknown) => UnplacedLayer.safeParse(v).error?.issues.map((i) => i.path.join('.')) ?? []
    expect(issues({ ...raw, props: { ...shape, width: -1 } })).toEqual(['props.width'])
    expect(issues({ ...raw, type: 'text' })).toEqual(['props.text', 'props.style'])
    expect(issues({ ...raw, type: 'shape' })).toEqual(['type'])
  })
})

describe('styleOf, restyle & keepsEachCorner', () => {
  const group = Layer.parse({
    type: 'group',
    parentId: 'f',
    link: 'grp',
    index: 'a2',
    name: 'Group',
    props: { x: 0, y: 0, width: 10, height: 10 },
  })

  it('extracts visual style without geometry or fontSize, preserving per-corner radii and bindings', () => {
    const gStyle = styleOf(graphic({}, { bindings: { fill: 'brand:primary' } }))
    expect(LayerStyle.parse(gStyle)).toEqual(gStyle)
    expect(gStyle).toMatchObject({
      opacity: 0.5,
      blendMode: 'multiply',
      corners: 8,
      bindings: { fill: 'brand:primary' },
    })
    for (const key of ['x', 'y', 'width', 'height', 'rotation']) expect(gStyle).not.toHaveProperty(key)
    expect(styleOf(graphic({ shape: { kind: 'rect', cornerRadius: 0, corners: [1, 2, 3, 4] } })).corners).toEqual([
      1, 2, 3, 4,
    ])
    expect(styleOf(graphic({ shape: { kind: 'ellipse' } })).corners).toBeUndefined()

    const tStyle = styleOf(textLayer({ fontWeight: 700, features: { tnum: true } }, { paragraphSpacing: 6 }))
    expect(tStyle.text).toMatchObject({
      fontFamily: 'Inter',
      fontWeight: 700,
      paragraphSpacing: 6,
      features: { tnum: true },
    })
    expect(JSON.stringify(tStyle)).not.toContain('fontSize')
    expect(tStyle.fills).toBeUndefined()
  })

  it('applies diffs across compatible layer properties, converts passThrough blendMode, and handles corners', () => {
    const layer = graphic()
    expect(restyle(layer, styleOf(layer))).toBeNull()

    const diff = restyle(
      layer,
      styleOf(graphic({ fills: [{ type: 'solid', color: NAVY }], opacity: 1, blendMode: 'normal' })),
    )
    expect(diff?.patch).toEqual({ fills: [{ type: 'solid', color: NAVY }], opacity: 1, blendMode: 'normal' })

    expect(restyle(layer, styleOf(textLayer()))?.patch).not.toHaveProperty('fills')
    expect(restyle(textLayer(), styleOf(layer))?.patch).not.toHaveProperty('style')
    expect(restyle(layer, styleOf(group))?.patch.blendMode).toBe('normal')

    const corners = styleOf(graphic({ shape: { kind: 'rect', cornerRadius: 0, corners: [1, 2, 3, 4] } }))
    expect(restyle(layer, corners)?.patch.shape).toEqual({ kind: 'rect', cornerRadius: 8, corners: [1, 2, 3, 4] })
    expect(restyle(graphic({ shape: { kind: 'star', cornerRadius: 0 } }), corners)?.patch.shape).toMatchObject({
      kind: 'star',
      cornerRadius: 1,
    })
    expect(restyle(graphic({ shape: { kind: 'ellipse' }, opacity: 1 }), styleOf(layer))?.patch).not.toHaveProperty(
      'shape',
    )
    expect([
      keepsEachCorner({ type: 'box', props: { cornerRadius: 0 } } as never),
      keepsEachCorner(layer),
      keepsEachCorner(graphic({ shape: { kind: 'polygon', sides: 5 } })),
      keepsEachCorner(graphic({ shape: { kind: 'ellipse' } })),
    ]).toEqual([true, true, false, false])
  })

  it('restores and clears text styling including gradient, image, curve, bounce, turn, extrusion, and raise', () => {
    const gradient = {
      type: 'linear',
      from: { x: 0, y: 0 },
      to: { x: 1, y: 1 },
      stops: [
        { offset: 0, color: RED },
        { offset: 1, color: NAVY },
      ],
    }
    const outline = { width: 2, color: RED, under: true }
    const curve = { shape: 'circle', amount: 70 }
    const bounce = { style: 'random', amount: 40, seed: 7 }
    const extrusion = { depth: 20, angle: 135, color: RED }
    const rich = textLayer(
      { fontFamily: 'Lora', fontWeight: 600, gradient, outline, turn: -12, raise: 30 },
      { curve, bounce, extrusion },
    )
    const swept = styleOf(rich)
    const pasted = restyle(textLayer({ fontSize: 22 }, { paragraphSpacing: 4 }), swept)?.patch
    expect(pasted).toMatchObject({ curve, bounce, extrusion, paragraphSpacing: undefined })
    expect(pasted?.style).toMatchObject({ fontFamily: 'Lora', fontSize: 22, gradient, outline, turn: -12, raise: 30 })

    const cleared = restyle(rich, styleOf(textLayer()))?.patch
    expect(cleared).toMatchObject({ curve: undefined, bounce: undefined, extrusion: undefined })
    for (const key of ['gradient', 'turn', 'raise']) expect(cleared?.style).not.toHaveProperty(key)
    expect(restyle(rich, swept)).toBeNull()

    const image = { type: 'image', assetId: 'marble', fit: 'tile', opacity: 1, tileScale: 0.5 }
    expect(restyle(textLayer(), styleOf(textLayer({ image })))?.patch.style).toMatchObject({ image })
    expect(restyle(textLayer({ image }), styleOf(textLayer()))?.patch.style).not.toHaveProperty('image')
  })

  it('defaults omitted legacy text style keys to null when parsing older LayerStyle payloads', () => {
    const omitted = new Set(['gradient', 'image', 'curve', 'extrusion', 'raise', 'bounce', 'turn'])
    const base = styleOf(textLayer())
    const copied = {
      ...base,
      text: Object.fromEntries(Object.entries(base.text ?? {}).filter(([k]) => !omitted.has(k))),
    }
    expect(LayerStyle.parse(copied).text).toMatchObject({
      gradient: null,
      image: null,
      curve: null,
      extrusion: null,
      raise: null,
      bounce: null,
      turn: null,
    })
  })

  it('updates affected bindings, preserves unrelated bindings, and ignores binding key order', () => {
    const bound = styleOf(graphic({}, { bindings: { fill: 'brand:primary' } }))
    expect(restyle(graphic(), bound)?.bindings).toEqual({ fill: 'brand:primary' })
    expect(restyle(graphic({}, { bindings: { fill: 'brand:primary' } }), styleOf(graphic()))?.bindings).toEqual({})

    const kept = restyle(textLayer({}, {}, { bindings: { fontFamily: 'brand:heading' } }), styleOf(graphic()))
    expect(kept).not.toBeNull()
    expect(kept).not.toHaveProperty('bindings')

    const multi = textLayer({}, {}, { bindings: { textColor: 'brand:ink', fontFamily: 'brand:heading' } })
    const reordered = { ...multi, bindings: { fontFamily: 'brand:heading', textColor: 'brand:ink' } } as typeof multi
    const change = restyle(reordered, { ...styleOf(multi), opacity: 0.5 })
    expect(change?.patch).toEqual({ opacity: 0.5 })
    expect(change).not.toHaveProperty('bindings')
  })
})
