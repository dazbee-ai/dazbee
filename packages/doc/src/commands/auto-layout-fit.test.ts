// Auto-layout inference/transitions (node.autoLayout, changesLayout) and proportional scaling (fitted, readableScale, scaledSizes).
import { describe, expect, it } from 'vitest'

import { type DesignInput, GraphicProps, gridColumns, parseDesign, smallestLetters, TextProps } from '@dazbee/schema'

import { changesLayout, childrenOf, readDesign } from '../index.ts'
import { openTestSession } from '../test-design.ts'
import { openTestStore } from '../test-store.ts'
import { fitted, readableScale, scaledSizes } from './fit.ts'

const tile = (x: number) => ({ x, y: 20, width: 100, height: 60, shape: { kind: 'rect' as const } })

const rowDesign = (): DesignInput => ({
  meta: { designId: 'd1', name: 'Rows' },
  pages: { p1: { name: 'Page 1', order: 'a0' } },
  frames: {
    sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
    banner: { pageId: 'p1', name: 'Banner', width: 960, height: 320, x: 1280, y: 0, order: 'a1' },
  },
  nodes: {
    row: {
      type: 'box',
      parentId: 'sq',
      link: 'row',
      index: 'a0',
      name: 'Row',
      props: { x: 0, y: 0, width: 400, height: 100 },
    },
    t1: { type: 'graphic', parentId: 'row', link: 't1', index: 'a0', name: 'T1', props: tile(260) },
    t2: { type: 'graphic', parentId: 'row', link: 't2', index: 'a1', name: 'T2', props: tile(20) },
    t3: { type: 'graphic', parentId: 'row', link: 't3', index: 'a2', name: 'T3', props: tile(140) },
    'banner-row': {
      type: 'box',
      parentId: 'banner',
      link: 'row',
      index: 'a0',
      name: 'Row',
      props: { x: 0, y: 0, width: 400, height: 100 },
    },
    'banner-t1': { type: 'graphic', parentId: 'banner-row', link: 't1', index: 'a0', name: 'T1', props: tile(260) },
  },
})

const openRows = () => {
  const result = parseDesign(rowDesign())
  if (!result.success) throw new Error(result.errors.join('\n'))
  const store = openTestStore(result.design)
  return { store, tab: openTestSession(store) }
}

const square = { width: 1080, height: 1080 }
const mpu = { width: 300, height: 250 }
const PAD = { top: 10, right: 10, bottom: 10, left: 10 }
const black = { type: 'solid', color: '#000000FF' }
const STYLE_OF_TEXT = { fontFamily: 'Noto Sans', fontSize: 40, color: '#111111FF' }

const scaleAt = <P extends Record<string, unknown>>(factor: number, props: P) => {
  const layer = { x: 0, y: 0, width: 100, height: 100, ...props }
  return fitted(layer, layer, { from: square, to: { width: 1080 * factor, height: 1080 * factor } })
}

const imgFill = (fit: string, tileScale?: number) => ({
  type: 'image',
  assetId: 'a',
  fit,
  ...(tileScale === undefined ? {} : { tileScale }),
})

