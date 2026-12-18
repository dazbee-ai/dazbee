// Consolidated speed regression guards (extrusion CPU+PDF, 200-layer flow drag, 200-layer frame resize),
// run alone via `vitest.speed.config.js` so CanvasKit initializes once and nothing else competes for CPU.
import { afterAll, describe, expect, it } from 'vitest'

import { type TestEditor, testEditor } from '@dazbee/editor/test-editor'
import { renderPixels, renderVector, resourceCache, type Scene } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import type { Constraints, Design, DesignInput, Point } from '@dazbee/schema'

import { designWith, dragOnce as dragFlowOnce, MOVES, quantile, speedCases } from './flow-drag-speed.ts'
import { fixtureResources } from './pixels.ts'

const ck = await loadCanvasKit()
const bytes = fixtureResources()

// ---------------------------------------------------------------------------
// 1. Extrusion speed (CPU surface & PDF)
// ---------------------------------------------------------------------------
const EXTRUSION_MOST = 3
const EXTRUSION_DRAWS = 5
const EXTRUSION_SAMPLES = 7

function headline(round: number, extruded: boolean) {
  const text = `BIG SUMMER SALE ${String(round).padStart(4, '0')} OFF EVERYTHING NOW!`
  return {
    meta: { designId: 'speed', name: '3D speed' },
    pages: { p: { name: 'Page', order: 'a0' } },
    frames: {
      f: {
        pageId: 'p',
        name: 'F',
        width: 1080,
        height: 400,
        x: 0,
        y: 0,
        order: 'a0',
        fills: [{ type: 'solid', color: '#F4F1EAFF' }],
      },
    },
    nodes: {
      t: {
        type: 'text',
        parentId: 'f',
        link: 't',
        index: 'a0',
        name: 'Headline',
        props: {
          x: 40,
          y: 40,
          width: 1000,
          height: 300,
          boxMode: 'autoHeight',
          text,
          style: { fontFamily: 'Noto Sans', fontWeight: 800, fontSize: 72, color: '#E53935FF' },
          ...(extruded ? { extrusion: { depth: 15, angle: 45 } } : {}),
        },
      },
    },
  }
}

function timedExtrusion(draw: (json: object) => void) {
  const ms: Record<'plain' | 'extruded', number[]> = { plain: [], extruded: [] }
  for (let round = 0; round < 2; round++) for (const extruded of [false, true]) draw(headline(-1 - round, extruded))
  for (let sample = 0; sample < EXTRUSION_SAMPLES; sample++)
    for (const kind of ['plain', 'extruded'] as const) {
      const start = process.cpuUsage()
      for (let i = 0; i < EXTRUSION_DRAWS; i++) draw(headline(sample * EXTRUSION_DRAWS + i, kind === 'extruded'))
      const used = process.cpuUsage(start)
      ms[kind].push((used.user + used.system) / 1000 / EXTRUSION_DRAWS)
    }
  return { plain: quantile(ms.plain, 0.5), extruded: quantile(ms.extruded, 0.5) }
}

describe('an extrusion', () => {
  const cache = resourceCache(ck)
  afterAll(() => cache.delete())

  it.each([
    ['on the CPU surface', (json: object) => renderPixels(ck, json, 'f', bytes, cache, 1)],
    ['into a PDF', (json: object) => renderVector(ck, json, 'f', bytes, 'pdf', cache)],
  ] as const)('draws a 40-character headline with its sides %s in at most 3× its time without them', (where, draw) => {
    expect(headline(0, true).nodes.t.props.text).toHaveLength(40)
    const { plain, extruded } = timedExtrusion(draw)
    const said = `${where}: plain ${plain.toFixed(1)} ms, 3D ${extruded.toFixed(1)} ms (${(extruded / plain).toFixed(2)}×)`
    expect(extruded, said).toBeLessThanOrEqual(EXTRUSION_MOST * plain)
  })
})

// ---------------------------------------------------------------------------
// 2. Flow drag speed (200 layers beside 10 × 100-layer frames)
// ---------------------------------------------------------------------------
const FLOW_BUDGET_MS = 16
const DRAGS = 3

describe('the flow drag', () => {
  it.each(speedCases().map((c) => [c.name, c] as const))(
    'moves in %s in under 16 ms: the median of 3 drags’ 95th-percentile move',
    async (_, c) => {
      const e = await testEditor(c.design)
      try {
        dragFlowOnce(e, c)
        dragFlowOnce(e, c)
        const drags = Array.from({ length: DRAGS }, () => dragFlowOnce(e, c))
        const p95s = drags.map(({ input, redraw }) =>
          quantile(
            input.map((ms, i) => ms + (redraw[i] ?? 0)),
            0.95,
          ),
        )
        const inputs = drags.flatMap(({ input }) => input)
        const said = `${c.name}: each drag's 95th-percentile move ${p95s.map((ms) => ms.toFixed(1)).join(', ')} ms; input p50 ${quantile(inputs, 0.5).toFixed(2)} ms`
        expect(quantile(p95s, 0.5), said).toBeLessThan(FLOW_BUDGET_MS)
      } finally {
        e.end()
      }
    },
    120_000,
  )
})

// ---------------------------------------------------------------------------
// 3. Frame resize speed (writing only changed layers, rebuilding one scene)
// ---------------------------------------------------------------------------
type BoxKey = 'x' | 'y' | 'width' | 'height'
interface ResizeCase {
  name: string
  design: DesignInput
  moving: number
  ruled: readonly BoxKey[]
}

