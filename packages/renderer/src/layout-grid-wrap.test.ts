import { describe, expect, it } from 'vitest'

import { openSession, readDesign } from '@dazbee/doc'
import { openTestStore } from '@dazbee/doc/test-store'
import { type DesignInput, parseDesign } from '@dazbee/schema'

import { gridCells, type MeasureText } from './layout.ts'
import { render, type SceneLayer } from './scene.ts'

const measure: MeasureText = (props, width) => {
  const natural = Math.max(...props.text.split('\n').map((l) => l.length * 10))
  if (width === null) return { width: natural, height: 20 * props.text.split('\n').length }
  let lines = 0
  for (const paragraph of props.text.split('\n')) {
    let line = 0
    lines++
    for (const word of paragraph.split(' ')) {
      const add = (line > 0 ? 1 : 0) * 10 + word.length * 10
      if (line > 0 && line + add > width) {
        lines++
        line = word.length * 10
      } else {
        line += add
      }
    }
  }
  return { width, height: 20 * lines }
}

type Node = DesignInput['nodes'][string]
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
const PAD = (n: number) => ({ top: n, right: n, bottom: n, left: n })
const layout = (props: Record<string, unknown>) => ({ direction: 'row', ...props })
const rect = (parentId: string, index: string, props: Record<string, unknown>): Node =>
  ({
    type: 'graphic',
    parentId,
    index,
    name: index,
    props: { ...box(0, 0, 10, 10), shape: { kind: 'rect' }, ...props },
  }) as Node
const text = (parentId: string, index: string, value: string, props: Record<string, unknown> = {}): Node =>
  ({
    type: 'text',
    parentId,
    index,
    name: index,
    props: {
      ...box(0, 0, 10, 10),
      text: value,
      style: { fontFamily: 'Noto Sans', fontSize: 16, color: '#000000FF' },
      boxMode: 'autoWidth',
      ...props,
    },
  }) as Node
const boxLayer = (parentId: string, index: string, props: Record<string, unknown>): Node =>
  ({ type: 'box', parentId, index, name: index, props: { ...box(0, 0, 100, 100), ...props } }) as Node

function laidOut(nodes: Record<string, Node>) {
  const result = parseDesign({
    meta: { designId: 'd', name: 'Layout' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: { sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
    nodes: Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, { ...node, link: id }])),
  })
  if (!result.success) throw new Error(result.errors.join('\n'))
  const all = new Map<string, SceneLayer>()
  const walk = (layers: SceneLayer[]) =>
    layers.forEach((l) => {
      all.set(l.id, l)
      walk(l.children)
    })
  walk(render(result.design, 'sq', undefined, measure).layers)
  return all
}

function scene(nodes: Record<string, Node>) {
  const all = laidOut(nodes)
  return (id: string) => {
    const l = all.get(id)
    if (!l) throw new Error(`no ${id}`)
    return box(l.props.x, l.props.y, l.props.width, l.props.height)
  }
}

function nestedIn(depth: number, id: string, nodes: Record<string, Node>): Record<string, Node> {
  const out = { ...nodes }
  let inner = id
  for (let k = 1; k <= depth; k++) {
    const wrap = `wrap${k}`
    out[inner] = { ...out[inner], parentId: wrap } as Node
    out[wrap] = boxLayer('sq', 'a0', {
      ...box(0, 0, 10, 10),
      sizing: { width: 'hug', height: 'hug' },
      layout: layout({}),
    })
    inner = wrap
  }
  return out
}

