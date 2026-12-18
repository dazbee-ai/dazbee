import { describe, expect, it } from 'vitest'

import type { Design, DesignInput } from '@dazbee/schema'

import { type Frame, pageFrames } from '../canvas/frames.ts'
import { editorSelection, idsOf } from '../selection.ts'
import { harness } from '../test-actions.ts'
import { editorDuplicate } from './duplicate.ts'
import { hug } from './hug.ts'
import { sessionOf, testBoxes } from './test-boxes.ts'
import { centreOf } from './transform.ts'

describe('masks', () => {
  const rect = (
    parentId: string,
    index: string,
    extra: Record<string, unknown> = {},
    link = `${parentId}${index}`,
  ) => ({
    type: 'graphic' as const,
    parentId,
    index,
    link,
    name: `Rect ${index}`,
    props: { x: 100, y: 100, width: 200, height: 200, shape: { kind: 'rect' as const }, ...extra },
  })
  const group = (parentId: string, index: string, name: string, extra: Record<string, unknown> = {}) => ({
    type: 'group' as const,
    parentId,
    index,
    link: `${parentId}${index}`,
    name,
    props: { x: 100, y: 100, width: 200, height: 200, ...extra },
  })
  const mask = { mask: 'alpha' as const }
  const text = (parentId: string, index: string) => ({
    type: 'text' as const,
    parentId,
    index,
    link: `${parentId}${index}`,
    name: 'Slow pour Saturdays',
    props: {
      x: 60,
      y: 40,
      width: 600,
      height: 60,
      text: 'Slow pour Saturdays',
      style: { fontFamily: 'Noto Sans', fontSize: 48, color: '#111111FF' },
    },
  })

  /**
   * The cards' page: a square frame holding, bottom to top, a photo, an ellipse, a second photo and a
   * headline, then a Row box holding two layers; a wide frame linked to it holds copies of the first
   * four; a second page holds a frame of its own.
   */
  const CARDS: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: {
      sq: { pageId: 'p1', name: 'Feed square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
      wide: { pageId: 'p1', name: 'Wide', width: 1200, height: 628, x: 1280, y: 0, order: 'a1' },
    },
    nodes: {
      pourOver: rect('sq', 'a0', {}, 'pourOver'),
      ellipse: { ...rect('sq', 'a1', { shape: { kind: 'ellipse' } }, 'ellipse'), name: 'Ellipse' },
      pouring: rect('sq', 'a2', {}, 'pouring'),
      title: { ...text('sq', 'a3'), link: 'title' },
      row: {
        type: 'box',
        parentId: 'sq',
        index: 'a4',
        link: 'row',
        name: 'Menu card',
        props: { x: 100, y: 600, width: 400, height: 200, layout: { direction: 'row' } },
      },
      inRow: rect('row', 'a0'),
      inRow2: rect('row', 'a1'),
      'wide-pourOver': rect('wide', 'a0', {}, 'pourOver'),
      'wide-ellipse': rect('wide', 'a1', { shape: { kind: 'ellipse' } }, 'ellipse'),
      'wide-pouring': rect('wide', 'a2', {}, 'pouring'),
      'wide-title': { ...text('wide', 'a3'), link: 'title' },
    },
  }

  /**
   * The release cards' page: in the square, a layer, then a Mask group named Logo holding a layer
   * below its mask, the mask, the layer it masks and one added above, then a top layer; a group with
   * two masks; a loose mask with a layer above; and a Row box holding a Mask group. The wide frame
   * holds a Mask group too.
   */
  const RELEASE: DesignInput = {
    ...CARDS,
    nodes: {
      base: rect('sq', 'a0'),
      logo: group('sq', 'a1', 'Logo'),
      below: rect('logo', 'a0'),
      mm: rect('logo', 'a1', mask),
      mp: rect('logo', 'a2'),
      extra: rect('logo', 'a3'),
      top: rect('sq', 'a2'),
      twice: group('sq', 'a3', 'Two masks'),
      tm1: rect('twice', 'a0', mask),
      tm2: rect('twice', 'a1', mask),
      tp: rect('twice', 'a2'),
      loose: rect('sq', 'a4', mask),
      overLoose: rect('sq', 'a5'),
      row: { ...CARDS.nodes.row, index: 'a6' } as NonNullable<DesignInput['nodes']>[string],
      rowGroup: group('row', 'a0', 'Mask group'),
      sm: rect('rowGroup', 'a0', mask),
      sp: rect('rowGroup', 'a1'),
      wideGroup: group('wide', 'a0', 'Mask group'),
      wm: rect('wideGroup', 'a0', mask),
      wp: rect('wideGroup', 'a1'),
    },
  }

  /** The square's own layers, bottom to top, and the layers of one parent. */
  const kids = (h: ReturnType<typeof harness>, parentId = 'sq') =>
    Object.entries(h.session.design().nodes)
      .filter(([, node]) => node.parentId === parentId)
      .sort(([, a], [, b]) => (a.index < b.index ? -1 : 1))
      .map(([id]) => id)
  const masked = (h: ReturnType<typeof harness>, id: string) => h.session.design().nodes[id]?.props.mask

  describe('maskPart', () => {
    describe('Use as mask', () => {
      it('U1: wraps one layer and the shown layer directly above it in a Mask group, the layer the mask, the group selected, nothing else changing', () => {
        const h = harness(false, CARDS)
        const before = JSON.parse(JSON.stringify(h.session.design()))
        h.selection.select(['ellipse'], h.frame.id)
        expect(h.actions.maskState()).toEqual({ item: 'use', why: null })
        h.actions.perform('mask')
        const [made = ''] = idsOf(h.selection.current())
        const node = h.session.design().nodes[made]
        expect(node?.type).toBe('group')
        expect(node?.name).toBe('Groupe de masque')
        expect(kids(h, made)).toEqual(['ellipse', 'pouring'])
        expect(masked(h, 'ellipse')).toBe('alpha')
        expect(masked(h, 'pouring')).toBeUndefined()
        expect(kids(h)).toEqual(['pourOver', made, 'title', 'row'])
        h.session.undo()
        expect(h.session.design()).toEqual(before)
      })

      it('U6, K3: is greyed for a layer in a Row box, and its key does nothing', () => {
        const h = harness(false, CARDS)
        const before = JSON.parse(JSON.stringify(h.session.design()))
        h.selection.select(['inRow'], h.frame.id)
        expect(h.actions.maskState()).toEqual({ item: 'use', why: 'inAutoLayout' })
        expect(h.actions.perform('mask')).toBe(true)
        expect(h.session.design()).toEqual(before)
        expect(h.session.canUndo()).toBe(false)
      })
    })

    describe('Release mask', () => {
      it('K2: right after Use as mask, the key again releases the new group, back to how it was', () => {
        const h = harness(false, CARDS)
        h.selection.select(['ellipse'], h.frame.id)
        h.actions.perform('mask')
        expect(h.actions.maskState()).toEqual({ item: 'release', why: null })
        h.actions.perform('mask')
        expect(kids(h)).toEqual(['pourOver', 'ellipse', 'pouring', 'title', 'row'])
        expect(masked(h, 'ellipse')).toBeUndefined()
        expect(idsOf(h.selection.current())).toEqual(['ellipse', 'pouring'])
      })

      it('R5: turns off only the mask of a Mask group in a Row box, the group staying', () => {
        const h = harness(false, RELEASE)
        h.selection.select(['rowGroup'], h.frame.id)
        expect(h.actions.maskState()).toEqual({ item: 'release', why: null })
        h.actions.perform('mask')
        expect(masked(h, 'sm')).toBeUndefined()
        expect(h.session.design().nodes.rowGroup?.type).toBe('group')
        expect(idsOf(h.selection.current())).toEqual(['sm'])
      })

      it('R10: undoes in one step, back to the Mask group', () => {
        const h = harness(false, RELEASE)
        const before = JSON.parse(JSON.stringify(h.session.design()))
        h.selection.select(['logo'], h.frame.id)
        h.actions.perform('mask')
        h.session.undo()
        expect(h.session.design()).toEqual(before)
        h.session.redo()
        expect(h.session.design().nodes.logo).toBeUndefined()
      })
    })
  })

  describe('runMaskPart', () => {
    it('releases nested Mask groups both, each the way its own mask says', () => {
      const h = harness(false, CARDS)
      const inner = h.session.run('node.group', { ids: ['pouring', 'title'] })
      h.session.run('node.mask', { ids: ['pouring'], mask: 'alpha' })
      const outer = h.session.run('node.group', { ids: ['ellipse', inner] })
      h.session.run('node.mask', { ids: ['ellipse'], mask: 'alpha' })
      h.selection.select(['title', 'ellipse'], h.frame.id)
      expect(h.actions.maskState()).toEqual({ item: 'release', why: null })
      h.actions.perform('mask')
      expect(h.session.design().nodes[inner]).toBeUndefined()
      expect(h.session.design().nodes[outer]).toBeUndefined()
      expect(kids(h)).toEqual(['pourOver', 'ellipse', 'pouring', 'title', 'row'])
      expect([masked(h, 'ellipse'), masked(h, 'pouring')]).toEqual([undefined, undefined])
    })
  })
})

