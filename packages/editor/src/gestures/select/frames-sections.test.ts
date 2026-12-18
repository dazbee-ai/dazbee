import { afterEach, describe, expect, it } from 'vitest'

import type { DesignInput, Point } from '@dazbee/schema'

import { toScreen } from '../../canvas/camera.ts'
import { type Frame, pageFrames } from '../../canvas/frames.ts'
import { sessionOf } from '../../layers/test-boxes.ts'
import { type Handle, handleAt, HANDLES } from '../../layers/transform.ts'
import { type DragOptions, type TestEditor, testEditor, type TestEditorOptions } from '../../test-editor.ts'
import { linePoint, placeOf, SECTIONS, titlePoint } from '../../test-sections.ts'
import { editorFrameMove } from './frame-move.ts'

describe('frame-move', () => {
  const DESIGN: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: {
      sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
      wide: { pageId: 'p1', name: 'Wide', width: 1200, height: 628, x: 1280, y: 0, order: 'a1' },
    },
    nodes: {
      dot: {
        type: 'graphic',
        parentId: 'sq',
        link: 'dot',
        index: 'a0',
        name: 'Dot',
        props: { x: 10, y: 10, width: 40, height: 40, rotation: 0, shape: { kind: 'ellipse' } },
      },
    },
  }
  const SQUARE: Frame = { id: 'sq', pageId: 'p1', name: 'Square', x: 0, y: 0, width: 1080, height: 1080 }

  /** The frame moves on a real session, with where a frame is now. */
  function harness() {
    const session = sessionOf(DESIGN)
    const view = {
      camera: () => ({ x: 0, y: 0, zoom: 1 }),
      design: () => session.design(),
      frames: () => pageFrames(session.design(), 'p1').frames,
    }
    const { start, drag, release } = editorFrameMove({ session, view })
    const where = (id: string) => {
      const frame = session.design().frames[id]
      return frame && { x: frame.x, y: frame.y }
    }
    return { session, start, drag, release, where }
  }

  describe('editorFrameMove', () => {
    describe('start', () => {
      it('holds the frame as pressed and where the press went down on the page, writing nothing yet', () => {
        const { session, start } = harness()
        expect(start(SQUARE, { x: 40, y: 40 })).toEqual({
          kind: 'frameMove',
          frame: SQUARE,
          from: { x: 40, y: 40 },
          step: null,
          own: null,
          stays: false,
          target: null,
        })
        expect(session.canUndo()).toBe(false)
      })
    })

    describe('drag', () => {
      it('moves the frame by how far the pointer went, in whole design pixels, its layers with it', () => {
        const { session, start, drag, where } = harness()
        const g = start(SQUARE, { x: 40, y: 40 })
        drag(g, { x: 140.4, y: 99.6 }, false)
        expect(where('sq')).toEqual({ x: 100, y: 60 })
        drag(g, { x: 240, y: 340 }, false)
        expect(where('sq')).toEqual({ x: 200, y: 300 })
        expect(session.design().nodes.dot?.props).toMatchObject({ x: 10, y: 10 })
        expect(where('wide')).toEqual({ x: 1280, y: 0 })
      })

      it('keeps to the axis it went furthest along with Shift', () => {
        const { start, drag, where } = harness()
        const g = start(SQUARE, { x: 0, y: 0 })
        drag(g, { x: 300, y: 40 }, true)
        expect(where('sq')).toEqual({ x: 300, y: 0 })
        drag(g, { x: 40, y: 500 }, true)
        expect(where('sq')).toEqual({ x: 0, y: 500 })
      })

      it('leaves a frame another tab deleted mid-drag be', () => {
        const { session, start, drag, release } = harness()
        const g = start(SQUARE, { x: 0, y: 0 })
        drag(g, { x: 100, y: 100 }, false)
        session.run('frame.delete', { frameId: 'sq' })
        expect(() => drag(g, { x: 200, y: 200 }, false)).not.toThrow()
        release(g)
      })
    })

    describe('release', () => {
      it('makes the whole drag one undo step, called move', () => {
        const { session, start, drag, release, where } = harness()
        const g = start(SQUARE, { x: 0, y: 0 })
        for (const d of [20, 40, 80]) drag(g, { x: d, y: 0 }, false)
        release(g)
        expect(where('sq')).toEqual({ x: 80, y: 0 })
        expect(session.undoName()).toBe('move')
        session.run('frame.update', { frameId: 'sq', name: 'Sale' })
        session.undo()
        expect(where('sq')).toEqual({ x: 80, y: 0 })
        session.undo()
        expect(where('sq')).toEqual({ x: 0, y: 0 })
        expect(session.canUndo()).toBe(false)
        session.redo()
        expect(where('sq')).toEqual({ x: 80, y: 0 })
      })

      it('writes nothing for a press that never moved', () => {
        const { session, start, release } = harness()
        release(start(SQUARE, { x: 0, y: 0 }))
        expect(session.canUndo()).toBe(false)
      })
    })
  })
})

