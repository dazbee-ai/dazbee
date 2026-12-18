import { describe, expect, it } from 'vitest'

import { LEFT_TOP } from '@dazbee/doc'
import type { Constraints, Design, DesignInput, Shape } from '@dazbee/schema'

import { pageFrames } from './canvas/frames.ts'
import { editorLayerEdits, type LayerEditsDeps } from './layer-edits.ts'
import { sessionOf, testBoxes } from './layers/test-boxes.ts'
import { editorSelection } from './selection.ts'
import { stepOf } from './shortcuts.ts'
import { COPIES, everyCopy, FLOW } from './test-actions.ts'
import { testEditor } from './test-editor.ts'

const STYLE = { fontFamily: 'Noto Sans', fontSize: 20, color: '#000000FF' }
const rect = (parentId: string, index: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  type: 'graphic' as const,
  parentId,
  index,
  name: 'Rect',
  props: { x, y, width: 30, height: 40, shape: { kind: 'rect' as const }, fills: [], ...extra },
})
const SQUARE_LAYERS: DesignInput['nodes'] = {
  pair: {
    type: 'group',
    parentId: 'sq',
    link: 'pair',
    index: 'a0',
    name: 'Pair',
    props: { x: 100, y: 100, width: 230, height: 140 },
  },
  dot: { ...rect('pair', 'a0', 100, 100), link: 'dot' },
  tag: { ...rect('pair', 'a1', 300, 200), link: 'tag' },
  box: {
    ...rect('sq', 'a1', 500, 500, { fills: [{ type: 'solid', color: '#FF0000FF' }] }),
    link: 'box',
    bindings: { fill: 'brand:primary' },
  },
  words: {
    type: 'text',
    parentId: 'sq',
    link: 'words',
    index: 'a2',
    name: 'Words',
    props: { x: 0, y: 700, width: 200, height: 40, text: 'Hello', boxMode: 'fixed', style: STYLE },
  },
  holder: {
    type: 'box',
    parentId: 'sq',
    link: 'holder',
    index: 'a3',
    name: 'Holder',
    props: { x: 700, y: 100, width: 300, height: 300 },
  },
}
const DESIGN: DesignInput = {
  meta: { designId: 'd', name: 'D' },
  pages: { p1: { name: 'One', order: 'a0' } },
  frames: {
    sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
    wide: { pageId: 'p1', name: 'Wide', width: 1200, height: 628, x: 1280, y: 0, order: 'a1' },
  },
  nodes: {
    ...SQUARE_LAYERS,
    ...Object.fromEntries(
      Object.entries(SQUARE_LAYERS).map(([id, node]) => [
        `wide-${id}`,
        { ...node, parentId: node.parentId === 'sq' ? 'wide' : `wide-${node.parentId}` },
      ]),
    ),
  },
}

function harness(design = DESIGN) {
  const session = sessionOf(design)
  const log: string[] = []
  const frames = pageFrames(session.design(), 'p1').frames
  const selection = editorSelection({ drawn: () => session.design(), frames: () => frames, changed: () => {} })
  const boxes = testBoxes(session, selection, frames)
  const done = new AbortController()
  const deps: LayerEditsDeps = {
    session,
    selection,
    boxes,
    resources: {
      loadFamilies: (families) => {
        log.push(`load ${families.join(',')}`)
        return families.map(() => Promise.resolve())
      },
    },
    typing: {
      fitText: (id) => log.push(`fit ${id}`),
      selectedText: () => null,
      styleRange: () => {},
    },
    signal: done.signal,
  }
  const edits = editorLayerEdits(deps)
  const props = (id: string) => session.design().nodes[id]?.props
  const copies = () => Object.entries(session.design().nodes).filter(([id]) => id.startsWith('wide-'))
  const snapshot = () => JSON.parse(JSON.stringify(session.design())) as Design
  const drawnOf = (id: string) => boxes.drawnRect(frames[0] as (typeof frames)[number], id)
  const alike = (before: Design) => boxes.drawnAlike('sq', before, session.design())
  return { edits, session, selection, log, props, copies, snapshot, drawnOf, alike, destroy: () => done.abort() }
}

