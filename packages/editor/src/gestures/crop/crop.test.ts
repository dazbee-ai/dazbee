import { describe, expect, it } from 'vitest'

import { imagePlacement, render } from '@dazbee/renderer'
import type { DesignInput, ImagePaint, Paint, Point } from '@dazbee/schema'

import type { Frame } from '../../canvas/frames.ts'
import { watchFaults } from '../../faults.ts'
import { editorDuplicate } from '../../layers/duplicate.ts'
import { hug } from '../../layers/hug.ts'
import { measure, sessionOf, testBoxes, testLaidOut } from '../../layers/test-boxes.ts'
import { drawnFrom, localTo } from '../../layers/transform.ts'
import { editorSelection } from '../../selection.ts'
import { faultOn, registerFaultyCommand } from '../../test-faults.ts'
import { editorAutoLayoutDrag } from '../select/auto-layout-drag.ts'
import { editorTransformDrag } from '../select/transform-drag.ts'
import { pointerInput } from '../test-inputs.ts'
import { cropOf, cropStart, inWindow, panned, scaled, windowed } from './crop.ts'
import { type CropDrag, type CroppingDeps, editorCropping } from './cropping.ts'

describe('crop', () => {
  const image = { width: 2000, height: 1000 }
  const box = { x: 100, y: 100, width: 400, height: 400 }
  const filled = { x: -100, y: 100, width: 800, height: 400 }
  /** The same image fitted inside the window: 400 × 200 across its middle, with bands above and below. */
  const fitted = { x: 100, y: 200, width: 400, height: 200 }

  describe('crop', () => {
    describe('cropStart', () => {
      it('starts where the layer draws the image: fill covers the window, fit inside sits in it with its bands', () => {
        expect(cropStart(image, { fit: 'fill' }, box)).toEqual(filled)
        expect(cropStart(image, { fit: 'fit' }, box)).toEqual(fitted)
        expect(cropStart(image, { fit: 'fit' }, box)).toEqual(imagePlacement(image, { fit: 'fit' }, box))
      })
    })

    describe('inWindow', () => {
      it('keeps an image as big as the window covering it, and a smaller one inside it', () => {
        expect(inWindow({ ...filled, x: 150 }, box)).toEqual({ ...filled, x: 100 })
        expect(inWindow({ ...filled, x: -500 }, box)).toEqual({ ...filled, x: -300 })
        expect(inWindow({ ...fitted, y: 50 }, box)).toEqual({ ...fitted, y: 100 })
        expect(inWindow({ ...fitted, y: 450 }, box)).toEqual({ ...fitted, y: 300 })
        expect(inWindow(fitted, box)).toEqual(fitted)
      })
    })

    describe('panned', () => {
      it('pans the image, stopping where an edge would come into the window', () => {
        expect(panned(filled, box, 50, 0).x).toBe(-50)
        expect(panned(filled, box, 500, 0).x).toBe(100)
        expect(panned(filled, box, -500, 0).x).toBe(-300)
        // It is exactly as tall as the window: it can't move up or down.
        expect(panned(filled, box, 0, 30).y).toBe(100)
      })
    })

    describe('scaled', () => {
      it('scales from a corner about the opposite one, keeping its aspect', () => {
        // Bottom end corner dragged out by half again: the top start corner stays.
        const bigger = scaled(filled, box, 2, { x: -100 + 1200, y: 100 + 600 })
        expect(bigger).toEqual({ x: -100, y: 100, width: 1200, height: 600 })
        const crop = cropOf(bigger, image, box)
        expect([crop.x, crop.y, crop.width, crop.height].map((v) => v.toFixed(6))).toEqual(
          [1000 / 3, 0, 2000 / 3, 2000 / 3].map((v) => v.toFixed(6)),
        )
        // The top start corner, dragged out: the bottom end corner stays.
        const fromStart = scaled(bigger, box, 0, { x: -400, y: -50 })
        expect(fromStart.x + fromStart.width).toBe(1100)
        expect(fromStart.y + fromStart.height).toBe(700)
        expect(fromStart.width / fromStart.height).toBe(2)
      })
    })

    describe('windowed', () => {
      const win = { x: 200, y: 150, width: 200, height: 300 }
      const photo = { x: 100, y: 100, width: 400, height: 400 }

      it("moves only the side a side's bar is dragged to", () => {
        expect(windowed(win, photo, 'w', { x: 250, y: 999 })).toEqual({ x: 250, y: 150, width: 150, height: 300 })
        expect(windowed(win, photo, 'e', { x: 450, y: 0 })).toEqual({ x: 200, y: 150, width: 250, height: 300 })
        expect(windowed(win, photo, 'n', { x: 0, y: 120 })).toEqual({ x: 200, y: 120, width: 200, height: 330 })
        expect(windowed(win, photo, 's', { x: 0, y: 300 })).toEqual({ x: 200, y: 150, width: 200, height: 150 })
      })

      it("can't grow past the image's edges", () => {
        expect(windowed(win, photo, 'w', { x: 0, y: 0 }).x).toBe(100)
        expect(windowed(win, photo, 'se', { x: 900, y: 900 })).toEqual({ x: 200, y: 150, width: 300, height: 350 })
      })
    })
  })
})

