import { describe, expect, it } from 'vitest'

import { type Constraints, type Design, type DesignInput, type Layer, parseDesign, type Rect } from '@dazbee/schema'

import {
  constraintsApply,
  constraintsOf,
  followingBoxes,
  guessedConstraints,
  stayedBoxes,
  stayedGuides,
} from './constraints.ts'
import { boundsOf, centreOf, round, scaleWithin } from './geometry.ts'

type H = Constraints['horizontal']
type V = Constraints['vertical']
type NodeInput = DesignInput['nodes'][string]

const PADDING = { top: 0, right: 0, bottom: 0, left: 0 }
const ROW = { layout: { direction: 'row', gap: 0, padding: PADDING } }
const FRAME: Rect = { x: 0, y: 0, width: 100, height: 100 }
const STYLE = { fontFamily: 'Noto Sans', fontSize: 12, color: '#000000FF' }

let order = 0
const layer = (
  parentId: string,
  type: 'graphic' | 'box' | 'group' | 'boolean' | 'text',
  at: Rect | [number, number, number, number],
  props: Record<string, unknown> = {},
  more: Record<string, unknown> = {},
): NodeInput => {
  order += 1
  const box = Array.isArray(at) ? { x: at[0], y: at[1], width: at[2], height: at[3] } : at
  const own = type === 'graphic' ? { shape: { kind: 'rect' } } : type === 'text' ? { text: 'Hi', style: STYLE } : {}
  return {
    type,
    parentId,
    link: `l${order}`,
    index: `a${order}`,
    name: type,
    props: { ...box, ...own, ...props },
    ...more,
  } as NodeInput
}
const set = (horizontal: H, vertical: V) => ({ constraints: { horizontal, vertical } })
const both = (horizontal: H, vertical: V) => ({ horizontal, vertical })