describe('editorLayerEdits', () => {
  describe('moveLayer', () => {
    it('moves layers into boxes, preserves drawn positions out of turned flow groups, and freezes emptied hug boxes', () => {
      const { edits, session } = harness()
      expect(edits.moveLayer('tag', 'holder')).toBe(true)
      expect(session.design().nodes.tag?.parentId).toBe('holder')
      expect(session.design().nodes.pair?.props).toMatchObject({ x: 100, y: 100, width: 30, height: 40 })
      session.undo()
      expect(session.design().nodes.tag?.parentId).toBe('pair')

      const flow = harness(FLOW)
      flow.session.run('node.group', { ids: ['a', 'b'], id: 'pair', name: 'Pair' })
      flow.session.run('node.move', { id: 'pair', parentId: 'flow', before: 'fixed' })
      flow.session.run('node.update', { ids: ['pair'], patch: { rotation: 90 } })
      const wasB = flow.drawnOf('b')
      expect(flow.edits.moveLayer('b', 'sq')).toBe(true)
      expect(flow.drawnOf('b')).toEqual(wasB)
      expect(flow.props('b')?.rotation).toBe(90)

      const wasHug = flow.drawnOf('hugging')
      expect(flow.edits.moveLayer('inHug', 'sq')).toBe(true)
      expect(flow.drawnOf('hugging')).toEqual(wasHug)
      flow.session.undo()
      flow.session.redo()
      expect(flow.drawnOf('hugging')).toEqual(wasHug)
    })

    it('refuses invalid moves into self or across frames without creating undo steps', () => {
      const { edits, session, snapshot } = harness()
      const before = snapshot()
      expect(edits.moveLayer('pair', 'dot')).toBe(false)
      expect(edits.moveLayer('box', 'wide')).toBe(false)
      expect(edits.moveLayer('dot', 'wide-holder')).toBe(false)
      expect(session.design()).toEqual(before)
      expect(session.canUndo()).toBe(false)
    })
  })

  describe('setProps & setSizing', () => {
    it('updates groups, unbinds manual fills, refits text, skips locked layers, and skips no-op patches', () => {
      const { edits, session, props, copies, log } = harness()
      const beforeCopies = copies()
      expect(edits.setProps(['pair'], () => ({ x: 120 }))).toBe(true)
      expect([props('pair')?.x, props('dot')?.x, props('tag')?.x]).toEqual([120, 120, 320])
      expect(copies()).toEqual(beforeCopies)

      session.run('node.lock', { ids: ['dot'], lock: { move: true } })
      expect(edits.setProps(['dot', 'wide-dot'], () => ({ y: 150, opacity: 0.5 }))).toBe(false)
      expect(props('dot')).toMatchObject({ y: 100, opacity: 0.5 })
      expect(props('wide-dot')).toMatchObject({ y: 150, opacity: 0.5 })

      edits.setProps(['box'], () => ({ fills: [{ type: 'solid', color: '#00FF00FF' }] }))
      expect(session.design().nodes.box?.bindings?.fill).toBeUndefined()
      expect(session.design().nodes['wide-box']?.bindings?.fill).toBe('brand:primary')
      session.undo()
      expect(session.design().nodes.box?.bindings?.fill).toBe('brand:primary')

      edits.setProps(['words'], () => ({ style: { ...STYLE, fontSize: 30 } }))
      expect(log).toEqual(['fit words'])

      const beforeUndoCount = session.changes()
      edits.setProps(['dot'], (_id, now) => ({ x: now.x }))
      expect(session.changes()).toBe(beforeUndoCount)
    })

    it('preserves drawn geometry for absolute positioning, fixed sizing, and fill-inside-hug transitions', () => {
      const { edits, session, props, drawnOf, snapshot, alike } = harness(FLOW)
      const wasFill = drawnOf('filling')
      expect(edits.setProps(['filling'], () => ({ absolute: true }))).toBe(true)
      expect(drawnOf('filling')).toEqual(wasFill)
      session.undo()
      expect(session.design().nodes.filling?.props.absolute).toBeUndefined()

      const before = snapshot()
      expect(edits.setProps(['hugging'], () => ({ sizing: { width: 'fixed', height: 'hug' } }))).toBe(true)
      expect(alike(before)).toBe(true)
      session.undo()

      const hugBox = drawnOf('hugging')
      expect(edits.setSizing(['inHug'], { width: 'fill' })).toBe(true)
      expect(props('hugging')?.sizing).toEqual({ width: 'fixed', height: 'hug' })
      expect(drawnOf('hugging')).toEqual(hugBox)
      session.undo()
      expect(props('hugging')?.sizing).toEqual({ width: 'hug', height: 'hug' })
    })

    it('writes across linked copies in one undo step and restores each copy’s own value', async () => {
      const { core, press, end } = await testEditor(COPIES)
      try {
        const sizes = () =>
          everyCopy('headline').map(
            (id) => (core.design().nodes[id]?.props as { style: { fontSize: number } }).style.fontSize,
          )
        core.select(['headline'])
        press('selectLinkedCopies')
        expect(
          core.setProps(core.selection(), (_, now) => ({ style: { ...(now.style as object), fontSize: 90 } })),
        ).toBe(true)
        expect(sizes()).toEqual([90, 90, 90])
        press('undo')
        expect(sizes()).toEqual([110, 110, 72])
      } finally {
        end()
      }
    })

    it('applies box resize constraints and constraint patches respecting locks and undo', async () => {
      const boxDesign: DesignInput = {
        meta: { designId: 'd', name: 'D' },
        pages: { p1: { name: 'One', order: 'a0' } },
        frames: { F: { pageId: 'p1', name: 'F', width: 800, height: 600, x: 0, y: 0, order: 'a0' } },
        nodes: {
          card: {
            type: 'box',
            parentId: 'F',
            link: 'card',
            index: 'a0',
            name: 'Card',
            props: { x: 100, y: 50, width: 200, height: 150 },
          },
          plain: { ...rect('card', 'a0', 110, 60), link: 'plain' },
          right: {
            ...rect('card', 'a1', 270, 60, { constraints: { horizontal: 'right', vertical: 'bottom' } }),
            link: 'right',
          },
          pinned: {
            ...rect('card', 'a2', 270, 120, { constraints: { horizontal: 'right', vertical: 'top' } }),
            link: 'pinned',
            lock: { move: true },
          },
        },
      }
      const { core, end } = await testEditor(boxDesign)
      try {
        const place = (id: string) => {
          const p = core.design().nodes[id]?.props
          return p && [p.x, p.y]
        }
        expect(core.setProps(['card'], () => ({ width: 240 }))).toBe(true)
        expect([place('right'), place('plain'), place('pinned')]).toEqual([
          [310, 60],
          [110, 60],
          [270, 120],
        ])
        core.session.undo()
        expect(place('right')).toEqual([270, 60])

        const pick =
          (change: Partial<Constraints>) =>
          (_id: string, now: Readonly<Record<string, unknown>>): Record<string, unknown> => ({
            constraints: { ...((now.constraints as Constraints | undefined) ?? LEFT_TOP), ...change },
          })
        expect(core.setProps(['right', 'plain'], pick({ horizontal: 'center' }))).toBe(true)
        expect(core.design().nodes.right?.props.constraints).toEqual({ horizontal: 'center', vertical: 'bottom' })
        expect(core.design().nodes.plain?.props.constraints).toEqual({ horizontal: 'center', vertical: 'top' })
        expect(core.setProps(['pinned'], pick({ vertical: 'center' }))).toBe(false)
      } finally {
        end()
      }
    })
  })

  describe('renameLayer, setLocked, setHidden, setRadius & setFont', () => {
    it('renames, locks, hides, and loads/unbinds fonts cancelling cleanly on destroy', async () => {
      const { edits, session, selection, props, copies, log, destroy } = harness()
      const beforeCopies = copies()
      expect(edits.renameLayer('dot', 'Spot')).toBe(true)
      expect(edits.setLocked(['dot'], true)).toBe(true)
      expect(session.undoName()).toBe(stepOf('lock'))
      expect(edits.setHidden(['tag'], true)).toBe(true)
      expect(session.undoName()).toBe('hide')
      expect(copies()).toEqual(beforeCopies)

      session.run('node.bind', { ids: ['words'], property: 'fontFamily', ref: 'brand:heading', value: 'Noto Sans' })
      selection.select(['words'], 'sq')
      await edits.setFont('Inter', 700)
      expect(props('words')).toMatchObject({ style: { fontFamily: 'Inter', fontWeight: 700 } })
      expect(session.design().nodes.words?.bindings).toBeUndefined()
      expect(log).toEqual(['load Inter', 'fit words'])
      session.undo()
      expect(session.design().nodes.words?.bindings).toEqual({ fontFamily: 'brand:heading' })

      const setting = edits.setFont('Roboto')
      destroy()
      await setting
      expect(props('words')).toMatchObject({ style: { fontFamily: 'Noto Sans' } })
    })

    it('sets uniform and per-corner radii respecting style locks and single-step undo', async () => {
      const shape = (link: string, index: string, x: number, kind: Shape) => ({
        type: 'graphic' as const,
        parentId: 'sq',
        link,
        index,
        name: kind.kind,
        props: { x, y: 100, width: 120, height: 80, shape: kind, fills: [] },
      })
      const rounded: DesignInput = {
        ...DESIGN,
        nodes: {
          box: {
            type: 'box',
            parentId: 'sq',
            link: 'box',
            index: 'a0',
            name: 'Box',
            props: { x: 0, y: 300, width: 200, height: 120, cornerRadius: [8, 8, 8, 8] },
          },
          rect: shape('rect', 'a1', 0, { kind: 'rect', cornerRadius: 4 }),
          poly: shape('poly', 'a2', 200, { kind: 'polygon', sides: 6, cornerRadius: 0 }),
          star: {
            ...shape('star', 'a3', 400, { kind: 'star', points: 5, innerRadius: 0.4, cornerRadius: 0 }),
            lock: { move: false, resize: false, content: false, style: true, delete: false },
          },
          dot: shape('dot', 'a4', 600, { kind: 'ellipse' }),
        },
      }
      const { core, press, end } = await testEditor(rounded)
      try {
        const before = core.design()
        expect(core.setRadius(['box', 'rect', 'poly', 'dot'], () => 12.5)).toBe(true)
        expect(core.design().nodes.box?.props).toMatchObject({ cornerRadius: 12.5 })
        expect(core.design().nodes.rect?.props).toMatchObject({ shape: { kind: 'rect', cornerRadius: 12.5 } })
        expect(core.design().nodes.dot).toEqual(before.nodes.dot)
        press('undo')
        expect(core.design()).toEqual(before)

        expect(core.setRadius(['box', 'rect'], (r) => r + 250, 1)).toBe(true)
        expect(core.design().nodes.box?.props).toMatchObject({ cornerRadius: [8, 258, 8, 8] })
        expect(core.design().nodes.rect?.props).toMatchObject({
          shape: { kind: 'rect', cornerRadius: 4, corners: [4, 254, 4, 4] },
        })
        expect(core.setRadius(['star', 'poly'], () => 20)).toBe(false)
        expect(core.design().nodes.star?.props).toMatchObject({ shape: { cornerRadius: 0 } })
        expect(core.design().nodes.poly?.props).toMatchObject({ shape: { cornerRadius: 20 } })
      } finally {
        end()
      }
    })
  })
})