describe('grid layout', () => {
  const grid = (props: Record<string, unknown>) => layout({ direction: 'grid', ...props })
  const tile = (index: string, width: number, height: number, props: Record<string, unknown> = {}) =>
    rect('g', index, { ...box(0, 0, width, height), ...props })

  it('lays out fixed and hug grids, fills cells, aligns within cells, and wraps cell text', () => {
    const fixed = scene({
      g: boxLayer('sq', 'a0', {
        ...box(100, 100, 330, 10),
        sizing: { width: 'fixed', height: 'hug' },
        layout: grid({ columns: 3, gap: 10, padding: PAD(5) }),
      }),
      a: tile('a0', 60, 20),
      b: tile('a1', 80, 40),
      c: tile('a2', 50, 30),
      d: tile('a3', 60, 50),
    })
    expect([fixed('a'), fixed('b'), fixed('c'), fixed('d'), fixed('g')]).toEqual([
      box(105, 105, 60, 20),
      box(215, 105, 80, 40),
      box(325, 105, 50, 30),
      box(105, 155, 60, 50),
      box(100, 100, 330, 110),
    ])

    const hug = scene({
      g: boxLayer('sq', 'a0', {
        ...box(0, 0, 10, 10),
        sizing: { width: 'hug', height: 'hug' },
        layout: grid({ columns: 3, gap: 10, padding: PAD(4) }),
      }),
      a: tile('a0', 60, 20),
      b: tile('a1', 80, 30),
    })
    expect(hug('g')).toEqual(box(0, 0, 268, 38))

    const fill = scene({
      g: boxLayer('sq', 'a0', {
        ...box(0, 0, 210, 10),
        sizing: { width: 'fixed', height: 'hug' },
        layout: grid({ columns: 2, gap: 10, justify: 'center', align: 'end' }),
      }),
      words: text('g', 'a0', 'aaaa bbbb cccc', { boxMode: 'autoHeight', sizing: { width: 'fill', height: 'hug' } }),
      small: tile('a1', 40, 20),
      badge: tile('a2', 30, 30, { ...box(400, 400, 30, 30), absolute: true }),
    })
    expect([fill('words'), fill('small'), fill('badge')]).toEqual([
      box(0, 0, 100, 40),
      box(140, 20, 40, 20),
      box(400, 400, 30, 30),
    ])
  })

  it('handles hug-grid all-fill nesting, gridCells(), nested grid offset, and row lineGap', () => {
    const nestedAllFill = scene(
      nestedIn(2, 'g', {
        g: boxLayer('sq', 'a0', {
          ...box(0, 0, 10, 10),
          sizing: { width: 'hug', height: 'hug' },
          layout: grid({ columns: 2 }),
        }),
        a: tile('a0', 50, 20, { sizing: { width: 'fill', height: 'fill' } }),
        b: tile('a1', 90, 30, { sizing: { width: 'fill', height: 'fill' } }),
      }),
    )
    expect([nestedAllFill('a'), nestedAllFill('b'), nestedAllFill('g')]).toEqual([
      box(0, 0, 50, 20),
      box(90, 0, 90, 30),
      box(0, 0, 180, 30),
    ])

    const nodes = {
      row: boxLayer('sq', 'a0', { ...box(100, 100, 600, 200), layout: layout({ gap: 20 }) }),
      first: rect('row', 'a0', box(0, 0, 50, 50)),
      g: boxLayer('row', 'a1', {
        ...box(900, 900, 10, 10),
        sizing: { width: 'hug', height: 'hug' },
        layout: grid({ columns: 2, gap: 5, lineGap: 20 }),
      }),
      a: tile('a0', 30, 30),
      b: tile('a1', 30, 30),
      c: tile('a2', 30, 30),
    }
    const all = laidOut(nodes)
    expect(gridCells(all.get('g') as SceneLayer)).toEqual([
      box(170, 100, 30, 30),
      box(205, 100, 30, 30),
      box(170, 150, 30, 30),
      box(205, 150, 30, 30),
    ])
    expect(gridCells(all.get('row') as SceneLayer)).toEqual([])
  })
})

