// Edit-panel target, Combine readiness parity, constraints, auto-layout wrap/limits undo atomicity, and view-only tab stripping.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Editor } from '@dazbee/editor'
import { type TestEditor, testEditor } from '@dazbee/editor/test-editor'
import { frameDesign, type Seeded } from '@dazbee/editor/test-matrix'
import type { AutoLayout, DesignInput } from '@dazbee/schema'

import {
  addedLimit,
  limitChoices,
  limitPatch,
  limitsApply,
  noLimits,
  offForCurved,
} from '@/components/editor/edit-panel/arrange/limits.ts'
import { ONLY_ACTS, panelOf, type Selected } from '@/components/editor/edit-panel/tabs/tabs.ts'

import { constraintPatch, constraintsShown, type Facts, kindOf, set, type Target } from './target.ts'
import { lineGapPatch, wrapApplies, wrapPatch } from './wrap.ts'

const PIXEL = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)
const BLUE = { type: 'solid' as const, color: '#2F6BFFFF' }
const PHOTO = { type: 'image' as const, assetId: 'photo-1' }
const ROW: AutoLayout = {
  direction: 'row',
  gap: 10,
  padding: { top: 0, right: 0, bottom: 0, left: 0 },
  justify: 'start',
  align: 'start',
}

const rect = (parentId: string, index: string, props: Record<string, unknown> = {}): Seeded =>
  ({
    type: 'graphic',
    parentId,
    index,
    name: 'Rect',
    props: { x: 0, y: 0, width: 80, height: 80, shape: { kind: 'rect' }, fills: [BLUE], ...props },
  }) as Seeded

const ONE = frameDesign({
  name: 'Layout & Target',
  nodes: {
    a: rect('sq', 'a0', { x: 100, y: 100 }),
    b: rect('sq', 'a1', { x: 200, y: 100 }),
    p1: rect('sq', 'a2', { x: 300, y: 100, fills: [BLUE, PHOTO] }),
    p2: rect('sq', 'a3', { x: 400, y: 100, fills: [BLUE, PHOTO] }),
    t: {
      type: 'text',
      parentId: 'sq',
      index: 'a4',
      name: 'Words',
      props: {
        x: 500,
        y: 100,
        width: 200,
        height: 60,
        text: 'Sale',
        boxMode: 'fixed',
        style: { fontFamily: 'Noto Sans', fontSize: 40, color: '#000000FF' },
      },
    },
    hugRow: {
      type: 'box',
      parentId: 'sq',
      index: 'a5',
      name: 'HugRow',
      props: { x: 0, y: 300, width: 10, height: 10, sizing: { width: 'hug', height: 'hug' }, layout: ROW },
    },
    ha: rect('hugRow', 'a0', { width: 200, height: 50 }),
    hb: rect('hugRow', 'a1', { width: 200, height: 50 }),
    hc: rect('hugRow', 'a2', { width: 200, height: 50 }),
    fixRow: {
      type: 'box',
      parentId: 'sq',
      index: 'a6',
      name: 'FixRow',
      props: { x: 0, y: 450, width: 420, height: 10, sizing: { width: 'fixed', height: 'hug' }, layout: ROW },
    },
    fa: rect('fixRow', 'a0', { width: 200, height: 50 }),
    fb: rect('fixRow', 'a1', { width: 200, height: 50 }),
    fc: rect('fixRow', 'a2', { width: 200, height: 50 }),
    limRow: {
      type: 'box',
      parentId: 'sq',
      index: 'a7',
      name: 'LimRow',
      props: {
        x: 0,
        y: 650,
        width: 600,
        height: 100,
        layout: { direction: 'row', gap: 0, padding: { top: 0, right: 0, bottom: 0, left: 0 } },
      },
    },
    fill: rect('limRow', 'a0', { width: 200, height: 50, sizing: { width: 'fill', height: 'fixed' } }),
    fixed: rect('limRow', 'a1', { width: 200, height: 50 }),
    kept: rect('limRow', 'a2', { width: 50, height: 50, absolute: true }),
    curvedCol: {
      type: 'box',
      parentId: 'sq',
      index: 'a8',
      name: 'CurvedCol',
      props: {
        x: 0,
        y: 800,
        width: 400,
        height: 200,
        layout: { direction: 'column', gap: 0, padding: { top: 0, right: 0, bottom: 0, left: 0 } },
      },
    },
    curved: {
      type: 'text',
      parentId: 'curvedCol',
      index: 'a0',
      name: 'Curved',
      props: {
        x: 0,
        y: 0,
        width: 300,
        height: 60,
        text: 'Badge',
        minWidth: 100,
        sizing: { width: 'fill', height: 'hug' },
        style: { fontFamily: 'Noto Sans', fontSize: 40, color: '#000000FF' },
        curve: { shape: 'arcUp', amount: 50 },
      },
    },
    grp: { type: 'group', parentId: 'sq', index: 'a9', name: 'Group', props: { x: 0, y: 950, width: 50, height: 50 } },
    inGrp: rect('grp', 'a0', { x: 0, y: 950, width: 50, height: 50 }),
  },
})

const DESIGN = {
  ...ONE,
  frames: {
    ...ONE.frames,
    apart: { pageId: 'p1', name: 'Apart', width: 500, height: 500, x: 0, y: 1300, order: 'a1' },
  },
  nodes: { ...ONE.nodes, c: { ...rect('apart', 'a0', { x: 100, y: 100 }), link: 'c' } },
} as DesignInput

