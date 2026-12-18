// Consolidated layout and transform pixel checks: addSize look scaling & readability,
// moving layers in/out of turned groups, and grouping/boxing layers inside auto-layout flows (#233).
import { afterAll, describe, expect, it } from 'vitest'

import { type DesignStore, openSession, readDesign } from '@dazbee/doc'
import { openTestStore } from '@dazbee/doc/test-store'
import { testEditor } from '@dazbee/editor/test-editor'
import { type AgentWarningKind, frameWarnings } from '@dazbee/export'
import { render, renderDesign, resourceCache, type SceneLayer } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { type Design, type DesignInput, parseDesign } from '@dazbee/schema'

import { comparePixels, fixtureResources } from './pixels.ts'

const ck = await loadCanvasKit()
const bytes = fixtureResources()
const cache = resourceCache(ck)
afterAll(() => cache.delete())

// ---------------------------------------------------------------------------
// 1. Add size (visual look scaling + readability)
// ---------------------------------------------------------------------------
describe('add size', () => {
  const white = [{ type: 'solid', color: '#FFFFFFFF' }]
  interface CardSizes {
    box: { x: number; y: number; width: number; height: number }
    corners: number
    stroke: number
    shadow: { y: number; blur: number }
    label: { x: number; y: number; width: number; height: number }
    fontSize: number
    letterSpacing: number
  }
  function cardDesign(size: { width: number; height: number }, sizes: CardSizes): Design {
    const parsed = parseDesign({
      meta: { designId: 'd', name: 'Add size' },
      pages: { p1: { name: 'Page', order: 'a0' } },
      frames: { f: { pageId: 'p1', name: 'F', ...size, x: 0, y: 0, fills: white, order: 'a0' } },
      nodes: {
        card: {
          type: 'box',
          parentId: 'f',
          link: 'card',
          index: 'a0',
          name: 'Card',
          props: {
            ...sizes.box,
            cornerRadius: sizes.corners,
            fills: [{ type: 'solid', color: '#FFD84DFF' }],
            strokes: [{ paint: { type: 'solid', color: '#1F2329FF' }, width: sizes.stroke, align: 'inside' }],
            effects: [{ type: 'dropShadow', color: '#00000060', x: 0, ...sizes.shadow, spread: 0 }],
          },
        },
        label: {
          type: 'text',
          parentId: 'card',
          link: 'label',
          index: 'a0',
          name: 'Label',
          props: {
            ...sizes.label,
            text: 'SHOP NOW',
            align: 'center',
            style: {
              fontFamily: 'Noto Sans',
              fontWeight: 700,
              fontSize: sizes.fontSize,
              color: '#1F2329FF',
              letterSpacing: { unit: 'px', value: sizes.letterSpacing },
            },
          },
        },
      },
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    return parsed.design
  }

  it('scales corners, stroke, shadow, and letter spacing pixel-identically when adding a 300×250 size', () => {
    const square = cardDesign(
      { width: 1080, height: 1080 },
      {
        box: { x: 140, y: 340, width: 800, height: 400 },
        corners: 40,
        stroke: 6,
        shadow: { y: 20, blur: 40 },
        label: { x: 200, y: 480, width: 680, height: 120 },
        fontSize: 64,
        letterSpacing: 2,
      },
    )
    const store = openTestStore(square)
    const mpu = openSession(store).run('frame.addSize', { frameId: 'f', newId: 'mpu', width: 300, height: 250 })
    const byHand = cardDesign(
      { width: 300, height: 250 },
      {
        box: { x: 57.41, y: 78.7, width: 185.19, height: 92.59 },
        corners: 9.26,
        stroke: 1.39,
        shadow: { y: 4.63, blur: 9.26 },
        label: { x: 71.3, y: 111.11, width: 157.41, height: 27.78 },
        fontSize: 14.81,
        letterSpacing: 0.46,
      },
    )
    const added = renderDesign(ck, readDesign(store), mpu, bytes, cache)
    expect(comparePixels(renderDesign(ck, byHand, 'f', bytes, cache), added).differing).toBe(0)
    const unscaled = cardDesign(
      { width: 300, height: 250 },
      {
        box: { x: 57.41, y: 78.7, width: 185.19, height: 92.59 },
        corners: 40,
        stroke: 6,
        shadow: { y: 20, blur: 40 },
        label: { x: 71.3, y: 111.11, width: 157.41, height: 27.78 },
        fontSize: 14.81,
        letterSpacing: 2,
      },
    )
    expect(comparePixels(renderDesign(ck, unscaled, 'f', bytes, cache), added).differing).toBeGreaterThan(0)
  })

  it('keeps text readable and fitting its box when adding 300×250 and 320×50 from a 1080 square', async () => {
    const UNFIT: ReadonlySet<AgentWarningKind> = new Set([
      'tooSmall',
      'overflow',
      'pastMaxLines',
      'cutOff',
      'outsideFrame',
    ])
    const text = (
      index: string,
      words: string,
      [x, y, width, height]: [number, number, number, number],
      fontSize: number,
      more: object = {},
    ) => ({
      type: 'text' as const,
      parentId: 'sq',
      link: index,
      index,
      name: index,
      props: {
        x,
        y,
        width,
        height,
        text: words,
        style: { fontFamily: 'Noto Sans', fontSize, color: '#1F2329FF' },
        ...more,
      },
    })
    const ad: DesignInput = {
      meta: { designId: 'd', name: 'Ad' },
      pages: { p1: { name: 'Page', order: 'a0' } },
      frames: {
        sq: {
          pageId: 'p1',
          name: 'Square',
          width: 1080,
          height: 1080,
          x: 0,
          y: 0,
          order: 'a0',
          fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        },
      },
      nodes: {
        headline: text('a0', 'Summer sale', [90, 140, 900, 140], 96),
        subline: text('a1', 'Fresh styles for every day of the season', [90, 300, 900, 130], 44),
        price: text('a2', '$49', [640, 520, 360, 180], 120, { boxMode: 'fixed', shrinkToFit: { min: 60, max: 120 } }),
        button: text('a3', 'Shop now', [390, 860, 300, 70], 40, { boxMode: 'fixed', align: 'center' }),
        legal: text(
          'a4',
          'Offer ends Sunday. Terms apply to every order, in store and online.',
          [90, 960, 900, 82],
          30,
          { boxMode: 'fixed' },
        ),
        tag: text('a5', 'Free delivery on every order over $50', [90, 60, 560, 41], 30, { boxMode: 'autoWidth' }),
      },
    }
    const e = await testEditor(ad)
    try {
      expect(
        frameWarnings(ck, e.core.session.design(), 'sq', bytes, { cache }).filter((w) => w.kind === 'overflow'),
      ).toEqual([])
      for (const [width, height] of [
        [300, 250],
        [320, 50],
      ] as const) {
        const id = e.core.addSize('sq', { width, height }) ?? ''
        const warnings = frameWarnings(ck, e.core.session.design(), id, bytes, { cache })
        expect(
          warnings.filter((w) => UNFIT.has(w.kind)),
          `${width}×${height}`,
        ).toEqual([])
      }
    } finally {
      e.end()
    }
  })
})

// ---------------------------------------------------------------------------
// 2. Moving layers in and out of turned groups
// ---------------------------------------------------------------------------
describe('a layer moved in or out of turned groups', () => {
  const COLOURS = { a: [224, 32, 32], b: [32, 80, 224], c: [16, 160, 80] } as const
  const hex = ([r, g, b]: readonly number[]) =>
    `#${[r, g, b]
      .map((v) => (v ?? 0).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()}FF`
  const rect = (
    parentId: string,
    link: string,
    index: string,
    x: number,
    y: number,
    w: number,
    h: number,
    colour: readonly number[],
    rotation = 0,
  ) => ({
    type: 'graphic',
    parentId,
    link,
    index,
    name: index,
    props: {
      x,
      y,
      width: w,
      height: h,
      rotation,
      shape: { kind: 'rect' },
      fills: [{ type: 'solid', color: hex(colour) }],
    },
  })
  const white = [{ type: 'solid', color: '#FFFFFFFF' }]
  const json = {
    meta: { designId: 'd', name: 'Turned' },
    pages: { p1: { name: 'Page', order: 'a0' } },
    frames: {
      sq: { pageId: 'p1', name: 'Square', width: 400, height: 400, x: 0, y: 0, fills: white, order: 'a0' },
      wide: { pageId: 'p1', name: 'Wide', width: 800, height: 400, x: 600, y: 0, fills: white, order: 'a1' },
    },
    nodes: {
      g: {
        type: 'group',
        parentId: 'sq',
        link: 'g',
        index: 'a0',
        name: 'G',
        props: { x: 60, y: 60, width: 260, height: 240, rotation: 30 },
      },
      a: rect('g', 'a', 'a0', 60, 60, 120, 70, COLOURS.a, 10),
      h: {
        type: 'group',
        parentId: 'g',
        link: 'h',
        index: 'a1',
        name: 'H',
        props: { x: 180, y: 160, width: 140, height: 140, rotation: 25 },
      },
      b: rect('h', 'b', 'a0', 180, 160, 140, 60, COLOURS.b, -15),
      c: rect('sq', 'c', 'a1', 40, 300, 90, 60, COLOURS.c, 5),
      'wide-g': {
        type: 'group',
        parentId: 'wide',
        link: 'g',
        index: 'a0',
        name: 'G',
        props: { x: 300, y: 60, width: 260, height: 240, rotation: -20 },
      },
      'wide-a': rect('wide-g', 'a', 'a0', 300, 60, 120, 70, COLOURS.a, 10),
      'wide-h': {
        type: 'group',
        parentId: 'wide-g',
        link: 'h',
        index: 'a1',
        name: 'H',
        props: { x: 420, y: 160, width: 140, height: 140, rotation: 25 },
      },
      'wide-b': rect('wide-h', 'b', 'a0', 420, 160, 140, 60, COLOURS.b, -15),
      'wide-c': rect('wide', 'c', 'a1', 40, 300, 90, 60, COLOURS.c, 5),
    },
  }
  type FrameId = keyof typeof json.frames
  const idIn = (frameId: FrameId, id: string) => (id === 'frame' ? frameId : frameId === 'sq' ? id : `wide-${id}`)
  const frameOf = (layer: string): FrameId => (layer.startsWith('wide-') ? 'wide' : 'sq')

  function marks(design: Design, frameId: string) {
    const { width, pixels } = renderDesign(ck, design, frameId, bytes, cache)
    return Object.fromEntries(
      Object.entries(COLOURS).map(([name, [r, g, b]]) => {
        let n = 0
        let sx = 0
        let sy = 0
        for (let i = 0; i < pixels.length; i += 4) {
          if (
            Math.abs((pixels[i] ?? 0) - r) < 8 &&
            Math.abs((pixels[i + 1] ?? 0) - g) < 8 &&
            Math.abs((pixels[i + 2] ?? 0) - b) < 8
          ) {
            const p = i / 4
            n++
            sx += p % width
            sy += Math.floor(p / width)
          }
        }
        return [name, { n, x: n ? sx / n : 0, y: n ? sy / n : 0 }]
      }),
    )
  }

  function differing(a: Design, b: Design, frameId: string) {
    const x = renderDesign(ck, a, frameId, bytes, cache).pixels
    const y = renderDesign(ck, b, frameId, bytes, cache).pixels
    let n = 0
    for (let i = 0; i < x.length; i += 4)
      if ([0, 1, 2].some((c) => Math.abs((x[i + c] ?? 0) - (y[i + c] ?? 0)) > 24)) n++
    return n / (x.length / 4)
  }

  function move(tab: ReturnType<typeof openSession>, store: DesignStore, id: string, parentId: string) {
    const from = readDesign(store).nodes[id]?.parentId
    tab.gesture(() => {
      tab.run('node.move', { id, parentId })
      tab.run('node.hug', { ids: [id, ...(from && readDesign(store).nodes[from] ? [from] : [])] })
    })
  }

  it('keeps pixels in place when moving out of / nested in / into turned groups, leaves linked frame intact, and undoes cleanly', () => {
    const parsed = parseDesign(json)
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    for (const [what, id, parentId] of [
      ['out of a turned group', 'a', 'frame'],
      ['out of a nested turned group', 'b', 'frame'],
      ['out of inner into outer', 'b', 'g'],
      ['into a nested turned group', 'c', 'h'],
    ] as const) {
      const store = openTestStore(parsed.design)
      const tab = openSession(store)
      tab.run('node.hug', { ids: ['b', 'a'] })
      tab.run('node.hug', { ids: ['wide-b', 'wide-a'] })
      for (const [frameId, other] of [
        ['sq', 'wide'],
        ['wide', 'sq'],
      ] as const) {
        const was = readDesign(store)
        const before = marks(was, frameId)
        move(tab, store, idIn(frameId, id), idIn(frameId, parentId))
        const now = readDesign(store)
        expect(now.nodes[idIn(frameId, id)]?.parentId).toBe(idIn(frameId, parentId))
        const after = marks(now, frameId)
        for (const name of Object.keys(COLOURS)) {
          const w = before[name]
          const n = after[name]
          if (!w || !n) throw new Error(name)
          expect(w.n).toBeGreaterThan(500)
          expect(Math.abs(n.n - w.n) / w.n, `${what} ${frameId} ${name}`).toBeLessThan(0.01)
          expect(Math.hypot(n.x - w.x, n.y - w.y), `${what} ${frameId} ${name}`).toBeLessThan(0.5)
        }
        expect(differing(was, now, frameId), `${what} ${frameId}`).toBeLessThan(0.002)
        for (const [layer, node] of Object.entries(was.nodes))
          if (frameOf(layer) === other) expect(now.nodes[layer], layer).toEqual(node)
      }
      tab.undo()
      expect(readDesign(store).nodes[idIn('wide', id)]?.parentId).not.toBe(idIn('wide', parentId))
      expect(readDesign(store).nodes[id]?.parentId).toBe(idIn('sq', parentId))
      tab.undo()
      expect(readDesign(store).nodes[id]?.parentId).not.toBe(idIn('sq', parentId))
    }
  })
})

// ---------------------------------------------------------------------------
// 3. Grouping and boxing layers inside an auto-layout flow (#233)
// ---------------------------------------------------------------------------
describe('wrapping layers in a flow (#233)', () => {
  const rect = (
    name: string,
    parentId: string,
    link: string,
    index: string,
    width: number,
    height: number,
    extra: Record<string, unknown> = {},
  ) => ({
    type: 'graphic',
    parentId,
    link,
    index,
    name,
    props: {
      x: 0,
      y: 0,
      width,
      height,
      shape: { kind: 'rect' },
      fills: [{ type: 'solid', color: '#2F6BFFFF' }],
      ...extra,
    },
  })
  const autoProps = {
    x: 40,
    y: 240,
    width: 560,
    height: 160,
    sizing: { width: 'fixed', height: 'hug' },
    layout: { direction: 'row', gap: 20, padding: { top: 20, right: 20, bottom: 20, left: 20 } },
  }
  const hugProps = {
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    sizing: { width: 'hug', height: 'hug' },
    layout: { direction: 'row', gap: 0, padding: { top: 30, right: 30, bottom: 30, left: 30 } },
  }
  const groupProps = { x: 0, y: 0, width: 80, height: 80 }
  const parsed = parseDesign({
    meta: { designId: 'd', name: 'Flow' },
    pages: { p1: { name: 'Page', order: 'a0' } },
    frames: {
      sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
      wide: { pageId: 'p1', name: 'Wide', width: 1920, height: 1080, x: 1280, y: 0, order: 'a1' },
    },
    nodes: {
      auto: { type: 'box', parentId: 'sq', link: 'auto', index: 'a0', name: 'Auto layout', props: autoProps },
      aFixed: rect('Flow fixed', 'auto', 'aFixed', 'a0', 120, 120),
      aFill: rect('Flow fill', 'auto', 'aFill', 'a1', 100, 120, { sizing: { width: 'fill', height: 'fixed' } }),
      aHug: { type: 'box', parentId: 'auto', link: 'aHug', index: 'a2', name: 'Flow hug', props: hugProps },
      aHugIn: rect('Hug inner', 'aHug', 'aHugIn', 'a0', 60, 60),
      aAbs: rect('Flow absolute', 'auto', 'aAbs', 'a3', 60, 60, { x: 520, y: 330, absolute: true }),
      aGroup: { type: 'group', parentId: 'auto', link: 'aGroup', index: 'a4', name: 'Flow group', props: groupProps },
      aGroupIn: rect('Group inner', 'aGroup', 'aGroupIn', 'a0', 80, 80),
      'wide-auto': {
        type: 'box',
        parentId: 'wide',
        link: 'auto',
        index: 'a0',
        name: 'Auto layout',
        props: { ...autoProps, width: 900 },
      },
      'wide-aFixed': rect('Flow fixed', 'wide-auto', 'aFixed', 'a0', 120, 120),
      'wide-aFill': rect('Flow fill', 'wide-auto', 'aFill', 'a1', 100, 120, {
        sizing: { width: 'fill', height: 'fixed' },
      }),
      'wide-aHug': { type: 'box', parentId: 'wide-auto', link: 'aHug', index: 'a2', name: 'Flow hug', props: hugProps },
      'wide-aHugIn': rect('Hug inner', 'wide-aHug', 'aHugIn', 'a0', 60, 60),
      'wide-aAbs': rect('Flow absolute', 'wide-auto', 'aAbs', 'a3', 60, 60, { x: 520, y: 330, absolute: false }),
      'wide-aGroup': {
        type: 'group',
        parentId: 'wide-auto',
        link: 'aGroup',
        index: 'a4',
        name: 'Flow group',
        props: groupProps,
      },
      'wide-aGroupIn': rect('Group inner', 'wide-aGroup', 'aGroupIn', 'a0', 80, 80),
    },
  })
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))

  type Box = { x: number; y: number; width: number; height: number }
  function drawn(design: Design, frameId: string): Record<string, Box> {
    const out: Record<string, Box> = {}
    const walk = (layers: SceneLayer[]) => {
      for (const l of layers) {
        out[l.id] = { x: l.props.x, y: l.props.y, width: l.props.width, height: l.props.height }
        walk(l.children)
      }
    }
    walk(render(design, frameId).layers)
    return out
  }

  it.each(['node.group', 'node.box'] as const)(
    '%s preserves every drawn box for fixed, fill, hug, absolute, and group children across both linked frames',
    (command) => {
      for (const id of ['aFixed', 'aFill', 'aHug', 'aAbs', 'aGroup']) {
        for (const [frameId, other] of [
          ['sq', 'wide'],
          ['wide', 'sq'],
        ] as const) {
          const store = openTestStore(parsed.design)
          const tab = openSession(store)
          const layer = frameId === 'sq' ? id : `wide-${id}`
          const was = readDesign(store)
          const before = drawn(was, frameId)
          const wrapper = tab.run(command, { ids: [layer], drawn: { [layer]: before[layer] as Box } })
          const now = readDesign(store)
          const after = drawn(now, frameId)
          for (const [shown, box] of Object.entries(before)) {
            const a = after[shown]
            expect(a, `${command} ${id} ${shown} in ${frameId}`).toBeDefined()
            for (const key of ['x', 'y', 'width', 'height'] as const)
              expect(Math.abs((a?.[key] ?? 0) - box[key]), `${command} ${id} ${shown}.${key}`).toBeLessThanOrEqual(0.5)
          }
          expect(drawn(now, other)).toEqual(drawn(was, other))
          for (const [kept, node] of Object.entries(was.nodes))
            if (kept.startsWith('wide-') === (other === 'wide')) expect(now.nodes[kept], kept).toEqual(node)
          expect(Boolean(now.nodes[wrapper]?.props.absolute)).toBe(id === 'aAbs' && frameId === 'sq')
          tab.undo()
          expect(readDesign(store).nodes[wrapper]).toBeUndefined()
        }
      }
    },
  )
})