describe('wrap layout', () => {
  const wrapping = (props: Record<string, unknown>, children: Record<string, Node>) =>
    scene({
      w: boxLayer('sq', 'a0', {
        ...box(0, 0, 300, 100),
        sizing: { width: 'fixed', height: 'hug' },
        ...props,
        layout: layout({ wrap: true, gap: 10, padding: PAD(10), ...(props.layout as object) }),
      }),
      ...children,
    })
  const tile = (index: string, width: number, height: number, props: Record<string, unknown> = {}) =>
    rect('w', index, { ...box(0, 0, width, height), ...props })

  it('wraps rows with lineGap, oversize items, justify, space-between lines, fill, hug, and column wrap', () => {
    const basic = wrapping(
      { layout: { lineGap: 20, justify: 'center' } },
      { a: tile('a0', 100, 40), b: tile('a1', 100, 40), c: tile('a2', 100, 40) },
    )
    expect([basic('a'), basic('b'), basic('c'), basic('w')]).toEqual([
      box(45, 10, 100, 40),
      box(155, 10, 100, 40),
      box(100, 70, 100, 40),
      box(0, 0, 300, 120),
    ])

    const oversize = wrapping({}, { a: tile('a0', 400, 40), b: tile('a1', 50, 40) })
    expect([oversize('a'), oversize('b')]).toEqual([box(10, 10, 400, 40), box(10, 60, 50, 40)])

    const spaced = wrapping(
      {
        sizing: { width: 'fixed', height: 'fixed' },
        height: 200,
        layout: { alignLines: 'space-between', lineGap: 20 },
      },
      { a: tile('a0', 200, 40), b: tile('a1', 200, 30) },
    )
    expect(spaced('b')).toEqual(box(10, 160, 200, 30))

    const fillW = wrapping(
      {},
      {
        a: tile('a0', 100, 40),
        f: tile('a1', 10, 40, { sizing: { width: 'fill', height: 'fixed' }, minWidth: 200 }),
        b: tile('a2', 200, 40),
      },
    )
    expect([fillW('a'), fillW('f'), fillW('b')]).toEqual([
      box(10, 10, 100, 40),
      box(10, 60, 280, 40),
      box(10, 110, 200, 40),
    ])

    const allFillH = wrapping(
      { sizing: { width: 'fixed', height: 'fixed' }, height: 200 },
      {
        a: tile('a0', 200, 40, { sizing: { width: 'fixed', height: 'fill' } }),
        b: tile('a1', 200, 30, { sizing: { width: 'fixed', height: 'fill' } }),
      },
    )
    expect([allFillH('a'), allFillH('b')]).toEqual([box(10, 10, 200, 90), box(10, 110, 200, 80)])

    expect(
      wrapping({ sizing: { width: 'hug', height: 'hug' } }, { a: tile('a0', 200, 40), b: tile('a1', 200, 40) })('w'),
    ).toEqual(box(0, 0, 430, 60))

    const colWrap = scene({
      w: boxLayer('sq', 'a0', {
        ...box(0, 0, 10, 100),
        sizing: { width: 'hug', height: 'fixed' },
        layout: layout({ direction: 'column', wrap: true, gap: 10 }),
      }),
      a: tile('a0', 40, 40),
      b: tile('a1', 40, 40),
      c: tile('a2', 40, 40),
    })
    expect([colWrap('a'), colWrap('b'), colWrap('c'), colWrap('w')]).toEqual([
      box(0, 0, 40, 40),
      box(0, 50, 40, 40),
      box(50, 0, 40, 40),
      box(0, 0, 90, 100),
    ])
  })
})

