import { describe, expect, it } from 'vitest'

import type { DesignInput } from '@dazbee/schema'

import { type Frame, pageFrames } from '../../canvas/frames.ts'
import { watchFaults } from '../../faults.ts'
import { editorFrameActions } from '../../frame-actions.ts'
import { hug } from '../../layers/hug.ts'
import { sessionOf, testBoxes } from '../../layers/test-boxes.ts'
import { editorSelection, pairsIn } from '../../selection.ts'
import { faultOn, registerFaultyCommand } from '../../test-faults.ts'
import { pointerInput } from '../test-inputs.ts'
import { type DrawingDeps, editorDrawing } from './drawing.ts'
const WHITE = [{ type: 'solid' as const, color: '#FFFFFFFF' }]
/** One page with one frame, holding a rect and a dot beside each other. */
const DESIGN: DesignInput = {
  meta: { designId: 'd', name: 'D' },
  pages: { p1: { name: 'One', order: 'a0' } },
  frames: { sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, fills: WHITE, order: 'a0' } },
  nodes: {
    rect: {
      type: 'graphic',
      parentId: 'sq',
      link: 'rect',
      index: 'a0',
      name: 'Rect',
      props: { x: 100, y: 100, width: 50, height: 50, shape: { kind: 'rect' } },
    },
    dot: {
      type: 'graphic',
      parentId: 'sq',
      link: 'dot',
      index: 'a1',
      name: 'Dot',
      props: { x: 400, y: 400, width: 10, height: 10, shape: { kind: 'ellipse' } },
    },
  },
}
const pointer = pointerInput()
const PHOTO = { id: 'a1', name: 'Photo', width: 400, height: 200 }

/** Drawing over a design, the one above unless given, on a real session and selection, at zoom 1 with world 0, 0 at the stage's corner, in its first frame, logging what it asks for. */
function harness(design: DesignInput = DESIGN) {
  /** How many times the pointer was held. */
  let holds = 0
  const session = sessionOf(design)
  const frames = pageFrames(session.design(), 'p1').frames
  const frame = frames[0] as Frame
  const log: string[] = []
  const selection = editorSelection({ drawn: () => session.design(), frames: () => frames, changed: () => {} })
  const boxes = testBoxes(session, selection, frames)
  const frameName = (width: number, height: number) =>
    width === 300 && height === 300 ? 'Frame' : `${width} by ${height}`
  const frameActions = editorFrameActions({
    session,
    view: {
      page: () => 'p1',
      showWhole: (area) => log.push(`showWhole ${JSON.stringify(area)}`),
      camera: () => ({ x: 0, y: 0, zoom: 1 }),
    },
    tools: { setTool: (tool) => log.push(`tool ${tool}`) },
    frameName,
    selection,
    typing: { fitText: () => {} },
    rename: () => {},
    shownChanged: () => log.push('draw'),
  })
  const deps: DrawingDeps = {
    hold: () => (holds += 1),
    session,
    selection,
    tools: { setTool: (tool) => log.push(`tool ${tool}`) },
    typing: {
      stop: () => log.push('stop typing'),
      start: (id, at, offset, endGesture, created) => {
        log.push(`type into ${at} at ${offset}${created ? ', made for it' : ''}`)
        endGesture?.()
      },
    },
    boxes,
    page: () => 'p1',
    camera: () => ({ x: 0, y: 0, zoom: 1 }),
    frameMove: { shownSections: () => ({ outlines: [], lit: null }) },
    frameName,
    frameActions,
    hug: (ids) => {
      log.push(`hug ${ids.join(',')}`)
      hug(session, ids)
    },
    shownChanged: () => log.push('draw'),
  }
  const drawing = editorDrawing(deps)
  const at = (x: number, y: number) => ({ frame, p: { x, y } })
  const made = () => Object.keys(session.design().nodes).filter((id) => id !== 'rect' && id !== 'dot')
  const props = (id: string) => session.design().nodes[id]?.props as Record<string, unknown> | undefined
  /** The frames the design has besides the square one. */
  const madeFrames = () => Object.entries(session.design().frames).filter(([id]) => id !== 'sq')
  /** Draws a frame with the Frame tool from one world point to another, as the pointer does. */
  const drawFrame = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const drag = drawing.pressFrame(pointer, from)
    drawing.drag(drag, to, false, false)
    drawing.release(drag)
    return drag
  }
  return { drawing, session, selection, boxes, frame, log, at, made, props, madeFrames, drawFrame, holds: () => holds }
}

