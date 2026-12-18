import { describe, expect, it } from 'vitest'

import { type Design, type DesignInput, parseDesign } from '@dazbee/schema'

import {
  boxModeSizing,
  boxWithout,
  boxWraps,
  fillApplies,
  fillFixesBox,
  fillStretches,
  flowLayoutOf,
  flowWraps,
  hugApplies,
  sizingOf,
} from './flow.ts'
import {
  boundsOf,
  type Box,
  carry,
  centreOf,
  flippedPoint,
  flippedRect,
  flipsOf,
  normalAngle,
  round,
  scaleWithin,
} from './geometry.ts'
import { wrapLines } from './wrap-lines.ts'

const near = (b: Box) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, Math.round(v * 1000) / 1000]))
const PADDING = { top: 0, right: 0, bottom: 0, left: 0 }

const tile = (index: string, parentId: string, rotation = 0, more: Record<string, unknown> = {}) => ({
  type: 'graphic' as const,
  parentId,
  link: `${parentId}-${index}`,
  index,
  name: 'Tile',
  props: { x: 0, y: 0, width: 100, height: 60, rotation, shape: { kind: 'rect' as const }, ...more },
})

const box = (
  index: string,
  layout?: { direction: 'row' | 'column' | 'grid'; gap: number; padding: typeof PADDING; wrap?: boolean },
  sizing?: { width: 'hug' | 'fixed'; height: 'hug' | 'fixed' },
) => ({
  type: 'box' as const,
  parentId: 'sq',
  link: index,
  index,
  name: 'Box',
  props: { x: 0, y: 0, width: 400, height: 100, ...(layout ? { layout } : {}), ...(sizing ? { sizing } : {}) },
})