const RESIZE_CEILING_MS = 50
const RESIZE_DRAGS = 5
const DRAGGED = 20
const PAST_SLOP = 4
const ALL_SIDES: readonly BoxKey[] = ['x', 'y', 'width', 'height']
const CENTRED: Constraints = { horizontal: 'center', vertical: 'center' }
const LEFT_TOP: Constraints = { horizontal: 'left', vertical: 'top' }

function resizeCases(): ResizeCase[] {
  return [
    { name: '200 rects centred', design: designWith(rects(200, CENTRED)), moving: 200, ruled: ALL_SIDES },
    { name: '200 rects left and top', design: designWith(rects(200, LEFT_TOP)), moving: 0, ruled: ALL_SIDES },
    { name: '50 texts left and right', design: designWith(texts(50)), moving: 50, ruled: ['x', 'y', 'width'] },
  ]
}

function dragResizeOnce(e: TestEditor, c: ResizeCase) {
  e.core.redraw()
  const press = e.core.stagePoint(1080, 540, 'F')
  pointer(e, 'pointermove', press)
  pointer(e, 'pointerdown', press)
  const from = { x: press.x - PAST_SLOP, y: press.y }
  pointer(e, 'pointermove', from)
  e.core.redraw()
  const drag = { ms: [] as number[], written: [] as number[], changed: [] as number[], rebuilt: [] as number[] }
  for (let k = 1; k <= MOVES; k++) {
    const at = { x: from.x - (DRAGGED * k) / MOVES, y: from.y }
    const before = boxesOf(e.core.session.design(), c.ruled)
    const scenes = scenesNow(e)
    const work = e.modules.frameResize.work()
    const t0 = performance.now()
    pointer(e, 'pointermove', at)
    e.core.redraw()
    drag.ms.push(performance.now() - t0)
    drag.written.push(e.modules.frameResize.work().written - work.written)
    const now = boxesOf(e.core.session.design(), c.ruled)
    drag.changed.push([...now].filter(([id, box]) => before.get(id) !== box).length)
    const after = scenesNow(e)
    drag.rebuilt.push([...after].filter(([id, scene]) => scenes.get(id) !== scene).length)
  }
  pointer(e, 'pointerup', { x: from.x - DRAGGED, y: from.y })
  e.core.redraw()
  e.press('undo')
  e.core.redraw()
  return drag
}

function scenesNow(e: TestEditor): Map<string, Scene> {
  return new Map(e.modules.view.frames().map((frame) => [frame.id, e.modules.scenes.scene(frame)]))
}

function boxesOf(design: Design, keys: readonly BoxKey[]): Map<string, string> {
  const boxes = new Map<string, string>()
  for (const [id, layer] of Object.entries(design.nodes))
    if (layer.parentId === 'F') boxes.set(id, keys.map((key) => layer.props[key]).join(' '))
  return boxes
}

function rects(n: number, constraints: Constraints): Record<string, object> {
  const nodes: Record<string, object> = {}
  for (let i = 0; i < n; i++)
    nodes[`i${i}`] = {
      type: 'graphic',
      parentId: 'F',
      index: `a${String(i).padStart(4, '0')}`,
      link: `i${i}`,
      name: `Rect ${i}`,
      props: {
        x: 40 + (i % 20) * 50,
        y: 40 + Math.floor(i / 20) * 50,
        width: 40,
        height: 40,
        shape: { kind: 'rect' },
        fills: [{ type: 'solid', color: '#3366FFFF' }],
        constraints,
      },
    }
  return nodes
}

function texts(n: number): Record<string, object> {
  const nodes: Record<string, object> = {}
  for (let i = 0; i < n; i++)
    nodes[`t${i}`] = {
      type: 'text',
      parentId: 'F',
      index: `a${String(i).padStart(4, '0')}`,
      link: `t${i}`,
      name: `Text ${i}`,
      props: {
        x: 40,
        y: 20 * i,
        width: 1000,
        height: 18,
        boxMode: 'autoHeight',
        text: `Line ${i}: every hat and every scarf in the summer sale, half price until Sunday`,
        style: { fontFamily: 'Noto Sans', fontSize: 14, color: '#000000FF' },
        constraints: { horizontal: 'leftRight', vertical: 'top' },
      },
    }
  return nodes
}

function pointer(e: TestEditor, type: 'pointermove' | 'pointerdown' | 'pointerup', at: Point) {
  e.core.input.pointer({
    type,
    at,
    button: 0,
    detail: 0,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    pointerType: 'mouse',
  })
}

describe('the frame resize', () => {
  it.each(resizeCases().map((c) => [c.name, c] as const))(
    'resizes a frame of %s writing only what changed, rebuilding one scene, each move under 50 ms',
    async (_, c) => {
      const e = await testEditor(c.design)
      try {
        e.core.pickFrame('F')
        dragResizeOnce(e, c)
        const drags = Array.from({ length: RESIZE_DRAGS }, () => dragResizeOnce(e, c))
        for (const drag of drags) {
          expect(drag.changed).toEqual(drag.ms.map(() => c.moving))
          expect(drag.written).toEqual(drag.changed)
          expect(drag.rebuilt).toEqual(drag.ms.map(() => 1))
        }
        const p95s = drags.map(({ ms }) => quantile(ms, 0.95))
        const all = drags.flatMap(({ ms }) => ms)
        const said = `${c.name}: each drag's 95th-percentile move ${p95s.map((ms) => ms.toFixed(1)).join(', ')} ms; move p50 ${quantile(all, 0.5).toFixed(2)} ms`
        expect(quantile(p95s, 0.5), said).toBeLessThan(RESIZE_CEILING_MS)
      } finally {
        e.end()
      }
    },
    120_000,
  )
})