const design = (nodes: Record<string, NodeInput>): Design => {
  const result = parseDesign({
    meta: { designId: 'd1', name: 'Constraints' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: { sq: { pageId: 'p1', name: 'Square', width: 100, height: 100, x: 0, y: 0, order: 'a0' } },
    nodes,
  })
  if (!result.success) throw new Error(result.errors.join('\n'))
  return result.design
}
const frameTo = (width: number, height: number): Rect => ({ x: 0, y: 0, width, height })

describe('followingBoxes', () => {
  it('computes all horizontal and vertical constraint modes on grow, shrink, clamp, and origin shift', () => {
    const start = { x: 20, y: 20, width: 30, height: 30 }
    const across: [H, Partial<Rect> | undefined, Partial<Rect> | undefined][] = [
      ['left', undefined, undefined],
      ['right', { x: 120 }, { x: 0 }],
      ['leftRight', { width: 130 }, { width: 10 }],
      ['center', { x: 70 }, { x: 10 }],
      ['scale', { x: 40, width: 60 }, { x: 16, width: 24 }],
    ]
    for (const [h, grown, shrunk] of across) {
      const d = design({ a: layer('sq', 'graphic', start, set(h, 'top')) })
      expect(followingBoxes(d, 'sq', FRAME, frameTo(200, 100)).get('a')).toEqual(grown && { ...start, ...grown })
      expect(followingBoxes(d, 'sq', FRAME, frameTo(80, 100)).get('a')).toEqual(shrunk && { ...start, ...shrunk })
    }
    const down: [V, Partial<Rect> | undefined][] = [
      ['top', undefined],
      ['bottom', { y: 120 }],
      ['topBottom', { height: 130 }],
      ['center', { y: 70 }],
      ['scale', { y: 40, height: 60 }],
    ]
    for (const [v, grown] of down) {
      const d = design({ a: layer('sq', 'graphic', start, set('left', v)) })
      expect(followingBoxes(d, 'sq', FRAME, frameTo(100, 200)).get('a')).toEqual(grown && { ...start, ...grown })
    }
    // Clamp leftRight at 0 width and shift left/top children when parent origin moves.
    const d = design({
      clamped: layer('sq', 'graphic', [20, 0, 30, 10], set('leftRight', 'top')),
      box: layer('sq', 'box', [0, 0, 100, 100]),
      child: layer('box', 'graphic', [10, 10, 10, 10]),
    })
    expect(followingBoxes(d, 'sq', FRAME, frameTo(40, 100)).get('clamped')).toEqual({
      x: 20,
      y: 0,
      width: 0,
      height: 10,
    })
    expect(followingBoxes(d, 'box', FRAME, { x: -50, y: -20, width: 150, height: 120 }).get('child')).toEqual({
      x: -40,
      y: -10,
      width: 10,
      height: 10,
    })
  })

  it('propagates recursively through Free boxes, scales group/boolean children, and handles auto-layout children', () => {
    const d = design({
      box: layer('sq', 'box', [10, 10, 80, 80], set('leftRight', 'top')),
      inner: layer('box', 'box', [20, 20, 60, 20], set('leftRight', 'top')),
      badge: layer('inner', 'graphic', [70, 25, 5, 5], set('right', 'top')),
      g: layer('sq', 'group', [20, 20, 40, 20], set('scale', 'top')),
      inG: layer('g', 'graphic', [20, 20, 20, 20], set('right', 'bottom')),
    })
    const boxes = followingBoxes(d, 'sq', FRAME, frameTo(200, 100))
    expect(boxes.get('badge')).toEqual({ x: 170, y: 25, width: 5, height: 5 })
    expect(boxes.get('g')).toEqual({ x: 40, y: 20, width: 80, height: 20 })
    expect(boxes.get('inG')).toEqual({ x: 40, y: 20, width: 40, height: 20 })

    const row = design({
      row: layer('sq', 'box', [0, 0, 100, 100], ROW),
      flow: layer('row', 'box', [0, 0, 30, 30], set('right', 'bottom')),
      abs: layer('row', 'graphic', [80, 4, 10, 10], { absolute: true, ...set('right', 'top') }),
    })
    expect([...followingBoxes(row, 'row', FRAME, { x: 0, y: 0, width: 150, height: 100 }).keys()]).toEqual(['abs'])
    const shifted = followingBoxes(row, 'row', FRAME, { x: -50, y: -10, width: 150, height: 110 })
    expect(shifted.get('flow')).toEqual({ x: -50, y: -10, width: 30, height: 30 })
    expect(shifted.get('abs')).toEqual({ x: 80, y: -6, width: 10, height: 10 })
  })

  it('handles rotated layers (90° and 30°), hug-sized axes, locks (respect & ignore), and hundredths rounding', () => {
    const start30 = { x: 30, y: 40, width: 40, height: 20, rotation: 30 }
    const d = design({
      r90: layer('sq', 'graphic', [40, 45, 20, 10], { rotation: 90, flipX: true, ...set('leftRight', 'top') }),
      r30: layer('sq', 'graphic', start30, set('scale', 'center')),
      autoW: layer('sq', 'text', [20, 20, 30, 10], { boxMode: 'autoWidth', ...set('leftRight', 'top') }),
      hugBox: layer('sq', 'box', [20, 20, 30, 30], {
        layout: { direction: 'column', gap: 0, padding: PADDING },
        sizing: { width: 'fixed', height: 'hug' },
        ...set('leftRight', 'topBottom'),
      }),
      lockedMove: layer('sq', 'graphic', [20, 20, 10, 10], set('right', 'bottom'), { lock: { move: true } }),
      lockedSize: layer('sq', 'graphic', [20, 40, 10, 10], set('leftRight', 'center'), { lock: { resize: true } }),
    })
    const boxes = followingBoxes(d, 'sq', FRAME, frameTo(200, 150))
    expect(boxes.get('r90')).toEqual({ x: 90, y: -5, width: 20, height: 110 })
    const b = boundsOf([start30])
    const want = scaleWithin(start30, b, { ...b, x: b.x * 2, y: b.y + 25, width: b.width * 2 })
    expect(boxes.get('r30')).toEqual({
      x: round(want.x),
      y: round(want.y),
      width: round(want.width),
      height: round(want.height),
    })
    expect(centreOf({ ...(boxes.get('r30') as Rect), rotation: 30 }).x).toBeCloseTo(
      centreOf({ ...b, x: b.x * 2, width: b.width * 2 }).x,
      1,
    )
    expect(boxes.has('autoW')).toBe(false)
    expect(boxes.get('hugBox')).toEqual({ x: 20, y: 20, width: 130, height: 30 })
    expect(boxes.has('lockedMove')).toBe(false)
    expect(boxes.get('lockedSize')).toEqual({ x: 20, y: 65, width: 10, height: 10 })

    const ignored = followingBoxes(d, 'sq', FRAME, frameTo(200, 200), { locks: 'ignore' })
    expect(ignored.get('lockedMove')).toEqual({ x: 120, y: 120, width: 10, height: 10 })
    expect(ignored.get('lockedSize')).toEqual({ x: 20, y: 90, width: 110, height: 10 })
  })
})

describe('constraintsOf, constraintsApply, stayedBoxes, and stayedGuides', () => {
  it('reads defaults, checks where constraints apply, and shifts unlocked layers and guides on frame move', () => {
    const d = design({
      a: layer('sq', 'graphic', [10, 10, 10, 10], set('right', 'center')),
      b: layer('sq', 'graphic', [20, 20, 10, 10]),
      row: layer('sq', 'box', FRAME, ROW),
      placed: layer('row', 'graphic', FRAME),
      abs: layer('row', 'graphic', FRAME, { absolute: true }),
      locked: layer('sq', 'box', [50, 50, 20, 20], {}, { lock: { move: true } }),
    })
    expect(constraintsOf(d.nodes.a as Layer)).toEqual(both('right', 'center'))
    expect(constraintsOf(d.nodes.b as Layer)).toEqual(both('left', 'top'))
    expect([
      constraintsApply(d, 'a'),
      constraintsApply(d, 'placed'),
      constraintsApply(d, 'abs'),
      constraintsApply(d, 'gone'),
    ]).toEqual([true, false, true, false])
    const stayed = stayedBoxes(d, 'sq', { x: 100, y: 200 }, { x: 50, y: 180 })
    expect(stayed.get('a')).toEqual({ x: 60, y: 30, width: 10, height: 10 })
    expect(stayed.has('locked')).toBe(false)
    expect(stayedBoxes(d, 'sq', { x: 100, y: 200 }, { x: 100, y: 200 }).size).toBe(0)

    const guides = [
      { axis: 'x' as const, at: 100 },
      { axis: 'y' as const, at: 40 },
    ]
    expect(stayedGuides(guides, { x: 10.5, y: 0 }, { x: 50.5, y: -20 })).toEqual([
      { axis: 'x', at: 60 },
      { axis: 'y', at: 60 },
    ])
    expect(stayedGuides(guides, { x: 10, y: 0 }, { x: 10.2, y: 0.3 })).toBe(guides)
    expect(stayedGuides(undefined, { x: 10, y: 0 }, { x: 50, y: 0 })).toBeUndefined()
  })
})

describe('guessedConstraints', () => {
  const mk = (type: string, [x, y, width, height]: number[], props: Record<string, unknown> = {}) =>
    ({
      type,
      parentId: 'sq',
      link: 'l',
      index: 'a0',
      name: type,
      props: { x, y, width, height, rotation: 0, visible: true, ...props },
    }) as unknown as Layer
  const WHOLE = [5, 5, 90, 90]
  const CROP = { type: 'image', assetId: 'photo', fit: 'crop', opacity: 1 }

  it('stretches full-span stretchable shapes, centers non-stretchable/cropped/rotated ones, and respects hug axes', () => {
    expect(guessedConstraints(mk('graphic', WHOLE, { shape: { kind: 'rect' } }), FRAME)).toEqual(
      both('leftRight', 'topBottom'),
    )
    expect(guessedConstraints(mk('graphic', WHOLE, { shape: { kind: 'ellipse' } }), FRAME)).toEqual(
      both('center', 'center'),
    )
    expect(guessedConstraints(mk('graphic', WHOLE, { shape: { kind: 'rect' }, fills: [CROP] }), FRAME)).toEqual(
      both('center', 'center'),
    )
    expect(guessedConstraints(mk('box', [20, 20, 60, 60], { rotation: 30 }), FRAME)).toEqual(both('center', 'center'))
    expect(guessedConstraints(mk('text', WHOLE, { text: 'Hi', style: STYLE, boxMode: 'autoHeight' }), FRAME)).toEqual(
      both('leftRight', 'center'),
    )
    expect(
      guessedConstraints(
        mk('text', [5, 40, 90, 20], { text: 'Hi', style: STYLE, boxMode: 'autoHeight', rotation: 90 }),
        FRAME,
      ),
    ).toEqual(both('center', 'topBottom'))
    expect(
      guessedConstraints(
        mk('box', WHOLE, {
          layout: { direction: 'row', gap: 0, padding: PADDING },
          sizing: { width: 'fixed', height: 'hug' },
        }),
        FRAME,
      ),
    ).toEqual(both('leftRight', 'center'))
  })

  it('assigns thirds relative to parent origin using rotated bounds and never guesses scale', () => {
    expect(guessedConstraints(mk('graphic', [0, 0, 20, 20], { shape: { kind: 'ellipse' } }), FRAME)).toEqual(
      both('left', 'top'),
    )
    expect(guessedConstraints(mk('graphic', [80, 80, 20, 20], { shape: { kind: 'ellipse' } }), FRAME)).toEqual(
      both('right', 'bottom'),
    )
    expect(
      guessedConstraints(mk('graphic', [280, 300, 20, 20], { shape: { kind: 'ellipse' } }), {
        x: 200,
        y: 300,
        width: 100,
        height: 100,
      }),
    ).toEqual(both('right', 'top'))
    expect(
      guessedConstraints(mk('graphic', [0, 75, 100, 20], { shape: { kind: 'rect' }, rotation: 90 }), FRAME),
    ).toEqual(both('center', 'bottom'))
    const guesses = [WHOLE, [0, 0, 10, 10], [90, 90, 10, 10]].flatMap((at) =>
      Object.values(guessedConstraints(mk('graphic', at, { shape: { kind: 'rect' } }), FRAME)),
    )
    expect(guesses).not.toContain('scale')
  })
})