describe('editorDrawing', () => {
  describe('a shape', () => {
    it('ends as one undo step, selected, with the select tool back', () => {
      const { drawing, session, selection, log, at, made } = harness()
      const drag = drawing.pressShape(pointer, 'rect', at(200, 200))
      if (!drag) throw new Error('no drag')
      drawing.drag(drag, { x: 260, y: 240 }, false, false)
      drawing.release(drag)
      const [id] = made()
      expect(session.inGesture()).toBe(false)
      expect(selection.current()).toEqual(pairsIn('sq', [id ?? '']))
      expect(log.slice(1)).toEqual([`hug ${id}`, 'tool select'])
      session.undo()
      expect(made()).toEqual([])
    })
  })

  describe('a box drawn with the Box tool', () => {
    it('is a white box named Box that takes in the layers wholly inside it where they were, in the same undo step', () => {
      const { drawing, session, boxes, frame, at, made } = harness()
      const rectAt = () => boxes.drawnBoxOf(frame, 'rect')
      const rectWas = rectAt()
      const drag = drawing.pressShape(pointer, 'box', at(50, 50))
      if (!drag) throw new Error('no drag')
      drawing.drag(drag, { x: 300, y: 300 }, false, false)
      drawing.release(drag)
      expect(session.design().nodes[drag.id]).toMatchObject({
        type: 'box',
        name: 'Box',
        props: { fills: [{ type: 'solid', color: '#FFFFFFFF' }] },
      })
      expect(session.design().nodes.rect?.parentId).toBe(drag.id)
      expect(rectAt()).toEqual(rectWas)
      expect(session.design().nodes.dot?.parentId).toBe('sq')
      session.undo()
      expect(made()).toEqual([])
      expect(session.design().nodes.rect?.parentId).toBe('sq')
      session.redo()
      expect(session.design().nodes[drag.id]).toMatchObject({ type: 'box', name: 'Box' })
      expect(session.design().nodes.rect?.parentId).toBe(drag.id)
      expect(rectAt()).toEqual(rectWas)
    })
  })

  describe('a text box', () => {
    it('follows the drag, then makes the text and starts typing into it in the same undo step', () => {
      const { drawing, session, selection, log, at, made, props } = harness()
      const drag = drawing.pressText(pointer, at(200, 200))
      expect(drag).toMatchObject({ kind: 'textBox', parentId: 'sq', from: { x: 200, y: 200 } })
      drawing.drag(drag, { x: 400, y: 260 }, false, false)
      expect(drag.to).toEqual({ x: 400, y: 260 })
      drawing.release(drag)
      const [id] = made()
      expect(props(id as string)).toMatchObject({ x: 200, y: 200, width: 200, height: 60, boxMode: 'fixed' })
      expect(selection.current()).toEqual(pairsIn('sq', [id ?? '']))
      expect(log).toEqual(['stop typing', 'draw', 'tool select', 'type into sq at 0, made for it'])
      expect(session.inGesture()).toBe(false)
      session.undo()
      expect(made()).toEqual([])
    })
  })

  describe('an image box', () => {
    it("covers the box dragged, which Shift keeps to the image's shape", () => {
      const { drawing, at, made, props } = harness()
      const drag = drawing.pressImage(pointer, at(100, 100), PHOTO)
      drawing.drag(drag, { x: 300, y: 150 }, true, false)
      expect(drag.to).toEqual({ x: 300, y: 200 })
      drawing.release(drag)
      expect(props(made()[0] as string)).toMatchObject({ x: 100, y: 100, width: 200, height: 100 })
    })
  })

  describe('a frame drawn with the Frame tool', () => {
    it('adds an empty transparent frame named Frame where it was dragged, on whole pixels, as one undo step, picked and shown, the select tool back', () => {
      const { session, selection, log, madeFrames, drawFrame } = harness()
      selection.select(['rect'], 'sq')
      drawFrame({ x: 1500.4, y: 400.6 }, { x: 1200.4, y: 100.6 })
      const [made] = madeFrames()
      expect(made?.[1]).toMatchObject({
        pageId: 'p1',
        name: 'Frame',
        x: 1200,
        y: 101,
        width: 300,
        height: 300,
        fills: [],
      })
      expect(made?.[1].order).toBe('a1')
      expect(Object.values(session.design().nodes).filter((n) => n.parentId === made?.[0])).toEqual([])
      expect(selection.current()).toBeNull()
      expect(selection.pickedFrame()).toBe(made?.[0])
      expect(log.slice(-3)).toEqual([
        'tool select',
        `showWhole ${JSON.stringify({ x: 1200, y: 101, width: 300, height: 300 })}`,
        'draw',
      ])
      session.undo()
      expect(madeFrames()).toEqual([])
      session.redo()
      expect(madeFrames().map(([, f]) => [f.x, f.y, f.width, f.height])).toEqual([[1200, 101, 300, 300]])
    })

    it('keeps the shape dragged, scaled to fit the size limits; past 12 times as long as wide, the short side grows', () => {
      const { madeFrames, drawFrame } = harness()
      drawFrame({ x: 0, y: 0 }, { x: 20, y: 10 })
      drawFrame({ x: 0, y: 0 }, { x: 35000, y: 10000 })
      drawFrame({ x: 0, y: 0 }, { x: 1300, y: 60 })
      drawFrame({ x: 0, y: 0 }, { x: 70, y: 9000 })
      drawFrame({ x: 0, y: 0 }, { x: 900, y: 40 })
      expect(madeFrames().map(([, f]) => `${f.width}×${f.height}`)).toEqual([
        '100×50',
        '8000×2286',
        '1300×109',
        '667×8000',
        '900×75',
      ])
    })
  })

  describe('a fault in the middle of drawing a shape', () => {
    registerFaultyCommand()

    it('leaves no gesture open and no shape, and the next press draws a shape of its own', () => {
      const { drawing, session, at, made } = harness()
      const drag = drawing.pressShape(pointer, 'rect', at(200, 200))
      if (!drag) throw new Error('no drag')
      // The editor has the pointer drop the drag when a fault is told, which cancels its step.
      watchFaults({ session, endOpen: () => drag.step.cancel(), notify: () => {} })
      drawing.drag(drag, { x: 260, y: 240 }, false, false)
      expect(made()).toHaveLength(1)
      faultOn(session, made())
      expect([made(), session.inGesture(), session.canUndo()]).toEqual([[], false, false])
      const next = drawing.pressShape(pointer, 'rect', at(300, 300))
      if (!next) throw new Error('no drag')
      expect(session.inGesture()).toBe(true)
      drawing.drag(next, { x: 360, y: 340 }, false, false)
      drawing.release(next)
      expect([made().length, session.inGesture()]).toEqual([1, false])
      session.undo()
      expect([made(), session.canUndo()]).toEqual([[], false])
    })
  })
})
