// Boolean shape operations, path reshaping & drawnIn scaling, and geometry-preserving layer/layout flips.
import { describe, expect, it } from 'vitest'

import { type DesignInput, parseDesign, pathScale } from '@dazbee/schema'

import { type Box, centreOf, flippedPoint, type Point, turn } from '../geometry.ts'
import { childrenOf, descendants, readDesign } from '../index.ts'
import { openTestSession } from '../test-design.ts'
import { openShapes, openTestStore } from '../test-store.ts'

const zig = { x: 100, y: 100, width: 100, height: 50, shape: { kind: 'path' as const, d: 'M0 0 L100 50' } }
const rectProps = (x: number, y: number, width: number, height: number, more: Record<string, unknown> = {}) => ({
  x,
  y,
  width,
  height,
  shape: { kind: 'rect' as const },
  fills: [{ type: 'solid' as const, color: '#FF0000FF' }],
  ...more,
})

function openPaths() {
  const input: DesignInput = {
    meta: { designId: 'd1', name: 'Paths' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
      wide: { pageId: 'p1', name: 'Wide', width: 1200, height: 628, x: 1280, y: 0, order: 'a1' },
      tall: { pageId: 'p1', name: 'Tall', width: 1080, height: 1920, x: 2680, y: 0, order: 'a2' },
    },
    nodes: {
      zig: { type: 'graphic', parentId: 'sq', link: 'zig', index: 'a0', name: 'Zig', props: zig },
      box: { type: 'graphic', parentId: 'sq', link: 'box', index: 'a1', name: 'Box', props: rectProps(0, 0, 10, 10) },
      'wide-zig': {
        type: 'graphic',
        parentId: 'wide',
        link: 'zig',
        index: 'a0',
        name: 'Zig',
        props: { ...zig, x: 400 },
      },
      'tall-zig': {
        type: 'graphic',
        parentId: 'tall',
        link: 'zig',
        index: 'a0',
        name: 'Zig',
        props: { ...zig, rotation: 90 },
      },
    },
  }
  const parsed = parseDesign(input)
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  const store = openTestStore(parsed.design)
  return { store, tab: openTestSession(store) }
}

type PathProps = {
  x: number
  y: number
  width: number
  height: number
  rotation: number
  flipX?: boolean
  flipY?: boolean
  shape: { d: string; drawnIn?: { width: number; height: number } }
}

const pathPlaced = (store: ReturnType<typeof openPaths>['store'], id: string) =>
  readDesign(store).nodes[id]?.props as PathProps

const pathDrawn = (p: PathProps, at: Point) => {
  const { sx, sy } = pathScale(p.shape, p.width, p.height)
  return turn(flippedPoint({ x: p.x + at.x * sx, y: p.y + at.y * sy }, p), centreOf(p as Box), p.rotation ?? 0)
}

const flipLayer = (
  parentId: string,
  index: string,
  type: string,
  props: Record<string, unknown>,
  more: Record<string, unknown> = {},
) => ({ type, parentId, index, name: type, props, ...more }) as unknown as DesignInput['nodes'][string]

const tilesOf = (parentId: string) => ({
  [`${parentId}-a`]: flipLayer(parentId, 'a0', 'graphic', rectProps(0, 0, 40, 40)),
  [`${parentId}-b`]: flipLayer(parentId, 'a1', 'graphic', rectProps(0, 0, 40, 40)),
  [`${parentId}-c`]: flipLayer(parentId, 'a2', 'graphic', rectProps(0, 0, 40, 40)),
})