describe('cropping', () => {
  const image = (fit: ImagePaint['fit'] = 'fill'): Paint[] => [
    { type: 'solid', color: '#FF0000FF' },
    { type: 'image', assetId: 'a1', fit, opacity: 1 },
  ]
  /** A rect layer filled with the image, at a box. */
  const graphic = (
    link: string,
    parentId: string,
    index: string,
    props: { x: number; y: number; width: number; height: number } & Record<string, unknown>,
  ) => ({
    type: 'graphic' as const,
    parentId,
    link,
    index,
    name: 'Photo',
    props: { shape: { kind: 'rect' as const }, fills: image(), ...props },
  })
  /**
   * A box 200 × 100 filled with a square image, which covers it: the image's whole sits 200 × 200
   * around it. A copy of it turned a quarter, and one filling the width of a row laid out by auto layout.
   */
  const DESIGN: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: { sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
    nodes: {
      photo: graphic('photo', 'sq', 'a0', { x: 100, y: 100, width: 200, height: 100 }),
      turned: graphic('turned', 'sq', 'a1', { x: 500, y: 100, width: 200, height: 100, rotation: 90 }),
      row: {
        type: 'box',
        parentId: 'sq',
        link: 'row',
        index: 'a2',
        name: 'Row',
        props: { x: 100, y: 600, width: 400, height: 200, layout: { direction: 'row' } },
      },
      inRow: graphic('inRow', 'row', 'a0', {
        x: 0,
        y: 0,
        width: 400,
        height: 100,
        sizing: { width: 'fill', height: 'fixed' },
      }),
    },
  }
  const SQUARE: Frame = { id: 'sq', pageId: 'p1', name: 'Square', x: 0, y: 0, width: 1080, height: 1080 }
  const IMAGE = { width: 400, height: 400 }
  const pointer = pointerInput()

  /** Cropping a layer of a design on a real session, selection and resize, at zoom 1 with the frame at the origin, logging what it draws and hugs. */
  function harness(id = 'photo', design = DESIGN) {
    /** How many times the pointer was held. */
    let holds = 0
    const session = sessionOf(design)
    const log: string[] = []
    const selection = editorSelection({ drawn: () => session.design(), frames: () => [SQUARE], changed: () => {} })
    const boxes = testBoxes(session, selection, [SQUARE], { a1: IMAGE })
    const camera = () => ({ x: 0, y: 0, zoom: 1 })
    const hugging = (ids: string[]) => {
      log.push(`hug ${ids.join(',')}`)
      hug(session, ids)
    }
    const duplicate = editorDuplicate({ session, selection, boxes, hug: hugging })
    const autoLayoutDrag = editorAutoLayoutDrag({
      session,
      scenes: testLaidOut(session),
      boxes,
      duplicate,
      selection,
      camera,
      hug: hugging,
      notify: () => {},
      frames: () => [],
    })
    const transformDrag = editorTransformDrag({
      hold: () => (holds += 1),
      session,
      scenes: { shownScene: (f) => render(session.design(), f.id, undefined, measure) },
      selection,
      duplicate,
      typing: { editing: () => null, fitText: () => {} },
      tools: { tool: () => 'select' },
      boxes,
      camera,
      frames: () => [SQUARE],
      autoLayoutDrag,
      hug: hugging,
      notify: () => {},
      radiusLabel: String,
      shownChanged: () => {},
    })
    const deps: CroppingDeps = {
      hold: () => (holds += 1),
      session,
      selection,
      typing: { stop: () => log.push('stop typing') },
      thumbnails: { ghost: () => 'faint.png' },
      camera,
      frameOf: (key) => (key === SQUARE.id ? SQUARE : undefined),
      boxes,
      transformDrag,
      hug: hugging,
      shownChanged: () => log.push('draw'),
    }
    const cropping = editorCropping(deps)
    selection.select([id], SQUARE.id)
    selection.crop({ id, frameId: SQUARE.id })
    /** A layer's fills. */
    const fills = (of = id) => (session.design().nodes[of]?.props as { fills: Paint[] }).fills
    /** A layer's stored box. */
    const props = (of = id) => session.design().nodes[of]?.props as Record<string, unknown>
    /** Where the layer draws its whole image in the frame, turned as it is drawn. */
    const drawnImage = (of = id) => {
      const target = boxes.cropTarget(SQUARE, of)
      if (!target) throw new Error('nothing to crop')
      return drawnFrom({ ...target.rect, rotation: 0 }, target.around)
    }
    /** Presses at a point in the frame, which must start a drag. */
    const press = (at: Point) => {
      const drag = cropping.press(pointer, at)
      if (!drag) throw new Error('no drag')
      return drag
    }
    /** Drags to a point in the frame, as the pointer gives it: inside the layer's containers and turn as the drag began. */
    const dragTo = (drag: CropDrag, at: Point) => cropping.drag(drag, localTo(at, drag.around))
    return { cropping, session, selection, boxes, log, fills, props, drawnImage, press, dragTo, holds: () => holds }
  }

  /** Rounds a rect's numbers to hundredths, for comparing where things are drawn. */
  const near = (r: { x: number; y: number; width: number; height: number }) =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v * 100) / 100 + 0]))

  describe('editorCropping', () => {
    describe('shown', () => {
      it("gives the crop's window and the whole image as drawn in the frame, with the faint image", () => {
        const { cropping, boxes, drawnImage } = harness()
        const target = boxes.cropTarget(SQUARE, 'photo')
        if (!target) throw new Error('nothing to crop')
        expect(cropping.shown()).toEqual({
          frame: SQUARE,
          id: 'photo',
          window: drawnFrom(target.box, target.around.slice(0, -1)),
          whole: drawnImage(),
          box: target.box,
          rect: target.rect,
          ghost: 'faint.png',
        })
      })
    })

    describe('start', () => {
      it('crops a layer with an image fill, selecting it alone', () => {
        const { cropping, selection, log } = harness()
        selection.select([], null)
        expect(cropping.start(SQUARE, 'photo')).toBe(true)
        expect(selection.cropping()).toEqual({ id: 'photo', frameId: 'sq' })
        expect(selection.current()).toEqual([{ id: 'photo', frameId: 'sq' }])
        expect(log).toEqual(['stop typing', 'draw'])
      })
    })

    describe('drag', () => {
      it("pans the image, kept covering the window, as the fill's own crop", () => {
        const { cropping, press, fills, log } = harness()
        const drag = press({ x: 200, y: 150 })
        cropping.drag(drag, { x: 200, y: 180 })
        expect(fills()[1]).toMatchObject({ type: 'image', fit: 'crop', crop: { x: 0, y: 40, width: 400, height: 200 } })
        // Past the window's edge, the image stops there.
        cropping.drag(drag, { x: 200, y: 500 })
        expect(fills()[1]).toMatchObject({ crop: { x: 0, y: 0, width: 400, height: 200 } })
        expect(fills()[0]).toMatchObject({ type: 'solid' })
        expect(log).toEqual(['draw', 'draw'])
      })

      it('zooms the image from the corner opposite the one dragged', () => {
        const { cropping, press, fills } = harness()
        const drag = press({ x: 300, y: 250 })
        cropping.drag(drag, { x: 400, y: 350 })
        const fill = fills()[1]
        const crop = fill?.type === 'image' ? fill.crop : undefined
        expect(crop?.x).toBe(0)
        expect(crop?.y).toBeCloseTo(66.67, 2)
        expect(crop?.width).toBeCloseTo(266.67, 2)
        expect(crop?.height).toBeCloseTo(133.33, 2)
      })

      it("moves the window's dragged side with the layer's box, the image staying where it is drawn", () => {
        const { press, dragTo, fills, props, drawnImage } = harness()
        const before = drawnImage()
        const drag = press({ x: 300, y: 150 })
        dragTo(drag, { x: 260, y: 150 })
        expect(props()).toMatchObject({ x: 100, y: 100, width: 160, height: 100 })
        expect(fills()[1]).toMatchObject({ fit: 'crop', crop: { x: 0, y: 100, width: 320, height: 200 } })
        expect(near(drawnImage())).toEqual(near(before))
        // The start side, dragged in: the end side stays.
        const start = press({ x: 100, y: 150 })
        dragTo(start, { x: 150, y: 150 })
        expect(props()).toMatchObject({ x: 150, y: 100, width: 110, height: 100 })
        expect(near(drawnImage())).toEqual(near(before))
      })
    })

    describe('release', () => {
      it('ends the drag: everything it wrote is one undo step, called crop', () => {
        const { cropping, press, session, fills } = harness()
        const drag = press({ x: 200, y: 150 })
        cropping.drag(drag, { x: 200, y: 170 })
        cropping.drag(drag, { x: 200, y: 180 })
        cropping.release(drag)
        expect(session.inGesture()).toBe(false)
        expect(session.undoName()).toBe('crop')
        session.undo()
        expect(fills()[1]).toMatchObject({ type: 'image', fit: 'fill' })
        expect(session.canUndo()).toBe(false)
      })
    })

    describe('a fault in the middle of a drag', () => {
      registerFaultyCommand()

      it('leaves no gesture open and the fill as it was, and the next press starts a drag of its own', () => {
        const { cropping, session, press, fills } = harness()
        const before = fills()
        const drag = press({ x: 200, y: 150 })
        // The editor has the pointer drop the drag when a fault is told, which cancels its step.
        watchFaults({ session, endOpen: () => drag.step.cancel(), notify: () => {} })
        cropping.drag(drag, { x: 200, y: 180 })
        faultOn(session, ['photo'])
        expect([session.inGesture(), session.canUndo()]).toEqual([false, false])
        expect(fills()).toEqual(before)
        const next = press({ x: 200, y: 150 })
        expect(session.inGesture()).toBe(true)
        cropping.drag(next, { x: 200, y: 180 })
        cropping.release(next)
        expect(session.inGesture()).toBe(false)
        expect(fills()[1]).toMatchObject({ fit: 'crop', crop: { x: 0, y: 40, width: 400, height: 200 } })
        session.undo()
        expect([fills(), session.canUndo()]).toEqual([before, false])
      })
    })
  })
})
