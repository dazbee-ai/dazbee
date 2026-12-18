import { describe, expect, it } from 'vitest'

import { type DesignInput, parseDesign } from '@dazbee/schema'

import type { MeasureText } from './layout.ts'
import { render, type SceneLayer } from './scene.ts'

export const measure: MeasureText = (props, width) => {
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

describe('auto layout flow, sizing, and nesting', () => {
  it('places children along rows/columns with padding, gap, alignment, and negative gaps', () => {
    const padding = { top: 10, right: 20, bottom: 30, left: 40 }
    const row = scene({
      f: boxLayer('sq', 'a0', { ...box(100, 100, 400, 200), layout: layout({ gap: 12, padding }) }),
      a: rect('f', 'a0', box(0, 0, 50, 20)),
      b: rect('f', 'a1', box(999, 999, 60, 40)),
    })
    expect([row('a'), row('b')]).toEqual([box(140, 110, 50, 20), box(202, 110, 60, 40)])

    const col = scene({
      f: boxLayer('sq', 'a0', {
        ...box(100, 100, 400, 200),
        layout: layout({ direction: 'column', gap: 12, padding }),
      }),
      a: rect('f', 'a0', box(0, 0, 50, 20)),
      b: rect('f', 'a1', box(0, 0, 60, 40)),
    })
    expect([col('a'), col('b')]).toEqual([box(140, 110, 50, 20), box(140, 142, 60, 40)])

    const at = (justify: string, align: string) =>
      scene({
        f: boxLayer('sq', 'a0', { ...box(0, 0, 300, 100), layout: layout({ gap: 10, justify, align }) }),
        a: rect('f', 'a0', box(0, 0, 50, 20)),
        b: rect('f', 'a1', box(0, 0, 50, 40)),
      })
    expect([at('center', 'center')('a'), at('center', 'center')('b')]).toEqual([
      box(95, 40, 50, 20),
      box(155, 30, 50, 40),
    ])
    expect([at('end', 'end')('a'), at('end', 'end')('b')]).toEqual([box(190, 80, 50, 20), box(250, 60, 50, 40)])
    expect([at('space-between', 'start')('a'), at('space-between', 'start')('b')]).toEqual([
      box(0, 0, 50, 20),
      box(250, 0, 50, 40),
    ])

    const neg = scene({
      f: boxLayer('sq', 'a0', {
        ...box(100, 100, 10, 10),
        sizing: { width: 'hug', height: 'hug' },
        layout: layout({ gap: -20, padding: { top: -5, right: 0, bottom: 0, left: -10 } }),
      }),
      a: rect('f', 'a0', box(0, 0, 50, 50)),
      b: rect('f', 'a1', box(0, 0, 50, 50)),
    })
    expect([neg('a'), neg('b'), neg('f')]).toEqual([box(90, 95, 50, 50), box(120, 95, 50, 50), box(100, 100, 70, 45)])
  })

  it('handles fixed/hug/fill sizing, growing hug buttons, nested cards, and absolute children', () => {
    const get = scene({
      f: boxLayer('sq', 'a0', { ...box(0, 0, 500, 100), layout: layout({ gap: 10, padding: PAD(5) }) }),
      fixed: rect('f', 'a0', box(0, 0, 50, 30)),
      label: text('f', 'a1', 'Buy now'),
      grow: rect('f', 'a2', { ...box(0, 0, 10, 10), sizing: { width: 'fill', height: 'fill' } }),
      grow2: rect('f', 'a3', { ...box(0, 0, 10, 10), sizing: { width: 'fill', height: 'fixed' } }),
      card: boxLayer('sq', 'a1', {
        ...box(100, 100, 200, 10),
        sizing: { width: 'fixed', height: 'hug' },
        layout: layout({ direction: 'column', gap: 12, padding: PAD(20) }),
      }),
      title: text('card', 'a0', 'Fresh roast every morning', {
        boxMode: 'autoHeight',
        sizing: { width: 'fill', height: 'hug' },
      }),
      btn: boxLayer('card', 'a1', {
        ...box(0, 0, 10, 10),
        sizing: { width: 'hug', height: 'hug' },
        layout: layout({ padding: { top: 8, right: 16, bottom: 8, left: 16 } }),
      }),
      btnLabel: text('btn', 'a0', 'Order'),
      badge: rect('card', 'a2', { ...box(280, 90, 30, 30), absolute: true }),
    })
    expect([get('label'), get('grow'), get('grow2')]).toEqual([
      box(65, 5, 70, 20),
      box(145, 5, 170, 90),
      box(325, 5, 170, 10),
    ])
    expect([get('title'), get('btn'), get('card'), get('badge')]).toEqual([
      box(120, 120, 160, 40),
      box(120, 172, 82, 36),
      box(100, 100, 200, 128),
      box(280, 90, 30, 30),
    ])

    const nestedAbs = scene({
      col: boxLayer('sq', 'a0', { ...box(100, 100, 300, 300), layout: layout({ direction: 'column', gap: 10 }) }),
      first: rect('col', 'a0', box(0, 0, 80, 40)),
      inner: boxLayer('col', 'a1', { ...box(500, 600, 200, 100), layout: layout({ padding: PAD(10) }) }),
      inFlow: rect('inner', 'a0', box(0, 0, 20, 20)),
      innerBadge: rect('inner', 'a1', { ...box(680, 590, 30, 30), absolute: true }),
      kept: boxLayer('col', 'a2', {
        ...box(500, 600, 10, 10),
        absolute: true,
        sizing: { width: 'hug', height: 'hug' },
        layout: layout({ gap: 5, padding: PAD(4) }),
      }),
      one: rect('kept', 'a0', box(80, 80, 20, 20)),
      two: rect('kept', 'a1', box(100, 100, 30, 20)),
    })
    expect([nestedAbs('inner'), nestedAbs('inFlow'), nestedAbs('innerBadge')]).toEqual([
      box(100, 150, 200, 100),
      box(110, 160, 20, 20),
      box(280, 140, 30, 30),
    ])
    expect([nestedAbs('kept'), nestedAbs('one'), nestedAbs('two')]).toEqual([
      box(500, 600, 63, 28),
      box(504, 604, 20, 20),
      box(529, 604, 30, 20),
    ])
  })

  it('moves groups with children, leaves plain boxes untouched, and allocates rotated layer bounds', () => {
    const near = (got: ReturnType<typeof box>, want: ReturnType<typeof box>) =>
      Object.entries(want).forEach(([k, v]) => expect(got[k as keyof typeof want]).toBeCloseTo(v, 6))

    const get = scene({
      f: boxLayer('sq', 'a0', { ...box(0, 0, 500, 100), layout: layout({ gap: 10 }) }),
      g: { type: 'group', parentId: 'f', index: 'a0', name: 'g', props: box(300, 300, 40, 40) } as Node,
      inG: rect('g', 'a0', box(310, 310, 20, 20)),
      plain: boxLayer('sq', 'a1', box(600, 600, 100, 100)),
      inPlain: rect('plain', 'a0', box(650, 650, 10, 10)),
    })
    expect([get('g'), get('inG'), get('inPlain')]).toEqual([
      box(0, 0, 40, 40),
      box(10, 10, 20, 20),
      box(650, 650, 10, 10),
    ])

    const rot = scene({
      f: boxLayer('sq', 'a0', {
        ...box(0, 0, 500, 100),
        sizing: { width: 'fixed', height: 'hug' },
        layout: layout({ gap: 10, padding: PAD(5) }),
      }),
      turned: rect('f', 'a0', { ...box(0, 0, 100, 40), rotation: 90 }),
      after: rect('f', 'a1', box(0, 0, 50, 50)),
    })
    near(rot('turned'), box(-25, 35, 100, 40))
    near(rot('after'), box(55, 5, 50, 50))
    near(rot('f'), box(0, 0, 500, 110))

    const half = scene({
      f: boxLayer('sq', 'a0', { ...box(0, 0, 500, 100), layout: layout({}) }),
      a: rect('f', 'a0', { ...box(0, 0, 100, 40), rotation: 180, sizing: { width: 'fill', height: 'fixed' } }),
      b: rect('f', 'a1', { ...box(0, 0, 100, 40), sizing: { width: 'fill', height: 'fixed' } }),
    })
    expect([half('a'), half('b')]).toEqual([box(0, 0, 250, 40), box(250, 0, 250, 40)])
  })

  it('resolves fill inside hug containers, fill-hug re-measure, and empty hug containers', () => {
    const cross = scene({
      col: boxLayer('sq', 'a0', {
        ...box(0, 0, 10, 10),
        sizing: { width: 'hug', height: 'hug' },
        layout: layout({ direction: 'column', gap: 10, padding: PAD(20) }),
      }),
      title: text('col', 'a0', 'Big summer sale'),
      wide: rect('col', 'a1', { ...box(0, 0, 600, 40), sizing: { width: 'fill', height: 'fixed' } }),
      bar: rect('col', 'a2', box(0, 0, 120, 20)),
    })
    expect([cross('wide'), cross('col')]).toEqual([box(20, 50, 150, 40), box(0, 0, 190, 140)])

    const fillNodes = (sizing: object) => ({
      row: boxLayer('sq', 'a0', {
        ...box(0, 0, 10, 10),
        sizing: { width: 'hug', height: 'hug' },
        layout: layout({ gap: 10 }),
      }),
      a: rect('row', 'a0', { ...box(0, 0, 50, 30), sizing }),
      b: rect('row', 'a1', { ...box(0, 0, 80, 70), sizing }),
    })
    for (const depth of [0, 2]) {
      const h = scene(nestedIn(depth, 'row', fillNodes({ width: 'fixed', height: 'fill' })))
      expect([h('a'), h('b'), h('row')]).toEqual([box(0, 0, 50, 30), box(60, 0, 80, 70), box(0, 0, 140, 70)])
      const w = scene(nestedIn(depth, 'row', fillNodes({ width: 'fill', height: 'fixed' })))
      expect([w('a'), w('b'), w('row')]).toEqual([box(0, 0, 50, 30), box(60, 0, 80, 70), box(0, 0, 140, 70)])
    }

    const fillHug = { width: 'fill', height: 'hug' }
    const fills = (parentId: string) =>
      boxLayer(parentId, 'a0', { ...box(0, 0, 100, 10), sizing: fillHug, layout: layout({ direction: 'column' }) })
    const words = (parentId: string) =>
      text(parentId, 'a0', 'aaaa bbbb cccc dddd', { boxMode: 'autoHeight', sizing: fillHug })
    const deep = scene({
      col: boxLayer('sq', 'a0', {
        ...box(0, 0, 400, 10),
        sizing: { width: 'fixed', height: 'hug' },
        layout: layout({ direction: 'column' }),
      }),
      mid: fills('col'),
      card: fills('mid'),
      words: words('card'),
    })
    expect([deep('card'), deep('col')]).toEqual([box(0, 0, 400, 20), box(0, 0, 400, 20)])

    const beside = scene({
      col: boxLayer('sq', 'a0', {
        ...box(0, 0, 10, 300),
        sizing: { width: 'hug', height: 'fixed' },
        layout: layout({ direction: 'column' }),
      }),
      card: fills('col'),
      words: words('card'),
      tall: rect('col', 'a1', { ...box(0, 0, 200, 10), sizing: { width: 'fixed', height: 'fill' } }),
    })
    expect([beside('card'), beside('tall')]).toEqual([box(0, 0, 200, 20), box(0, 20, 200, 280)])

    const empty = scene({
      e: boxLayer('sq', 'a0', {
        ...box(100, 100, 240, 90),
        sizing: { width: 'hug', height: 'hug' },
        layout: layout({ padding: PAD(10) }),
      }),
      h: boxLayer('sq', 'a1', {
        ...box(100, 300, 180, 60),
        sizing: { width: 'hug', height: 'hug' },
        layout: layout({ direction: 'grid' }),
      }),
      hidden: rect('h', 'a0', { ...box(0, 0, 50, 50), visible: false }),
      abs: rect('h', 'a1', { ...box(0, 0, 50, 50), absolute: true }),
    })
    expect([empty('e'), empty('h')]).toEqual([box(100, 100, 240, 90), box(100, 300, 180, 60)])
  })
})

describe('layout limits', () => {
  const row = (children: Record<string, Node>, props: Record<string, unknown> = {}) =>
    scene({ r: boxLayer('sq', 'a0', { ...box(0, 0, 500, 200), layout: layout(props) }), ...children })
  const tile = (index: string, width: number, height: number, props: Record<string, unknown> = {}) =>
    rect('r', index, { ...box(0, 0, width, height), ...props })
  const fill = (axis: 'width' | 'height') => ({
    sizing: { width: axis === 'width' ? 'fill' : 'fixed', height: axis === 'height' ? 'fill' : 'fixed' },
  })

  it('clamps fixed/fill/rotated children, redistributes fill space, and wraps text at maxWidth/minWidth', () => {
    const fixed = row({
      a: tile('a0', 300, 300, { maxWidth: 200, maxHeight: 100 }),
      b: tile('a1', 10, 10, { minWidth: 50, minHeight: 30 }),
      c: tile('a2', 100, 10, { minWidth: 120, maxWidth: 80 }),
    })
    expect([fixed('a'), fixed('b'), fixed('c')]).toEqual([
      box(0, 0, 200, 100),
      box(200, 0, 50, 30),
      box(250, 0, 120, 10),
    ])

    const most = row({
      a: tile('a0', 10, 10, { ...fill('width'), maxWidth: 100 }),
      b: tile('a1', 10, 10, fill('width')),
      c: tile('a2', 10, 10, fill('width')),
    })
    expect([most('a').width, most('b').width, most('c').width]).toEqual([100, 200, 200])
    const least = row({
      a: tile('a0', 10, 10, { ...fill('width'), minWidth: 300 }),
      b: tile('a1', 10, 10, fill('width')),
      c: tile('a2', 10, 10, fill('width')),
    })
    expect([least('a').width, least('b').width, least('c').width]).toEqual([300, 100, 100])

    const allText = laidOut({
      r: boxLayer('sq', 'a0', { ...box(0, 0, 500, 200), layout: layout({}) }),
      long: text('r', 'a0', 'Buy now and save', { maxWidth: 100 }),
      short: text('r', 'a1', 'Buy', { minWidth: 80 }),
      curved: text('r', 'a2', 'Badge', {
        curve: { shape: 'arcUp', amount: 50 },
        sizing: { width: 'fill', height: 'fill' },
        minWidth: 300,
        maxHeight: 5,
      }),
      rot: tile('a3', 300, 100, { rotation: 90, maxWidth: 200 }),
    })
    expect(allText.get('long')?.props).toMatchObject({ width: 100, height: 40, boxMode: 'autoHeight' })
    expect(allText.get('short')?.props).toMatchObject({ width: 80, height: 20, boxMode: 'autoHeight' })
    expect(allText.get('curved')?.props).toMatchObject({ width: 50, height: 20 })
    expect(allText.get('rot')?.props).toMatchObject({ width: 200, height: 100 })
  })

  it('enforces container limits, grid cell limits, negative padding without limits, and ignores non-flow layers', () => {
    const col = scene({
      c: boxLayer('sq', 'a0', {
        ...box(0, 0, 10, 10),
        sizing: { width: 'hug', height: 'hug' },
        maxWidth: 100,
        layout: layout({ direction: 'column' }),
      }),
      r: rect('c', 'a0', box(0, 0, 200, 20)),
      t: text('c', 'a1', 'aaaa bbbb cccc dddd', { boxMode: 'autoHeight', sizing: { width: 'fill', height: 'hug' } }),
      g: boxLayer('sq', 'a1', {
        ...box(0, 300, 400, 100),
        layout: layout({ direction: 'grid', columns: 2, justify: 'center' }),
      }),
      cell: rect('g', 'a0', { ...box(0, 0, 10, 10), ...fill('width'), maxWidth: 150 }),
      neg: boxLayer('sq', 'a2', {
        ...box(0, 500, 500, 10),
        sizing: { width: 'fixed', height: 'hug' },
        layout: layout({ padding: { top: -30, right: 0, bottom: -30, left: 0 } }),
      }),
      na: rect('neg', 'a0', box(0, 0, 40, 40)),
      nf: rect('neg', 'a1', { ...box(0, 0, 40, 10), ...fill('height') }),
      free: rect('sq', 'a3', { ...box(0, 0, 100, 100), maxWidth: 50 }),
    })
    expect([col('t'), col('c')]).toEqual([box(0, 20, 100, 40), box(0, 0, 100, 60)])
    expect(col('cell')).toEqual(box(25, 300, 150, 10))
    expect([col('neg').height, col('nf').height]).toEqual([-20, 40])
    expect(col('free').width).toBe(100)
  })
})