const FLIP_DESIGN: DesignInput = {
  meta: { designId: 'd', name: 'Flips' },
  pages: { p1: { name: 'Page', order: 'a0' } },
  frames: { sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
  nodes: {
    turned: flipLayer('sq', 'a0', 'graphic', rectProps(100, 100, 200, 100, { rotation: 30 })),
    group: flipLayer('sq', 'a1', 'group', { x: 400, y: 100, width: 300, height: 200, rotation: 90 }),
    inner: flipLayer('group', 'a0', 'graphic', rectProps(400, 100, 100, 50, { rotation: 10, flipY: true })),
    words: flipLayer(
      'group',
      'a1',
      'text',
      {
        x: 550,
        y: 200,
        width: 150,
        height: 100,
        text: 'Hi',
        style: { fontFamily: 'Noto Sans', fontSize: 40, color: '#000000FF' },
      },
      { lock: { move: true, resize: true, content: true, style: true, delete: true } },
    ),
    row: flipLayer('sq', 'a2', 'box', {
      x: 100,
      y: 500,
      width: 400,
      height: 100,
      layout: {
        direction: 'row',
        gap: 10,
        padding: { top: 1, right: 30, bottom: 2, left: 10 },
        justify: 'start',
        align: 'end',
      },
    }),
    ...tilesOf('row'),
    kept: flipLayer('row', 'a3', 'graphic', rectProps(120, 520, 20, 20, { absolute: true })),
    grid: flipLayer('sq', 'a3', 'box', {
      x: 600,
      y: 500,
      width: 300,
      height: 300,
      layout: { direction: 'grid', columns: 2 },
    }),
    ...tilesOf('grid'),
    'grid-d': flipLayer('grid', 'a3', 'graphic', rectProps(0, 0, 40, 40)),
    'grid-e': flipLayer('grid', 'a4', 'graphic', rectProps(0, 0, 40, 40)),
    locked: flipLayer('sq', 'a4', 'graphic', rectProps(100, 800, 100, 100), {
      lock: { move: false, resize: true, content: false, style: false, delete: false },
    }),
  },
}
for (const [id, node] of Object.entries(FLIP_DESIGN.nodes)) Object.assign(node, { link: id })

const openFlip = () => {
  const store = openTestStore(FLIP_DESIGN)
  return { store, tab: openTestSession(store) }
}

type Placed = { x: number; y: number; width: number; height: number; rotation?: number }

function drawnAt(store: ReturnType<typeof openFlip>['store'], id: string, u: number, v: number): Point {
  const { nodes } = readDesign(store)
  const props = nodes[id]?.props as Placed & { flipX?: boolean; flipY?: boolean }
  let p = flippedPoint({ x: props.x + u * props.width, y: props.y + v * props.height }, props)
  p = turn(p, centreOf({ ...props, rotation: 0 }), props.rotation ?? 0)
  for (let up = nodes[id]?.parentId; up && nodes[up]; up = nodes[up]?.parentId) {
    const outer = nodes[up]?.props as Placed
    p = turn(p, centreOf({ ...outer, rotation: 0 }), outer.rotation ?? 0)
  }
  return p
}

const shapeOf = (store: ReturnType<typeof openFlip>['store'], id: string) =>
  [
    [0, 0],
    [1, 0],
    [0.25, 1],
  ].map(([u, v]) => drawnAt(store, id, u as number, v as number))

const near = (points: Point[]) => points.map(({ x, y }) => [Math.round(x * 10) / 10 + 0, Math.round(y * 10) / 10 + 0])
const orderOf = (store: ReturnType<typeof openFlip>['store'], box: string) =>
  childrenOf(readDesign(store), box).map(([id]) => id)

describe('node.boolean', () => {
  it('combines sibling shapes with bottom fill and hugging bounds, supports live edit/hug/ungroup, and undoes cleanly', () => {
    const { store, tab } = openShapes()
    const wide = descendants(readDesign(store), 'wide').map((id) => readDesign(store).nodes[id])
    const id = tab.run('node.boolean', { ids: ['b', 'a'], op: 'subtract' })
    const d = readDesign(store)
    expect(d.nodes[id]).toMatchObject({ type: 'boolean', name: 'Subtract', parentId: 'sq', index: 'a1' })
    expect(d.nodes[id]?.props).toMatchObject({
      op: 'subtract',
      x: 100,
      y: 100,
      width: 150,
      height: 100,
      fills: [{ type: 'solid', color: '#FF0000FF' }],
    })
    expect(childrenOf(d, id).map(([child]) => child)).toEqual(['a', 'b'])
    expect(descendants(d, 'wide').map((child) => d.nodes[child])).toEqual(wide)

    tab.run('node.update', { ids: ['b'], patch: { x: 300 } })
    tab.run('node.hug', { ids: ['b'] })
    expect(readDesign(store).nodes[id]?.props).toMatchObject({ x: 100, width: 300 })
    tab.run('node.update', { ids: [id], patch: { op: 'exclude' } })
    expect(tab.run('node.ungroup', { ids: [id] })).toEqual(['a', 'b'])
    expect(readDesign(store).nodes[id]).toBeUndefined()
    expect(readDesign(store).nodes.a?.parentId).toBe('sq')

    // Undo back to before boolean creation
    for (let i = 0; i < 5; i++) tab.undo()
    expect(readDesign(store).nodes[id]).toBeUndefined()
    expect(readDesign(store).nodes.a?.parentId).toBe('sq')
  })

  it('enforces shape/boolean-only membership, shared-parent constraints, and nested booleans', () => {
    const { tab } = openShapes()
    expect(() => tab.run('node.boolean', { ids: ['a'], op: 'union' })).toThrow(/ids/)
    expect(() => tab.run('node.boolean', { ids: ['a', 't'], op: 'union' })).toThrow(/only shapes and booleans/)
    const grp = tab.run('node.group', { ids: ['c'] })
    expect(() => tab.run('node.boolean', { ids: ['a', grp], op: 'union' })).toThrow(/only shapes and booleans/)
    expect(() => tab.run('node.boolean', { ids: ['a', 'c'], op: 'union' })).toThrow(/must share a parent/)
    expect(() => tab.run('node.boolean', { ids: ['a', 'wide-b'], op: 'union' })).toThrow(/must share a parent/)

    const inner = tab.run('node.boolean', { ids: ['a', 'b'], op: 'union' })
    expect(() => tab.run('node.move', { id: 't', parentId: inner })).toThrow(/holds only shapes and booleans/)
    expect(() => tab.run('node.group', { ids: ['a', 'b'] })).toThrow(/can't hold a group/)
    expect(() => tab.run('node.box', { ids: ['a', 'b'] })).toThrow(/can't hold a box/)

    tab.run('node.move', { id: 'c', parentId: 'sq' })
    const outer = tab.run('node.boolean', { ids: [inner, 'c'], op: 'exclude' })
    expect(tab.design().nodes[inner]?.parentId).toBe(outer)
  })
})

describe('node.reshape & path drawnIn', () => {
  it('reshapes path keeping unchanged points anchored across rotation/flips, isolates linked copies, and enforces locks', () => {
    const { store, tab } = openPaths()
    const copies = [pathPlaced(store, 'wide-zig'), pathPlaced(store, 'tall-zig')]
    tab.run('node.reshape', { id: 'zig', d: 'M0 0 L20 10 L120 60', dx: -20, dy: -10, width: 120, height: 60 })
    expect(pathPlaced(store, 'zig')).toMatchObject({
      x: 80,
      y: 90,
      width: 120,
      height: 60,
      shape: { kind: 'path', d: 'M0 0 L20 10 L120 60', drawnIn: { width: 120, height: 60 } },
    })
    expect([pathPlaced(store, 'wide-zig'), pathPlaced(store, 'tall-zig')]).toEqual(copies)
    tab.undo()
    expect(pathPlaced(store, 'zig')).toMatchObject({
      x: 100,
      y: 100,
      width: 100,
      height: 50,
      shape: { d: 'M0 0 L100 50' },
    })

    // Turned + flipped path anchors unchanged points in frame space
    for (const flips of [{}, { flipX: true }, { flipX: true, flipY: true }]) {
      const p = openPaths()
      if (Object.keys(flips).length > 0) p.tab.run('node.update', { ids: ['tall-zig'], patch: flips })
      const before = [
        pathDrawn(pathPlaced(p.store, 'tall-zig'), { x: 0, y: 0 }),
        pathDrawn(pathPlaced(p.store, 'tall-zig'), { x: 100, y: 50 }),
      ]
      p.tab.run('node.reshape', { id: 'tall-zig', d: 'M0 0 L20 10 L120 60', dx: -20, dy: -10, width: 120, height: 60 })
      const after = [
        pathDrawn(pathPlaced(p.store, 'tall-zig'), { x: 20, y: 10 }),
        pathDrawn(pathPlaced(p.store, 'tall-zig'), { x: 120, y: 60 }),
      ]
      after.forEach((pt, i) => {
        expect(pt.x).toBeCloseTo(before[i]?.x ?? NaN, 1)
        expect(pt.y).toBeCloseTo(before[i]?.y ?? NaN, 1)
      })
    }

    expect(() => tab.run('node.reshape', { id: 'box', d: 'M0 0 L1 1', dx: 0, dy: 0, width: 1, height: 1 })).toThrow(
      /"box" is not a path/,
    )
    tab.run('node.lock', { ids: ['zig'], lock: { style: true } })
    expect(() => tab.run('node.reshape', { id: 'zig', d: 'M0 0 L1 1', dx: 0, dy: 0, width: 1, height: 1 })).toThrow(
      /locked \(style\)/,
    )
  })

  it('stamps drawnIn on a path’s first resize in one undo step without affecting linked copies', () => {
    const { store, tab } = openPaths()
    tab.run('node.update', { ids: ['wide-zig'], patch: { width: 200, height: 100 } })
    expect(pathPlaced(store, 'wide-zig').shape).toMatchObject({ drawnIn: { width: 100, height: 50 } })
    expect(pathDrawn(pathPlaced(store, 'wide-zig'), { x: 100, y: 50 })).toEqual({ x: 600, y: 200 })
    expect(pathPlaced(store, 'zig').shape).not.toHaveProperty('drawnIn')
    tab.undo()
    expect(pathPlaced(store, 'wide-zig').shape).not.toHaveProperty('drawnIn')
  })
})

describe('node.flip', () => {
  it('mirrors turned layers, turned groups (with locked children), and nested children geometrically and is involutive', () => {
    for (const axis of ['horizontal', 'vertical'] as const) {
      const { store, tab } = openFlip()
      const before = shapeOf(store, 'turned')
      const c = drawnAt(store, 'turned', 0.5, 0.5)
      tab.run('node.flip', { ids: ['turned'], axis })
      const mirrored = before.map((p) =>
        axis === 'horizontal' ? { ...p, x: 2 * c.x - p.x } : { ...p, y: 2 * c.y - p.y },
      )
      expect(near(shapeOf(store, 'turned')), axis).toEqual(near(mirrored))
      expect(tab.undoName()).toBe('flip')
    }

    const g = openFlip()
    const gc = drawnAt(g.store, 'group', 0.5, 0.5)
    const gBefore = { inner: shapeOf(g.store, 'inner'), words: shapeOf(g.store, 'words') }
    g.tab.run('node.flip', { ids: ['group', 'inner'], axis: 'horizontal' })
    for (const id of ['inner', 'words'] as const)
      expect(near(shapeOf(g.store, id))).toEqual(near(gBefore[id].map((p) => ({ ...p, x: 2 * gc.x - p.x }))))
    expect(readDesign(g.store).nodes.group?.props).toMatchObject({ rotation: -90 })
    expect(readDesign(g.store).nodes.group?.props).not.toHaveProperty('flipX')

    // Flipping twice along either axis returns the exact same document
    for (const axis of ['horizontal', 'vertical'] as const) {
      const { store, tab } = openFlip()
      const before = JSON.stringify(readDesign(store))
      const ids = ['turned', 'group', 'row', 'grid']
      tab.run('node.flip', { ids, axis })
      tab.run('node.flip', { ids, axis })
      expect(JSON.stringify(readDesign(store)), axis).toBe(before)
    }
  })

  it('reverses row, grid, and wrapping flow order safely, respects masks, and refuses missing/resize-locked layers', () => {
    const { store, tab } = openFlip()
    tab.run('node.flip', { ids: ['row'], axis: 'horizontal' })
    expect(orderOf(store, 'row')).toEqual(['row-c', 'row-b', 'row-a', 'kept'])
    expect(readDesign(store).nodes.row?.props).toMatchObject({
      layout: { justify: 'end', align: 'end', padding: { top: 1, right: 10, bottom: 2, left: 30 } },
    })
    expect(readDesign(store).nodes.kept?.props).toMatchObject({ x: 460, y: 520 })

    // Grid horizontal flips within rows; full grid vertical flips rows
    tab.run('node.flip', { ids: ['grid'], axis: 'horizontal' })
    expect(orderOf(store, 'grid')).toEqual(['grid-b', 'grid-a', 'grid-d', 'grid-c', 'grid-e'])
    const fullGrid = openFlip()
    fullGrid.tab.run('node.delete', { ids: ['grid-e'] })
    fullGrid.tab.run('node.flip', { ids: ['grid'], axis: 'vertical' })
    expect(orderOf(fullGrid.store, 'grid')).toEqual(['grid-c', 'grid-d', 'grid-a', 'grid-b'])

    // Flow holding a mask keeps order so masking stays intact
    const masked = openFlip()
    masked.tab.run('node.mask', { ids: ['row-a'], mask: 'alpha' })
    masked.tab.run('node.flip', { ids: ['row'], axis: 'horizontal' })
    expect(orderOf(masked.store, 'row')).toEqual(['row-a', 'row-b', 'row-c', 'kept'])

    // Wrapping flow reverses each line when drawn boxes are given, keeping order on uneven line breaks
    const tiles = ['wrap-a', 'wrap-b', 'wrap-c', 'wrap-d', 'wrap-e']
    const wrapStore = openTestStore({
      ...FLIP_DESIGN,
      nodes: {
        wrap: {
          ...flipLayer('sq', 'a5', 'box', {
            x: 0,
            y: 0,
            width: 150,
            height: 150,
            layout: { direction: 'row', wrap: true, gap: 10, padding: { top: 0, right: 0, bottom: 0, left: 0 } },
          }),
          link: 'wrap',
        },
        ...Object.fromEntries(
          ['a', 'b', 'c', 'd', 'e'].map((k, i) => [
            `wrap-${k}`,
            { ...flipLayer('wrap', `a${i}`, 'graphic', rectProps(0, 0, 40, 40)), link: `wrap-${k}` },
          ]),
        ),
      },
    })
    const wrapTab = openTestSession(wrapStore)
    const evenDrawn = Object.fromEntries(
      tiles.map((id, i) => [id, { x: (i % 3) * 50, y: Math.floor(i / 3) * 50, width: 40, height: 40 }]),
    )
    wrapTab.run('node.flip', { ids: ['wrap'], axis: 'horizontal', drawn: evenDrawn })
    expect(orderOf(wrapStore, 'wrap')).toEqual(['wrap-c', 'wrap-b', 'wrap-a', 'wrap-e', 'wrap-d'])

    const ref = openFlip()
    const snap = JSON.stringify(readDesign(ref.store))
    expect(() => ref.tab.run('node.flip', { ids: ['gone'], axis: 'horizontal' })).toThrow(/no layer "gone"/)
    expect(() => ref.tab.run('node.flip', { ids: ['turned', 'locked'], axis: 'horizontal' })).toThrow(
      /locked \(resize\)/,
    )
    expect(JSON.stringify(readDesign(ref.store))).toBe(snap)
  })
})