describe('frame-resize', () => {
  const rect = (
    index: string,
    [x, y, width, height]: [number, number, number, number],
    more: Record<string, unknown> = {},
  ) => ({
    type: 'graphic' as const,
    parentId: 'F',
    link: index,
    index,
    name: index,
    props: { x, y, width, height, shape: { kind: 'rect' as const }, ...more },
  })
  /** A frame 400 × 300 at the page's origin, with a guide at x 100, holding a layer set to each constraint. */
  const DESIGN: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: {
      F: {
        pageId: 'p1',
        name: 'F',
        width: 400,
        height: 300,
        x: 0,
        y: 0,
        order: 'a0',
        guides: [{ axis: 'x', at: 100 }],
      },
    },
    nodes: {
      leftTop: rect('a0', [10, 10, 40, 40]),
      right: rect('a1', [340, 10, 50, 50], { constraints: { horizontal: 'right', vertical: 'top' } }),
      stretch: rect('a2', [20, 100, 360, 20], { constraints: { horizontal: 'leftRight', vertical: 'top' } }),
      middle: rect('a3', [180, 130, 40, 40], { constraints: { horizontal: 'center', vertical: 'center' } }),
      pinned: { ...rect('a4', [200, 250, 20, 20]), lock: { move: true } },
      words: {
        type: 'text',
        parentId: 'F',
        link: 'a5',
        index: 'a5',
        name: 'Words',
        props: {
          x: 20,
          y: 200,
          width: 360,
          height: 40,
          boxMode: 'autoHeight',
          text: 'Summer sale on every hat and every scarf',
          style: { fontFamily: 'Noto Sans', fontSize: 24, color: '#000000FF' },
          constraints: { horizontal: 'leftRight', vertical: 'top' },
        },
      },
    },
  }
  /** Where the frame's top left is on the stage: the camera at zoom 1 puts the page's origin there. */
  const ORIGIN = { x: 100, y: 100 }

  let opened: TestEditor | null = null
  afterEach(() => {
    opened?.end()
    opened = null
  })

  /** The test editor on a design at zoom 1, the frame picked unless told not to, with what the tests ask of it. */
  async function editorOn(
    design: DesignInput = DESIGN,
    { pick = true, ...options }: TestEditorOptions & { pick?: boolean } = {},
  ) {
    const editor = await testEditor(design, options)
    opened = editor
    editor.core.setCamera({ ...ORIGIN, zoom: 1 })
    if (pick) editor.core.pickFrame('F')
    editor.core.redraw()
    const { session } = editor.core
    const frame = () => {
      const { x, y, width, height } = session.design().frames.F ?? { x: 0, y: 0, width: 0, height: 0 }
      return { x, y, width, height }
    }
    const props = (id: string) => {
      const { x, y, width, height } = session.design().nodes[id]?.props ?? { x: 0, y: 0, width: 0, height: 0 }
      return { x, y, width, height }
    }
    /** Where a handle of the frame is on the stage now. */
    const handlePoint = (handle: Handle): Point => {
      const f = frame()
      const at = handleAt(handle)
      return toScreen(editor.core.camera(), { x: f.x + at.x * f.width, y: f.y + at.y * f.height })
    }
    /** Drags a handle of the frame by `by` stage pixels, the keys named held for the whole drag. */
    const dragHandle = (handle: Handle, by: Point, options: DragOptions = {}) => {
      const from = handlePoint(handle)
      editor.mouse.drag(from, { x: from.x + by.x, y: from.y + by.y }, options)
    }
    /** Presses a handle and moves it by each of `steps` in turn, without letting go. */
    const holdHandle = (handle: Handle, ...steps: Point[]) => {
      const from = handlePoint(handle)
      editor.mouse.move(from.x, from.y)
      editor.mouse.down()
      for (const by of steps) editor.mouse.move(from.x + by.x, from.y + by.y)
    }
    /** Undoes the last step and redraws, as the stage does after a change. */
    const undo = () => {
      session.undo()
      editor.core.redraw()
    }
    return { editor, session, frame, props, handlePoint, dragHandle, holdHandle, undo }
  }

  describe('editorFrameResize', () => {
    describe('drag', () => {
      it('ends each of the eight handles at the size and place it was let go at, in whole pixels, the side across staying', async () => {
        const ends: Record<Handle, { x: number; y: number; width: number; height: number }> = {
          e: { x: 0, y: 0, width: 440, height: 300 },
          w: { x: 40, y: 0, width: 360, height: 300 },
          s: { x: 0, y: 0, width: 400, height: 320 },
          n: { x: 0, y: 20, width: 400, height: 280 },
          se: { x: 0, y: 0, width: 440, height: 320 },
          sw: { x: 40, y: 0, width: 360, height: 320 },
          ne: { x: 0, y: 20, width: 440, height: 280 },
          nw: { x: 40, y: 20, width: 360, height: 280 },
        }
        const { frame, dragHandle, undo } = await editorOn()
        for (const handle of HANDLES) {
          dragHandle(handle, { x: 40.4, y: 20.4 })
          expect([handle, frame()]).toEqual([handle, ends[handle]])
          undo()
        }
      })

      it('has each layer follow its constraints from the right edge, never writing one that keeps to the left and top', async () => {
        const { session, props, dragHandle } = await editorOn()
        const leftTop = session.design().nodes.leftTop
        dragHandle('e', { x: 40, y: 0 })
        expect(props('right')).toEqual({ x: 380, y: 10, width: 50, height: 50 })
        expect(props('stretch')).toEqual({ x: 20, y: 100, width: 400, height: 20 })
        expect(props('middle')).toEqual({ x: 200, y: 130, width: 40, height: 40 })
        expect(session.design().nodes.leftTop).toBe(leftTop)
      })

      it('keeps the frame’s shape with Shift', async () => {
        const { frame, dragHandle, undo } = await editorOn()
        dragHandle('se', { x: 100, y: 10 }, { shift: true })
        expect(frame()).toEqual({ x: 0, y: 0, width: 500, height: 375 })
        undo()
        // From an edge the other side grows about its middle, on whole pixels.
        dragHandle('e', { x: 100, y: 0 }, { shift: true })
        expect(frame()).toEqual({ x: 0, y: -37, width: 500, height: 375 })
      })

      it('stops at the limits: 50 px a side, 8000 px, 12 times as long as wide; past the side across, at its smallest, never flipped', async () => {
        const { frame, dragHandle, undo } = await editorOn()
        dragHandle('e', { x: -900, y: 0 })
        expect(frame()).toEqual({ x: 0, y: 0, width: 50, height: 300 })
        undo()
        dragHandle('n', { x: 0, y: 500 })
        expect(frame()).toEqual({ x: 0, y: 250, width: 400, height: 50 })
        undo()
        dragHandle('se', { x: 9000, y: 9000 })
        expect(frame()).toEqual({ x: 0, y: 0, width: 8000, height: 8000 })
        undo()
        dragHandle('e', { x: 5000, y: 0 })
        expect(frame()).toEqual({ x: 0, y: 0, width: 3600, height: 300 })
        undo()
        dragHandle('se', { x: 9000, y: -600 })
        expect(frame()).toEqual({ x: 0, y: 0, width: 600, height: 50 })
      })
    })

    describe('release', () => {
      it('makes the whole drag one undo step called resize, which undo puts back and redo brings again', async () => {
        const { session, dragHandle } = await editorOn()
        const before = JSON.stringify(session.design())
        dragHandle('sw', { x: 40, y: 20 }, { steps: 8 })
        const after = JSON.stringify(session.design())
        expect(session.undoName()).toBe('resize')
        session.undo()
        expect(JSON.stringify(session.design())).toBe(before)
        expect(session.canUndo()).toBe(false)
        session.redo()
        expect(JSON.stringify(session.design())).toBe(after)
      })

      it('puts frame and layers back exactly with Escape mid-drag, leaving no undo step', async () => {
        const { session, holdHandle, editor } = await editorOn()
        const before = JSON.stringify(session.design())
        holdHandle('w', { x: 20, y: 0 }, { x: 77.3, y: 0 })
        editor.keys.down('Control')
        editor.mouse.move(250, 250)
        editor.keys.press('Escape')
        editor.mouse.up()
        expect(JSON.stringify(session.design())).toBe(before)
        expect(session.canUndo()).toBe(false)
      })
    })
  })
})