describe('node.autoLayout seam switch', () => {
  it('switches boxes between free and auto layout within 0.5px per frame without disturbing linked copies', () => {
    const simpleMeasure: MeasureText = (props, width) => ({ width: width ?? props.text.length * 10, height: 20 })
    const r = (
      parentId: string,
      link: string,
      index: string,
      x: number,
      y: number,
      w: number,
      h: number,
      more = {},
    ): Node =>
      ({
        type: 'graphic',
        parentId,
        link,
        index,
        name: index,
        props: { x, y, width: w, height: h, shape: { kind: 'rect' }, ...more },
      }) as Node
    const lbl = (parentId: string, link: string, index: string, x: number, y: number, value: string): Node =>
      ({
        type: 'text',
        parentId,
        link,
        index,
        name: value,
        props: {
          x,
          y,
          width: value.length * 10,
          height: 20,
          text: value,
          boxMode: 'autoWidth',
          style: { fontFamily: 'Noto Sans', fontSize: 16, color: '#000000FF' },
        },
      }) as Node

    const parsed = parseDesign({
      meta: { designId: 'd', name: 'Switch' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: {
        sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
        wide: { pageId: 'p1', name: 'Wide', width: 1200, height: 628, x: 1280, y: 0, order: 'a1' },
      },
      nodes: {
        bar: {
          type: 'box',
          parentId: 'sq',
          link: 'bar',
          index: 'a0',
          name: 'Bar',
          props: { x: 100, y: 100, width: 600, height: 200 },
        },
        big: r('bar', 'big', 'a0', 300, 120, 100, 100),
        small: r('bar', 'small', 'a1', 120, 140, 100, 60),
        word: lbl('bar', 'word', 'a2', 240, 160, 'Sale'),
        badge: r('bar', 'badge', 'a3', 650, 90, 30, 30, { absolute: true }),
        'wide-bar': {
          type: 'box',
          parentId: 'wide',
          link: 'bar',
          index: 'a0',
          name: 'Bar',
          props: { x: 500, y: 300, width: 600, height: 200 },
        },
        'wide-big': r('wide-bar', 'big', 'a0', 740, 320, 100, 100),
        'wide-small': r('wide-bar', 'small', 'a1', 520, 340, 100, 60),
        'wide-word': lbl('wide-bar', 'word', 'a2', 660, 360, 'Sale'),
        'wide-badge': r('wide-bar', 'badge', 'a3', 1050, 290, 30, 30, { absolute: true }),
      },
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))

    const boxes = (json: unknown, frameId: string) => {
      const p = parseDesign(json)
      if (!p.success) throw new Error(p.errors.join('\n'))
      const all = new Map<string, { x: number; y: number; width: number; height: number }>()
      const walk = (layers: SceneLayer[]) =>
        layers.forEach((l) => {
          all.set(l.id, { x: l.props.x, y: l.props.y, width: l.props.width, height: l.props.height })
          walk(l.children)
        })
      walk(render(p.design, frameId, undefined, simpleMeasure).layers)
      return all
    }
    const expectSame = (json: unknown, frameId: string, before: ReturnType<typeof boxes>) => {
      const after = boxes(json, frameId)
      for (const [id, was] of before) {
        const now = after.get(id)
        for (const key of ['x', 'y', 'width', 'height'] as const)
          expect(Math.abs((now?.[key] ?? NaN) - was[key])).toBeLessThanOrEqual(0.5)
      }
    }

    const store = openTestStore(parsed.design)
    const tab = openSession(store)
    const before = readDesign(store)
    const wasSq = boxes(before, 'sq')
    const wasWide = boxes(before, 'wide')

    tab.run('node.autoLayout', { id: 'bar', layout: 'auto' })
    const d = readDesign(store)
    expect(d.nodes.bar?.props).toMatchObject({
      layout: { direction: 'row', gap: 20, align: 'center', padding: { left: 20, top: 20 } },
    })
    expect(
      Object.entries(d.nodes)
        .filter(([, n]) => n.parentId === 'bar')
        .sort(([, a], [, b]) => (a.index < b.index ? -1 : 1))
        .map(([id]) => id),
    ).toEqual(['small', 'word', 'big', 'badge'])
    expectSame(d, 'sq', wasSq)
    for (const [id, node] of Object.entries(before.nodes)) if (id.startsWith('wide-')) expect(d.nodes[id]).toEqual(node)

    tab.run('node.autoLayout', { id: 'wide-bar', layout: 'auto' })
    expect(readDesign(store).nodes['wide-bar']?.props).toMatchObject({ layout: { direction: 'row', gap: 40 } })
    expectSame(readDesign(store), 'wide', wasWide)

    tab.undo()
    expect(readDesign(store).nodes['wide-bar']?.props).not.toHaveProperty('layout')
    const current = boxes(readDesign(store), 'sq')
    tab.run('node.autoLayout', { id: 'bar', layout: 'free', drawn: Object.fromEntries(current) })
    expect(readDesign(store).nodes.bar?.props).not.toHaveProperty('layout')
    expectSame(readDesign(store), 'sq', current)
    expect(() => tab.run('node.autoLayout', { id: 'big', layout: 'auto' })).toThrow(
      /"big" is a graphic; only boxes have auto layout/,
    )
  })
})