const FLOW_DESIGN: Design = (() => {
  const input: DesignInput = {
    meta: { designId: 'd1', name: 'Fill' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: { sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
    nodes: {
      fitRow: box('a0', { direction: 'row', gap: 0, padding: PADDING }, { width: 'hug', height: 'hug' }),
      fixedRow: box('a1', { direction: 'row', gap: 0, padding: PADDING }),
      fitColumn: box('a2', { direction: 'column', gap: 0, padding: PADDING }, { width: 'hug', height: 'hug' }),
      fitGrid: box('a3', { direction: 'grid', gap: 0, padding: PADDING }, { width: 'hug', height: 'hug' }),
      free: box('a4'),
      wrapRow: box('a5', { direction: 'row', wrap: true, gap: 0, padding: PADDING }, { width: 'fixed', height: 'hug' }),
      inFitRow: tile('a0', 'fitRow'),
      inFixedRow: tile('a0', 'fixedRow'),
      turned: tile('a1', 'fixedRow', 90),
      halfTurned: tile('a2', 'fixedRow', 180),
      inFitColumn: tile('a0', 'fitColumn'),
      inFitGrid: tile('a0', 'fitGrid'),
      inFree: tile('a0', 'free'),
      kept: tile('a1', 'fitRow', 0, { absolute: true }),
      group: { ...box('a6'), type: 'group' },
      g1: tile('a0', 'group'),
      g2: tile('a1', 'group', 0, { x: 200, y: 40 }),
      words: {
        type: 'text',
        parentId: 'sq',
        link: 'words',
        index: 'a7',
        name: 'Words',
        props: {
          x: 0,
          y: 0,
          width: 100,
          height: 24,
          text: 'Hi',
          boxMode: 'autoWidth',
          style: { fontFamily: 'Noto Sans', fontSize: 20, color: '#000000FF' },
        },
      },
    },
  }
  const parsed = parseDesign(input)
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  return parsed.design
})()

describe('geometry', () => {
  it('computes rotated bounds, flips, normalAngle, and rounding including MAX_VALUE', () => {
    const b = boundsOf([
      { x: 0, y: 0, width: 100, height: 100, rotation: 45 },
      { x: 200, y: 0, width: 10, height: 10, rotation: 0 },
    ])
    expect(near(b)).toEqual({ x: -20.711, y: -20.711, width: 230.711, height: 141.421, rotation: 0 })
    expect(flipsOf({ x: 1, flipX: true })).toEqual({ flipX: true, flipY: undefined })
    const parent = { x: 100, y: 50, width: 40, height: 20, flipX: true, flipY: true }
    const p = { x: 110, y: 55 }
    expect(flippedPoint(flippedPoint(p, parent), parent)).toEqual(p)
    expect(
      flippedRect(
        { x: 10, y: 5, width: 20, height: 10 },
        { x: 0, y: 0, width: 100, height: 50, flipX: true, flipY: true },
      ),
    ).toEqual({
      x: 70,
      y: 35,
      width: 20,
      height: 10,
    })
    expect([normalAngle(190), normalAngle(-180)]).toEqual([-170, 180])
    expect([round(12.346), round(Number.MIN_VALUE), round(Number.MAX_VALUE)]).toEqual([12.35, 0, Number.MAX_VALUE])
  })

  it('scales layers via carry and scaleWithin (including quarter-turn)', () => {
    const from: Box = { x: 100, y: 100, width: 200, height: 100, rotation: 0 }
    expect(
      carry({ x: 150, y: 125, width: 50, height: 50, rotation: 30 }, from, { x: 100, y: 100, width: 400, height: 50 }),
    ).toEqual({
      x: 200,
      y: 112.5,
      width: 100,
      height: 25,
      rotation: 30,
    })
    const quarter = scaleWithin(
      { x: 10, y: 10, width: 20, height: 10, rotation: 90 },
      { x: 0, y: 0, width: 100, height: 100, rotation: 0 },
      { x: 0, y: 0, width: 200, height: 100, rotation: 0 },
    )
    expect(near(quarter)).toMatchObject({ width: 20, height: 20, rotation: 90 })
    expect(centreOf(quarter)).toEqual({ x: 40, y: 15 })
  })
})

describe('wrapLines', () => {
  const at = (x: number, y: number, width = 40, height = 40) => ({ x, y, width, height })

  it('groups wrapping rows and columns into lines, handling empty, wide, and centred items', () => {
    expect(wrapLines([], true)).toEqual([])
    expect(wrapLines([at(0, 0), at(50, 0), at(0, 50), at(50, 50)], true)).toEqual([
      [0, 1],
      [2, 3],
    ])
    expect(wrapLines([at(0, 0, 200), at(0, 50), at(50, 50)], true)).toEqual([[0], [1, 2]])
    expect(wrapLines([at(10, 0), at(60, 0), at(35, 50)], true)).toEqual([[0, 1], [2]])
    expect(wrapLines([at(0, 0), at(0, 50), at(50, 0), at(50, 50)], false)).toEqual([
      [0, 1],
      [2, 3],
    ])
  })
})

describe('flow helpers', () => {
  it('detects flowLayoutOf, flowWraps, boxWraps, sizingOf, hugApplies, and boxModeSizing', () => {
    expect(flowLayoutOf(FLOW_DESIGN, ['inFree', 'fitRow', 'inFitColumn', 'inFitRow'])).toBe('column')
    expect(flowLayoutOf(FLOW_DESIGN, ['inFree', 'gone'])).toBeUndefined()
    expect([
      flowWraps({ direction: 'row', wrap: true }, false),
      flowWraps({ direction: 'row', wrap: true }, true),
      flowWraps({ direction: 'grid', wrap: true }, false),
    ]).toEqual([true, false, false])
    expect([boxWraps(FLOW_DESIGN, 'wrapRow'), boxWraps(FLOW_DESIGN, 'fixedRow')]).toEqual([true, false])
    const { fitRow, inFree } = FLOW_DESIGN.nodes
    if (!fitRow || !inFree) throw new Error('missing flow fixture layers')
    expect(sizingOf(fitRow)).toEqual({ width: 'hug', height: 'hug' })
    expect(sizingOf(inFree)).toEqual({ width: 'fixed', height: 'fixed' })
    expect([
      hugApplies(FLOW_DESIGN, 'fitRow'),
      hugApplies(FLOW_DESIGN, 'words'),
      hugApplies(FLOW_DESIGN, 'free'),
    ]).toEqual([true, true, false])
    expect([boxModeSizing('autoWidth'), boxModeSizing('autoHeight'), boxModeSizing('fixed')]).toEqual([
      { width: 'hug', height: 'hug' },
      { width: 'fixed', height: 'hug' },
      { width: 'fixed', height: 'fixed' },
    ])
  })

  it('evaluates fillStretches, fillApplies, and fillFixesBox including rotation and hug axes', () => {
    const fits = { width: true, height: true }
    const fixed = { width: false, height: false }
    expect([
      fillStretches('row', fits, 0, 'width'),
      fillStretches('row', fits, 0, 'height'),
      fillStretches('row', fixed, 90, 'width'),
      fillStretches('row', fixed, 180, 'width'),
      fillStretches('grid', fits, 0, 'width'),
    ]).toEqual([false, true, false, true, true])
    expect([
      fillApplies(FLOW_DESIGN, 'inFitRow', 'width'),
      fillApplies(FLOW_DESIGN, 'turned', 'width'),
      fillApplies(FLOW_DESIGN, 'halfTurned', 'width'),
      fillApplies(FLOW_DESIGN, 'inFree', 'width'),
    ]).toEqual([true, false, true, false])
    expect([
      fillFixesBox(FLOW_DESIGN, 'inFitRow', 'width'),
      fillFixesBox(FLOW_DESIGN, 'inFitRow', 'height'),
      fillFixesBox(FLOW_DESIGN, 'inFitColumn', 'height'),
      fillFixesBox(FLOW_DESIGN, 'inFixedRow', 'width'),
      fillFixesBox(FLOW_DESIGN, 'inFitGrid', 'width'),
    ]).toEqual([true, false, true, false, false])
  })

  it('computes boxWithout for groups and laid-out boxes, ignoring absolute or external layers', () => {
    const boxOf = (id: string) => {
      const p = FLOW_DESIGN.nodes[id]?.props as { x: number; y: number; width: number; height: number } | undefined
      return p && { x: p.x, y: p.y, width: p.width, height: p.height, rotation: 0 }
    }
    expect(boxWithout(FLOW_DESIGN, 'group', boxOf, ['g2'])).toEqual({
      box: { x: 0, y: 0, width: 100, height: 60, rotation: 0 },
      follows: { width: false, height: false },
    })
    expect(boxWithout(FLOW_DESIGN, 'group', boxOf, ['g1', 'g2'])).toBeNull()
    expect(boxWithout(FLOW_DESIGN, 'fitRow', boxOf, ['inFitRow'])?.follows).toEqual({ width: true, height: true })
    expect(boxWithout(FLOW_DESIGN, 'fitRow', boxOf, ['kept'])?.follows).toEqual({ width: false, height: false })
    expect(boxWithout(FLOW_DESIGN, 'sq', boxOf, ['fitRow'])).toBeNull()
  })
})