describe('node.autoLayout & changesLayout', () => {
  it('infers row direction, gap, padding, and order from visible/turned children, clamping overlaps >= 0, isolating linked copies', () => {
    const { store, tab } = openRows()
    const copy = [readDesign(store).nodes['banner-row'], readDesign(store).nodes['banner-t1']]

    tab.run('node.autoLayout', { id: 'row', layout: 'auto' })
    const d = readDesign(store)
    expect(d.nodes.row?.props).toMatchObject({
      sizing: { width: 'hug', height: 'hug' },
      layout: { direction: 'row', gap: 20, padding: { top: 20, right: 40, bottom: 20, left: 20 }, align: 'start' },
    })
    expect(childrenOf(d, 'row').map(([id]) => id)).toEqual(['t2', 't3', 't1'])
    expect([d.nodes['banner-row'], d.nodes['banner-t1']]).toEqual(copy)

    // Turned layers measured by rotated bounds
    const r2 = openRows()
    for (const [id, x] of [
      ['t1', -20],
      ['t2', 30],
      ['t3', 80],
    ] as const)
      r2.tab.run('node.update', { ids: [id], patch: { x, y: 30, width: 100, height: 40, rotation: 90 } })
    r2.tab.run('node.autoLayout', { id: 'row', layout: 'auto' })
    expect(readDesign(r2.store).nodes.row?.props).toMatchObject({
      layout: { direction: 'row', gap: 10, padding: { top: 0, right: 250, bottom: 0, left: 10 } },
    })

    // Overlapping layers never produce negative gap or padding; hidden layers stay out of flow metrics
    const r3 = openRows()
    r3.tab.run('node.update', { ids: ['t1'], patch: { visible: false } })
    r3.tab.run('node.update', { ids: ['t2'], patch: { x: 20, y: 20, width: 200, height: 200 } })
    r3.tab.run('node.update', { ids: ['t3'], patch: { x: 100, y: 20, width: 150, height: 200 } })
    r3.tab.run('node.autoLayout', { id: 'row', layout: 'auto' })
    const row = readDesign(r3.store).nodes.row
    const layout = row?.type === 'box' ? row.props.layout : undefined
    expect(layout?.gap).toBeGreaterThanOrEqual(0)
    for (const side of Object.values(layout?.padding ?? {})) expect(side).toBeGreaterThanOrEqual(0)
    expect(childrenOf(readDesign(r3.store), 'row').map(([id]) => id)).toEqual(['t1', 't2', 't3'])
  })

  it('transitions to free with drawn boxes & fixed sizing, preserves settings across grid/column/row, drops columns off grid, and refuses invalid targets', () => {
    const { store, tab } = openRows()
    tab.run('node.group', { ids: ['t3'], id: 'g', name: 'G' })
    tab.run('node.autoLayout', { id: 'row', layout: 'auto' })
    expect(() => tab.run('node.autoLayout', { id: 'row', layout: 'free' })).toThrow(/where .* drawn/)

    const drawn = {
      t3: { x: 140, y: 20, width: 100, height: 60 },
      g: { x: 140, y: 20, width: 100, height: 60 },
      row: { x: 0, y: 0, width: 520, height: 140 },
      t2: { x: 20, y: 20, width: 100, height: 60 },
      t1: { x: 260, y: 20, width: 120, height: 60 },
    }
    tab.run('node.autoLayout', { id: 'row', layout: 'free', drawn })
    expect(readDesign(store).nodes.row?.props).not.toHaveProperty('layout')
    expect(readDesign(store).nodes.row?.props).toMatchObject({
      width: 520,
      height: 140,
      sizing: { width: 'fixed', height: 'fixed' },
    })
    tab.undo()
    expect(readDesign(store).nodes.row?.props).toHaveProperty('layout')

    // Grid <-> row/column preserves gap/align/sizing and resets space-between / columns
    const r2 = openRows()
    r2.tab.run('node.autoLayout', { id: 'row', layout: 'grid' })
    const gLayout = readDesign(r2.store).nodes.row
    expect(gLayout?.type === 'box' && gLayout.props.layout && gridColumns(gLayout.props.layout)).toBe(2)
    r2.tab.run('node.update', {
      ids: ['row'],
      patch: {
        layout: { ...(gLayout?.type === 'box' ? gLayout.props.layout : {}), columns: 3, align: 'end' },
        sizing: { width: 'fixed', height: 'hug' },
      },
    })
    r2.tab.run('node.autoLayout', { id: 'row', layout: 'column' })
    const col = readDesign(r2.store).nodes.row
    expect(col?.type === 'box' && col.props.layout).toMatchObject({ direction: 'column', align: 'end' })
    expect(col?.type === 'box' && col.props.layout).not.toHaveProperty('columns')
    expect(col?.props.sizing).toEqual({ width: 'fixed', height: 'hug' })

    expect(() => r2.tab.run('node.autoLayout', { id: 't1', layout: 'auto' })).toThrow(/only boxes/)
    r2.tab.run('node.lock', { ids: ['row'], lock: { style: true } })
    expect(() => r2.tab.run('node.autoLayout', { id: 'row', layout: 'row' })).toThrow(/locked \(style\)/)
  })

  it('changesLayout matches actual mutation across all layout transitions', () => {
    for (const from of [undefined, 'row', 'grid'] as const)
      for (const to of ['auto', 'row', 'column', 'grid', 'free'] as const) {
        const { store, tab } = openRows()
        if (from) tab.run('node.autoLayout', { id: 'row', layout: from })
        const before = readDesign(store)
        const was = before.nodes.row?.type === 'box' ? before.nodes.row.props.layout : undefined
        tab.run('node.autoLayout', { id: 'row', layout: to, drawn: {} })
        expect(changesLayout(was, to), `${from ?? 'free'} -> ${to}`).toBe(
          JSON.stringify(readDesign(store)) !== JSON.stringify(before),
        )
      }
  })
})