function targetOf(ed: TestEditor, ids: string[]): Target {
  const design = ed.core.design()
  return {
    editor: ed.core as unknown as Editor,
    ids,
    props: ids.map((id) => ed.core.drawnPropsOf(id)) as Target['props'],
    types: ids.map((id) => design.nodes[id]?.type ?? ''),
    names: ids.map((id) => design.nodes[id]?.name ?? ''),
  }
}

describe('edit-panel target, constraints, wrap, limits & view-only tabs', () => {
  let ed: TestEditor
  beforeAll(async () => {
    ed = await testEditor(DESIGN, { sources: { assetBytes: () => Promise.resolve(PIXEL) } })
  })
  afterAll(() => ed.end())

  it('matches kindOf === shape (>=2) exactly against editor.actionReady(booleanUnion)', () => {
    const cases: [string[], boolean][] = [
      [['a', 'b'], true],
      [['p1', 'p2'], false],
      [['p1', 'a'], true],
      [['a', 't'], false],
      [['a'], false],
      [['a', 'b', 'c'], true],
    ]
    for (const [ids, expected] of cases) {
      ed.core.select(ids)
      const panelOffers = kindOf(targetOf(ed, ids)) === 'shape' && ids.length >= 2
      expect([panelOffers, ed.core.actionReady('booleanUnion')], ids.join(',')).toEqual([expected, expected])
    }
  })

  it('reads and patches constraints for free/absolute layers while hiding them for flow/group children', () => {
    const d = ed.core.design()
    expect(constraintsShown(targetOf(ed, ['a', 'kept']), d)).toEqual({ horizontal: 'left', vertical: 'top' })
    expect(constraintsShown(targetOf(ed, ['fill']), d)).toBeNull()
    expect(constraintsShown(targetOf(ed, ['inGrp']), d)).toBeNull()
    expect(
      constraintPatch({ constraints: { horizontal: 'right', vertical: 'bottom' } }, { horizontal: 'center' }),
    ).toEqual({
      constraints: { horizontal: 'center', vertical: 'bottom' },
    })
    expect(constraintPatch({}, { vertical: 'bottom' })).toEqual({
      constraints: { horizontal: 'left', vertical: 'bottom' },
    })
  })

  it('wraps hug and fixed auto-layout rows atomically in one undo step', () => {
    expect([wrapApplies(ROW), wrapApplies({ direction: 'grid' }), wrapApplies(undefined)]).toEqual([true, false, false])
    expect(lineGapPatch({ ...ROW, alignLines: 'space-between' }, 24)).toEqual({ lineGap: 24, alignLines: 'packed' })

    expect(set(targetOf(ed, ['hugRow']), (now) => wrapPatch(now, true))).toBe(true)
    expect(ed.core.drawnPropsOf('hugRow')).toMatchObject({ width: 620, height: 50 })
    ed.core.session.undo()
    expect(ed.core.design().nodes.hugRow?.props).toMatchObject({ sizing: { width: 'hug', height: 'hug' } })
    expect(ed.core.design().nodes.hugRow?.props).not.toHaveProperty('layout.wrap')

    set(targetOf(ed, ['fixRow']), (now) => wrapPatch(now, true))
    expect(ed.core.drawnPropsOf('fc')).toMatchObject({ x: 0, y: 510 })
    expect(ed.core.drawnPropsOf('fixRow')).toMatchObject({ width: 420, height: 110 })
    ed.core.session.undo()
  })

  it('applies and removes min/max size limits atomically and disables fill/limits for curved text', () => {
    const d = ed.core.design()
    expect([
      limitsApply(d, ['limRow']),
      limitsApply(d, ['fill', 'fixed']),
      limitsApply(d, ['a']),
      limitsApply(d, ['grp']),
    ]).toEqual([true, true, false, false])
    expect(limitPatch({ minWidth: 150 }, 'width', 'max', 100)).toEqual({ maxWidth: 100, minWidth: 100 })
    expect(limitChoices([{ maxWidth: 100 }, {}], 'width')).toEqual(['add-min', 'remove'])
    expect([...offForCurved(targetOf(ed, ['curved']).props)].sort()).toEqual(['add-max', 'add-min', 'fill', 'remove'])

    set(targetOf(ed, ['fill']), (now) => addedLimit(now, 'width', 'max'))
    expect(ed.core.design().nodes.fill?.props).toMatchObject({ maxWidth: 400 })
    set(targetOf(ed, ['fill']), (now) => limitPatch(now, 'width', 'max', 250))
    expect(ed.core.drawnPropsOf('fill')).toMatchObject({ width: 250 })
    set(targetOf(ed, ['fill']), () => noLimits('width'))
    expect(ed.core.design().nodes.fill?.props).not.toHaveProperty('maxWidth')
    ed.core.session.undo()
    expect(ed.core.design().nodes.fill?.props).toMatchObject({ maxWidth: 250 })
    ed.core.session.undo()
    ed.core.session.undo()
  })

  it('strips all action-only controls from edit-panel tabs in view-only mode', () => {
    const facts: Facts = {
      ownShape: null,
      inFlow: false,
      placed: false,
      lines: false,
      eachCorner: false,
      booleans: false,
      boxes: false,
      masks: false,
      sized: true,
      texts: true,
      anyText: true,
      shapesOrBoxes: false,
      videos: false,
      locked: ['t'],
    }
    const viewOnly: Selected = { kind: 'text', facts, several: true, viewOnly: true }
    const layout = panelOf(viewOnly)
    expect(layout.header).toEqual(['locked'])
    const allControls = [...layout.header, ...layout.switcherTabs.flatMap((t) => t.sections.flatMap((s) => s.controls))]
    expect(allControls.some((c) => ONLY_ACTS.has(c))).toBe(false)
  })
})