describe('duplicate', () => {
  const deepCopy = (design: Design) => JSON.parse(JSON.stringify(design)) as Design
  const square = (parentId: string, index: string, x: number, y: number) => ({
    type: 'graphic' as const,
    parentId,
    link: `${parentId}-${index}`,
    index,
    name: 'Square',
    props: { x, y, width: 50, height: 50, shape: { kind: 'rect' as const } },
  })
  const group = (
    parentId: string,
    index: string,
    box: { x: number; y: number; width: number; height: number },
    rotation = 0,
  ) => ({
    type: 'group' as const,
    parentId,
    link: `${parentId}-${index}`,
    index,
    name: 'Group',
    props: { ...box, rotation },
  })
  /**
   * A square frame holding a square, a group fitted to one square, a group turned a quarter about
   * one square, a row laid out by auto layout holding two squares, and another square; a wide frame
   * holding one square.
   */
  const DESIGN: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: {
      sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
      wide: { pageId: 'p1', name: 'Wide', width: 1200, height: 628, x: 1280, y: 0, order: 'a1' },
    },
    nodes: {
      a: square('sq', 'a0', 100, 100),
      held: group('sq', 'a1', { x: 300, y: 100, width: 50, height: 50 }),
      inHeld: square('held', 'a0', 300, 100),
      turned: group('sq', 'a2', { x: 500, y: 100, width: 50, height: 50 }, 90),
      inTurned: square('turned', 'a0', 500, 100),
      row: {
        type: 'box',
        parentId: 'sq',
        link: 'row',
        index: 'a3',
        name: 'Row',
        props: { x: 100, y: 500, width: 400, height: 100, layout: { direction: 'row', gap: 10 } },
      },
      first: square('row', 'a0', 0, 0),
      second: square('row', 'a1', 0, 0),
      other: square('sq', 'a4', 700, 700),
      w: square('wide', 'a0', 100, 100),
    },
  }

  /** The duplicate over a real session, selection and boxes, with readers of where layers are. */
  function harness() {
    const session = sessionOf(DESIGN)
    const frames = pageFrames(session.design(), 'p1').frames
    const [frame, wide] = frames as [Frame, Frame]
    const selection = editorSelection({ drawn: () => session.design(), frames: () => frames, changed: () => {} })
    const boxes = testBoxes(session, selection, frames)
    const duplicate = editorDuplicate({ session, selection, boxes, hug: (ids) => hug(session, ids) })
    /** Selects layers in the square frame, and tells the listeners as a redraw does. */
    const select = (...ids: string[]) => {
      selection.select(ids, frame.id)
      selection.tellListeners()
    }
    /** Duplicates and tells the selection's listeners as the redraw after it does; returns the copies. */
    const run = () => {
      duplicate.duplicate()
      selection.tellListeners()
      return idsOf(selection.current())
    }
    /** Undoes or redoes, then drops the selected layers that are gone and tells the listeners, as the redraw after it does. */
    const step = (way: 'undo' | 'redo') => {
      if (way === 'undo') session.undo()
      else session.redo()
      selection.keep()
      selection.tellListeners()
    }
    /** A layer's stored x and y. */
    const at = (id: string) => {
      const { x, y } = session.design().nodes[id]?.props ?? { x: NaN, y: NaN }
      return { x, y }
    }
    /** Where a layer's centre is drawn in the square frame. */
    const drawnCentre = (id: string) => {
      const box = boxes.drawnBoxOf(frame, id)
      if (!box) throw new Error(`${id} is not drawn`)
      const { x, y } = centreOf(box)
      return { x: Math.round(x), y: Math.round(y) }
    }
    const order = (parentId: string) =>
      Object.entries(session.design().nodes)
        .filter(([, node]) => node.parentId === parentId)
        .sort(([, l], [, r]) => (l.index < r.index ? -1 : 1))
        .map(([id]) => id)
    return { session, selection, boxes, duplicate, frame, wide, select, run, step, at, drawnCentre, order }
  }

  describe('editorDuplicate', () => {
    describe('duplicate', () => {
      it('places a copy 20 right and down of its original, right above it, and selects it, as one undo step named duplicate', () => {
        const { session, select, run, at, order } = harness()
        const before = deepCopy(session.design())
        select('a')
        const [copy = ''] = run()
        expect(at(copy)).toEqual({ x: 120, y: 120 })
        expect(at('a')).toEqual({ x: 100, y: 100 })
        expect(order('sq').slice(0, 2)).toEqual(['a', copy])
        expect(session.undoName()).toBe('duplicate')
        session.undo()
        expect(session.design()).toEqual(before)
      })

      it('copies a layer in an auto layout box right after itself with no offset, where the flow places it', () => {
        const { select, run, at, order } = harness()
        select('first')
        const [copy = ''] = run()
        expect(order('row')).toEqual(['first', copy, 'second'])
        expect(at(copy)).toEqual(at('first'))
      })

      it('again, while the copies are the whole selection, places the next ones as far from them as they are from their sources', () => {
        const { session, select, run, at } = harness()
        select('a')
        run()
        const [second = ''] = run()
        expect(at(second)).toEqual({ x: 140, y: 140 })
        session.run('node.update', { ids: [second], patch: { x: 150, y: 130 } })
        const [third = ''] = run()
        expect(at(third)).toEqual({ x: 180, y: 140 })
      })

      it('forgets the last duplicate once an undo takes its copies away, which lets the selection go', () => {
        const { session, selection, select, run, step, at } = harness()
        select('a')
        const [copy = ''] = run()
        session.run('node.update', { ids: [copy], patch: { x: 150, y: 110 } })
        step('undo')
        step('undo')
        expect(selection.current()).toBeNull()
        step('redo')
        step('redo')
        select(copy)
        const [next = ''] = run()
        expect(at(next)).toEqual({ x: 170, y: 130 })
      })
    })
  })
})