describe('fitted, readableScale & scaledSizes', () => {
  it('scales and centres roots and children inside target frames, handling 0-length sides with finite outputs', () => {
    const box = { x: 340, y: 440, width: 400, height: 200 }
    expect(fitted(box, box, { from: square, to: mpu })).toEqual({ x: 103.7, y: 101.85, width: 92.59, height: 46.3 })

    const group = { x: 100, y: 100, width: 400, height: 400 }
    const child = { x: 150, y: 150, width: 100, height: 50 }
    expect(fitted(group, group, { from: square, to: mpu })).toEqual({ x: 37.04, y: 23.15, width: 92.59, height: 92.59 })
    expect(fitted(child, group, { from: square, to: mpu })).toEqual({ x: 48.61, y: 34.72, width: 23.15, height: 11.57 })

    // Clamping keeps roots & children inside diverse frame aspect ratios
    for (const to of [mpu, { width: 728, height: 90 }, { width: 1080, height: 1920 }]) {
      for (const root of [
        { x: 0, y: 0, width: 200, height: 200 },
        { x: 880, y: 0, width: 200, height: 300 },
        { x: 0, y: 0, width: 1080, height: 1080 },
      ]) {
        const sub = { x: root.x, y: root.y + root.height / 2, width: root.width / 2, height: root.height / 2 }
        const r = fitted(root, root, { from: square, to })
        const c = fitted(sub, root, { from: square, to })
        expect(r.x).toBeGreaterThanOrEqual(-0.01)
        expect(r.x + r.width).toBeLessThanOrEqual(to.width + 0.01)
        expect(c.x).toBeGreaterThanOrEqual(r.x - 0.01)
        expect(c.y + c.height).toBeLessThanOrEqual(r.y + r.height + 0.01)
      }
    }

    // Zero-length frame sides never produce NaN/Infinity
    const line = { x: 100, y: 0, width: 400, height: 0, style: { fontSize: 40 }, layout: { gap: 10, padding: PAD } }
    for (const from of [square, { width: 1080, height: 0 }, { width: 0, height: 0 }])
      for (const to of [mpu, { width: 0, height: 250 }, { width: 0, height: 0 }]) {
        const out = fitted(line, line, { from, to })
        expect(Number.isFinite(out.x) && Number.isFinite(out.width) && Number.isFinite(out.style.fontSize)).toBe(true)
      }
  })

  it('scales strokes, dashes, corners, effects, tiled images, text runs, layout gaps, min/max sizes, and path drawnIn', () => {
    const props = {
      shape: { kind: 'rect', cornerRadius: 0, corners: [4, 8, 12, 16] },
      cornerRadius: 20,
      fills: [imgFill('tile', 0.5), imgFill('tile', 8), imgFill('fill', 2)],
      strokes: [{ paint: imgFill('tile', 0.5), width: 6, dashes: [10, 4], dashOffset: 3 }],
      effects: [
        { type: 'dropShadow', color: '#00000080', x: -4, y: 20, blur: 40, spread: -6 },
        { type: 'layerBlur', radius: 8 },
      ],
      layout: { direction: 'row', wrap: true, gap: 40, lineGap: 30, padding: PAD },
      minWidth: 100,
      maxHeight: 50,
    }
    expect(scaleAt(0.5, props)).toMatchObject({
      shape: { kind: 'rect', cornerRadius: 0, corners: [2, 4, 6, 8] },
      cornerRadius: 10,
      fills: [imgFill('tile', 0.25), imgFill('tile', 4), imgFill('fill', 2)],
      strokes: [{ paint: imgFill('tile', 0.25), width: 3, dashes: [5, 2], dashOffset: 1.5 }],
      effects: [
        { type: 'dropShadow', x: -2, y: 10, blur: 20, spread: -3 },
        { type: 'layerBlur', radius: 4 },
      ],
      layout: { gap: 20, lineGap: 15, padding: { top: 5, right: 5, bottom: 5, left: 5 } },
      minWidth: 50,
      maxHeight: 25,
    })
    expect(scaleAt(2, props).fills).toEqual([imgFill('tile', 1), imgFill('tile', 10), imgFill('fill', 2)])

    // Text style, runs, shrinkToFit, paragraphSpacing & path drawnIn
    const text = {
      style: {
        ...STYLE_OF_TEXT,
        letterSpacing: { unit: 'px' as const, value: 2 },
        outline: { width: 4, color: '#FFFFFFFF' },
        image: imgFill('tile', 0.5),
      },
      runs: [
        {
          start: 0,
          end: 2,
          style: { fontSize: 100, letterSpacing: { unit: 'px' as const, value: -1 }, image: imgFill('tile', 8) },
        },
      ],
      shrinkToFit: { min: 20, max: 120 },
      paragraphSpacing: 16,
    }
    expect(scaleAt(0.5, text)).toMatchObject({
      style: {
        fontSize: 20,
        letterSpacing: { unit: 'px', value: 1 },
        outline: { width: 2 },
        image: imgFill('tile', 0.25),
      },
      runs: [{ style: { fontSize: 50, letterSpacing: { unit: 'px', value: -0.5 }, image: imgFill('tile', 4) } }],
      shrinkToFit: { min: 10, max: 60 },
      paragraphSpacing: 8,
    })

    const path = { x: 0, y: 0, width: 108, height: 54, shape: { kind: 'path', d: 'M0 0L108 54' } }
    expect(fitted(path, path, { from: square, to: { width: 540, height: 540 } }).shape).toEqual({
      kind: 'path',
      d: 'M0 0L108 54',
      drawnIn: { width: 108, height: 54 },
    })
  })

  it('clamps extreme 1/1000 downscales to valid schema bounds, preserves dashes > 0, respects readableScale, and avoids -0', () => {
    const tiny = { width: 1.08, height: 1.08 }
    const card = {
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      shape: { kind: 'rect', cornerRadius: 0, corners: [4, 40, 0, 1] },
      fills: [imgFill('tile', 1)],
      strokes: [{ paint: black, width: 6, dashes: [0.5, 0.5], dashOffset: 2 }],
      effects: [{ type: 'dropShadow', color: '#00000080', x: -4, y: 4, blur: 3, spread: -0.4 }],
    }
    const out = fitted(card, card, { from: square, to: tiny })
    expect(GraphicProps.safeParse(out).success).toBe(true)
    expect(out.strokes).toEqual([{ paint: black, width: 0.01, dashes: [0.01, 0.01], dashOffset: 0 }])
    expect(out.fills).toEqual([imgFill('tile', 0.01)])
    expect(Object.is(out.effects[0]?.x, 0)).toBe(true)
    expect(Object.is(out.effects[0]?.spread, 0)).toBe(true)

    const text = (more: object) =>
      TextProps.parse({ x: 0, y: 0, width: 400, height: 100, text: 'Sale ends', style: { ...STYLE_OF_TEXT }, ...more })
    expect(readableScale(text({}), 0.5, 11)).toBe(0.5)
    const shrunk = text({
      style: { ...STYLE_OF_TEXT, fontSize: 80 },
      runs: [{ start: 0, end: 4, style: { fontSize: 70 } }],
      shrinkToFit: { min: 36, max: 80 },
    })
    const scaled = scaledSizes(shrunk, readableScale(shrunk, 250 / 1080, 11))
    expect(
      smallestLetters(scaled, (scaled.shrinkToFit?.min ?? 0) / scaled.style.fontSize)?.size,
    ).toBeGreaterThanOrEqual(11)
    expect(
      readableScale(
        text({ shrinkToFit: { min: 10, max: 40 }, boxMode: 'autoWidth', curve: { shape: 'arcUp', amount: 50 } }),
        0.5,
        11,
      ),
    ).toBe(0.5)

    // Factor 1 leaves sizes untouched
    const fine = {
      x: 0,
      y: 0,
      width: 40,
      height: 20,
      shape: { kind: 'rect', cornerRadius: 12.345 },
      style: { fontSize: 13.333 },
    }
    expect(scaledSizes(fine, 1)).toEqual(fine)
  })
})