describe('section-move', () => {
  let opened: TestEditor | null = null
  afterEach(() => {
    opened?.end()
    opened = null
  })

  async function open(options: TestEditorOptions = {}) {
    opened = await testEditor(SECTIONS, options)
    return opened
  }

  /** Where Sale's two frames are on the page. */
  const saleAt = (editor: TestEditor) => [placeOf(editor.core, 'f1'), placeOf(editor.core, 'f2')]

  describe('a press on a section', () => {
    it('picks it on its title or its outline line, letting the selection go', async () => {
      const editor = await open()
      const { core } = editor
      core.select(['dot'])
      const title = titlePoint(core, 'sale')
      editor.mouse.click(title.x, title.y)
      expect([core.pickedSection(), core.pickedFrame(), core.selection()]).toEqual(['sale', null, []])
      core.pickSection(null)
      const line = linePoint(core, 'solo')
      editor.mouse.click(line.x, line.y)
      expect(core.pickedSection()).toBe('solo')
    })
  })

  describe('a drag of a section by its title', () => {
    it('moves all its frames as one undo step, Shift keeping it to one axis', async () => {
      const editor = await open()
      const { core } = editor
      const zoom = core.camera().zoom
      const title = titlePoint(core, 'sale')
      editor.mouse.drag(title, { x: title.x + 100 * zoom, y: title.y + 50 * zoom })
      expect(saleAt(editor)).toEqual([
        { x: 100, y: 50, sectionId: 'sale' },
        { x: 700, y: 50, sectionId: 'sale' },
      ])
      expect(placeOf(core, 'f3')).toMatchObject({ x: 1200, y: 0 })
      expect(core.undoName()).toBe('move')
      editor.press('undo')
      expect(saleAt(editor)).toEqual([
        { x: 0, y: 0, sectionId: 'sale' },
        { x: 600, y: 0, sectionId: 'sale' },
      ])
      expect(core.canUndo()).toBe(false)
      const again = titlePoint(core, 'sale')
      editor.mouse.drag(again, { x: again.x + 100 * zoom, y: again.y + 20 * zoom }, { shift: true })
      expect(saleAt(editor).map((p) => p?.y)).toEqual([0, 0])
    })
  })

  describe('Delete section and frames', () => {
    it('removes the section, its frames and their layers, and one undo brings everything back', async () => {
      const editor = await open()
      const { core } = editor
      const before = JSON.stringify(core.design())
      core.session.run('section.delete', { sectionId: 'sale' })
      expect([core.design().sections.sale, core.design().frames.f1, core.design().nodes.dot]).toEqual([
        undefined,
        undefined,
        undefined,
      ])
      editor.press('undo')
      expect(JSON.parse(JSON.stringify(core.design()))).toEqual(JSON.parse(before))
    })
  })
})
