import { afterEach, describe, expect, it } from 'vitest'

import type { Design, DesignInput, Point } from '@dazbee/schema'

import { type Frame, pageFrames } from '../../canvas/frames.ts'
import { idsOf, pairsIn } from '../../selection.ts'
import { type TestEditor, testEditor } from '../../test-editor.ts'
import { dropHarness, gridHarness, harness as harness_3 } from './test-auto-layout-drag.ts'
import { harness, LINKED, MASKED, SQUARE, TALL } from './test-select-press.ts'
import { harness as harness_1 } from './test-transform-drag.ts'
import { TWO_FRAMES } from './test-two-frames.ts'

describe('select-press', () => {
  describe('editorSelectPress', () => {
    describe('press across frames', () => {
      it('adds a linked copy in another frame with Shift, and takes it out again', () => {
        const { selection, pressIn } = harness(null, LINKED)
        selection.select(['box'], SQUARE.id)
        pressIn(TALL, { x: 650, y: 150 }, true)
        expect(selection.current()).toEqual([...pairsIn('sq', ['box']), ...pairsIn('tall', ['tall-box'])])
        expect(pressIn(TALL, { x: 650, y: 150 }, true)).toBeNull()
        expect(selection.current()).toEqual(pairsIn('sq', ['box']))
      })
    })

    describe('press', () => {
      it('selects the top-level layer under the press, ending typing, and starts moving it', () => {
        const { selection, press, log } = harness()
        expect(press({ x: 115, y: 125 })).toEqual({ kind: 'move' })
        expect(selection.current()).toEqual(pairsIn('sq', ['card']))
        expect(log).toEqual(['stop typing', 'hold', 'press move card'])
      })

      it('adds a layer to the selection with Shift, or takes it out again', () => {
        const { selection, press } = harness()
        selection.select(['box'], SQUARE.id)
        expect(press({ x: 115, y: 125 }, true)).toEqual({ kind: 'move' })
        expect(idsOf(selection.current())).toEqual(['box', 'card'])
        expect(press({ x: 115, y: 125 }, true)).toBeNull()
        expect(idsOf(selection.current())).toEqual(['box'])
      })

      it("starts a marquee on a frame's empty area, letting the selection and the group gone into go", () => {
        const { selection, press, log } = harness()
        selection.enter('card')
        selection.select(['dot'], SQUARE.id)
        expect(press({ x: 900, y: 900 })).toEqual({
          kind: 'marquee',
          from: { x: 900, y: 900 },
          to: { x: 900, y: 900 },
          base: [],
        })
        expect(selection.current()).toBeNull()
        expect(selection.entered()).toBeNull()
        expect(log).toEqual(['stop typing', 'hold'])
      })
    })

    describe('a selected mask, in the test editor', () => {
      it('moves alone from a press in its box, what it masks staying, in one undo step, and a click there selects its group', async () => {
        const editor = await testEditor(MASKED)
        const { core, mouse } = editor
        const before = JSON.stringify(core.design())
        core.select(['mask'])
        core.redraw()
        // In its middle, where the rect it masks is drawn.
        const at = core.stagePoint(300, 750, 'sq')
        mouse.drag(at, core.stagePoint(400, 800, 'sq'))
        expect(core.design().nodes.mask?.props).toMatchObject({ x: 200, y: 650, width: 400, height: 300 })
        expect(core.design().nodes.photo?.props).toMatchObject({ x: 100, y: 600, width: 400, height: 300 })
        expect(core.selection()).toEqual(['mask'])
        editor.press('undo')
        expect(JSON.stringify(core.design())).toBe(before)
        core.select(['mask'])
        core.redraw()
        mouse.click(at.x, at.y)
        expect(core.selection()).toEqual(['masked'])
        expect(JSON.stringify(core.design())).toBe(before)
        editor.end()
      })
    })
  })
})

describe('move-drag', () => {
  describe('editorMoveDrag', () => {
    describe('pressMove and move', () => {
      it('moves the layers by whole pixels as one undo step called move, gathering what they snap to once', () => {
        const { drag, session, log, frame, boxOf } = harness_1()
        const move = drag.pressMove(frame, [], { x: 150, y: 150 }, ['a'])
        expect(session.inGesture()).toBe(true)
        expect(drag.snapWork()).toMatchObject({ gathered: 1, moves: 0 })
        drag.drag(move, { x: 160.4, y: 170.6 }, false, false, false)
        expect(boxOf('a')).toMatchObject({ x: 110, y: 121 })
        expect(drag.snapWork().moves).toBe(0)
        drag.drag(move, { x: 170, y: 190 }, false, false, false)
        drag.release(move)
        expect(log).toEqual(['hug a'])
        expect(session.inGesture()).toBe(false)
        expect(session.undoName()).toBe('move')
        session.undo()
        expect(boxOf('a')).toMatchObject({ x: 100, y: 100 })
      })

      it('drops the layers into the flow of a laid-out box under the pointer where the line shows, as one undo step', () => {
        const { drag, session, frame, log } = harness_1()
        const move = drag.pressMove(frame, [], { x: 150, y: 150 }, ['a'])
        drag.drag(move, { x: 300, y: 300 }, false, false, false)
        expect(move.drop).toBeNull()
        drag.drag(move, { x: 300, y: 550 }, false, false, false)
        expect(move.drop).toMatchObject({ boxId: 'row', slot: 1, near: { id: 'c', after: true } })
        drag.release(move)
        expect(session.design().nodes.a?.parentId).toBe('row')
        expect(log).toEqual(['hug a'])
        session.undo()
        expect(session.design().nodes.a).toMatchObject({ parentId: 'sq', props: { x: 100, y: 100 } })
      })

      it('moves a layer released with the pointer over the other frame into it, kept where it is drawn on the page, as one undo step called move', () => {
        const { drag, session, frame, copies } = harness_1()
        const was = JSON.stringify(session.design())
        const before = copies()
        const move = drag.pressMove(frame, [], { x: 150, y: 150 }, ['a'])
        // 1400 across the square is over the wide frame, which starts 1280 across the page.
        drag.drag(move, { x: 1400, y: 150 }, false, false, false)
        expect(move.target?.id).toBe('wide')
        expect(move.drop).toBeNull()
        drag.release(move)
        const a = session.design().nodes.a
        expect(a?.parentId).toBe('wide')
        expect(a?.props).toMatchObject({ x: 1350 - 1280, y: 100 })
        // The wide frame holds a copy of it already: it takes a new link id there.
        expect(a?.link).not.toBe('a')
        expect(copies()).toEqual(before)
        expect(session.undoName()).toBe('move')
        session.undo()
        expect(JSON.stringify(session.design())).toBe(was)
      })

      it('moves the selected copies of other frames by the same amount, in the same undo step', () => {
        const { drag, session, log, frame, boxOf } = harness_1()
        const wide = pageFrames(session.design(), 'p1').frames[1] as Frame
        const move = drag.pressMove(
          frame,
          [],
          { x: 150, y: 150 },
          ['a'],
          [{ frame: wide, around: [], ids: ['wide-a'] }],
        )
        drag.drag(move, { x: 160.4, y: 170.6 }, false, false, false)
        expect(boxOf('wide-a')).toMatchObject({ x: 110, y: 121 })
        drag.drag(move, { x: 130, y: 190 }, true, false, false)
        expect(boxOf('a')).toMatchObject({ x: 100, y: 140 })
        expect(boxOf('wide-a')).toMatchObject({ x: 100, y: 140 })
        drag.release(move)
        expect(log).toEqual(['hug a,wide-a'])
        session.undo()
        expect([boxOf('a'), boxOf('wide-a')]).toMatchObject([
          { x: 100, y: 100 },
          { x: 100, y: 100 },
        ])
      })

      it('keeps a move to one axis with Shift', () => {
        const { drag, frame, boxOf } = harness_1()
        const move = drag.pressMove(frame, [], { x: 150, y: 150 }, ['a'])
        drag.drag(move, { x: 180, y: 160 }, true, false, false)
        expect(boxOf('a')).toMatchObject({ x: 130, y: 100 })
      })

      it('puts the layers back and drops nothing when its step is cancelled, as Escape cancels it, over a flow they would drop into', () => {
        const { drag, session, frame, boxOf } = harness_1()
        // An edit before the press, the undo step the cancel must leave on top.
        session.run('node.update', { ids: ['b'], patch: { x: 420 } })
        const before = JSON.stringify(session.design())
        const undoable = session.canUndo()
        const move = drag.pressMove(frame, [], { x: 150, y: 150 }, ['a'])
        drag.drag(move, { x: 300, y: 550 }, false, false, false)
        expect(move.drop).toMatchObject({ boxId: 'row' })
        expect(boxOf('a')).toMatchObject({ x: 250, y: 500 })
        move.step.cancel()
        expect(JSON.stringify(session.design())).toBe(before)
        expect(session.design().nodes.a?.parentId).toBe('sq')
        expect(session.inGesture()).toBe(false)
        expect(session.canUndo()).toBe(undoable)
        expect(session.undoName()).toBe('edit')
      })
    })

    describe('Alt: copies', () => {
      /** The harness_1 with `a` selected and pressed on, a deep copy of the design then, and the layers made since. */
      function pressed(ids = ['a']) {
        const h = harness_1()
        h.selection.select(ids, h.frame.id)
        const before = JSON.parse(JSON.stringify(h.session.design())) as object
        const made = () =>
          Object.keys(h.session.design().nodes).filter((id) => !(id in (before as { nodes: object }).nodes))
        const move = h.drag.pressMove(h.frame, [], { x: 150, y: 150 }, ids)
        return { ...h, before, made, move }
      }

      it('with Alt, leaves the layers where they were and moves copies of them, selected, as one undo step called duplicate', () => {
        const { drag, session, selection, boxOf, before, made, move } = pressed()
        drag.drag(move, { x: 450, y: 450 }, false, true, false)
        const [copy = ''] = made()
        expect(made()).toHaveLength(1)
        expect(boxOf('a')).toMatchObject({ x: 100, y: 100 })
        expect(boxOf(copy)).toMatchObject({ x: 400, y: 400 })
        expect(idsOf(selection.current())).toEqual([copy])
        drag.release(move)
        expect(session.undoName()).toBe('duplicate')
        session.undo()
        expect(session.design()).toEqual(before)
      })
    })
  })
})

describe('move-drag-across', () => {
  type Box = { x: number; y: number; width: number; height: number }

  const editors: TestEditor[] = []
  const closing: (() => Promise<void>)[] = []
  afterEach(async () => {
    for (const e of editors.splice(0)) e.end()
    for (const close of closing.splice(0)) await close()
  })

  async function open(design: DesignInput = TWO_FRAMES) {
    const e = await testEditor(design)
    editors.push(e)
    return e
  }
  /** The frame that holds a layer now. */
  function frameOf(design: Design, id: string): string {
    let up = design.nodes[id]?.parentId ?? ''
    while (design.nodes[up]) up = design.nodes[up]?.parentId ?? ''
    return up
  }
  /** A layer's box as drawn, on the page. */
  function onPage(e: TestEditor, id: string): Box {
    const design = e.core.design()
    const frame = design.frames[frameOf(design, id)] as { x: number; y: number }
    const box = e.modules.boxes.boxIn(id) as Box
    return { ...box, x: frame.x + box.x, y: frame.y + box.y }
  }
  /** The middle of a layer as drawn, as a stage point. */
  function middle(e: TestEditor, id: string): Point {
    const box = e.modules.boxes.boxIn(id) as Box
    return e.core.stagePoint(box.x + box.width / 2, box.y + box.height / 2, frameOf(e.core.design(), id))
  }
  /** A point of a frame as a stage point. */
  const at = (e: TestEditor, frame: string, x: number, y: number) => e.core.stagePoint(x, y, frame)
  /** The layers a frame or layer holds, in the order they are drawn. */
  function holds(e: TestEditor, parent: string) {
    return Object.entries(e.core.design().nodes)
      .filter(([, node]) => node.parentId === parent)
      .sort(([, a], [, b]) => (a.index < b.index ? -1 : a.index > b.index ? 1 : 0))
      .map(([id]) => id)
  }
  /** Selects a layer and drags it from its middle to a point of a frame. */
  function dragTo(e: TestEditor, ids: string[], frame: string, x: number, y: number, grab = middle(e, ids[0] ?? '')) {
    e.core.select(ids)
    e.mouse.drag(grab, at(e, frame, x, y), { steps: 8 })
  }
  /** Expects a box on the page within 1 px of another. */
  function near(box: Box, to: Box) {
    for (const key of ['x', 'y', 'width', 'height'] as const)
      expect(Math.abs(box[key] - to[key]), key).toBeLessThanOrEqual(1)
  }

  describe('a move drag onto another frame', () => {
    it('moves a free layer into the frame under the pointer, kept where it was dropped, its link id kept, as one undo step', async () => {
      const e = await open()
      const before = JSON.stringify(e.core.design())
      const was = onPage(e, 'rect')
      dragTo(e, ['rect'], 'B', 50, 50)
      const design = e.core.design()
      expect(design.nodes.rect).toMatchObject({ parentId: 'B', link: 'rect' })
      expect(holds(e, 'B').at(-1)).toBe('rect')
      near(onPage(e, 'rect'), { ...was, x: 500 + 50 - was.width / 2, y: 50 - was.height / 2 })
      expect(e.core.undoName()).toBe('move')
      const after = JSON.stringify(design)
      e.press('undo')
      expect(JSON.stringify(e.core.design())).toBe(before)
      e.press('redo')
      expect(JSON.stringify(e.core.design())).toBe(after)
    })

    it('judges the frame by where Shift carries the pressed spot, so a layer kept to one axis never lands in a frame it is off', async () => {
      const e = await open()
      /** Drags a layer from its middle with Shift held once it is pressed. */
      const shiftDrag = (id: string, to: Point) => {
        e.core.select([id])
        const from = middle(e, id)
        e.mouse.move(from.x, from.y)
        e.mouse.down()
        e.keys.down('Shift')
        e.mouse.move(to.x, to.y, { steps: 8 })
        e.mouse.up()
        e.keys.up('Shift')
      }
      // Further up than across: Shift keeps the layer in A's column while the pointer is over B.
      shiftDrag('inbox', at(e, 'B', 5, 4))
      expect(e.core.design().nodes.inbox?.parentId).toBe('fbox')
      expect(e.modules.boxes.boxIn('inbox')).toMatchObject({ x: 310 })
      // Further across than down: the pressed spot is carried into B, and the layer lands there.
      shiftDrag('rect', at(e, 'B', 50, 90))
      expect(e.core.design().nodes.rect?.parentId).toBe('B')
      expect(onPage(e, 'rect')).toMatchObject({ x: 520, y: 20 })
    })

    it('drops a layer released over a row of the frame into its flow at the place under the pointer, the line shown there', async () => {
      const e = await open()
      e.core.select(['rect'])
      const [b1, b2] = [middle(e, 'b1'), middle(e, 'b2')]
      const from = middle(e, 'rect')
      e.mouse.move(from.x, from.y)
      e.mouse.down()
      e.mouse.move((b1.x + b2.x) / 2 + 1, b1.y, { steps: 8 })
      const gesture = e.modules.pointer.gesture()
      expect(gesture).toMatchObject({ kind: 'move', target: { id: 'B' }, drop: { boxId: 'brow', slot: 1 } })
      e.mouse.up()
      expect(holds(e, 'brow')).toEqual(['b1', 'rect', 'b2', 'b3'])
      expect(e.core.design().nodes.rect?.link).toBe('rect')
    })

    it('leaves the layer in its frame where it was on Escape, or when the browser takes the drag away, with no undo step', async () => {
      for (const end of ['escape', 'cancel'] as const) {
        const e = await open()
        const before = JSON.stringify(e.core.design())
        e.core.select(['rect'])
        const from = middle(e, 'rect')
        const to = at(e, 'B', 50, 50)
        e.mouse.move(from.x, from.y)
        e.mouse.down()
        e.mouse.move(to.x, to.y, { steps: 8 })
        if (end === 'escape') e.keys.press('Escape')
        else
          e.core.input.pointer({
            type: 'pointercancel',
            at: to,
            button: 0,
            detail: 0,
            shiftKey: false,
            altKey: false,
            ctrlKey: false,
            metaKey: false,
            pointerType: 'mouse',
          })
        e.core.redraw()
        expect(e.core.design().nodes.rect?.parentId, end).toBe('A')
        if (end === 'escape') expect(JSON.stringify(e.core.design())).toBe(before)
        expect(e.core.undoName(), end).toBe(end === 'escape' ? null : 'move')
      }
    })

    it('with Alt, leaves the originals and lands copies in the frame, selected, each keeping its original’s link id there, as one duplicate step', async () => {
      const e = await open()
      const before = JSON.stringify(e.core.design())
      e.core.select(['grp'])
      e.mouse.drag(middle(e, 'grp'), at(e, 'B', 200, 60), { steps: 8, alt: true })
      const design = e.core.design()
      const [copy = ''] = e.core.selection()
      expect(copy).not.toBe('grp')
      expect(design.nodes.grp?.parentId).toBe('A')
      expect(design.nodes[copy]).toMatchObject({ parentId: 'B', link: 'grp' })
      const inside = holds(e, copy).map((id) => design.nodes[id]?.link)
      // B holds g1's link already: that copy takes a new one; g2's keeps its original's.
      expect(inside[0]).not.toBe('g1')
      expect(inside[1]).toBe('g2')
      expect(e.modules.selection.current()).toEqual([{ id: copy, frameId: 'B' }])
      expect(e.core.undoName()).toBe('duplicate')
      e.press('undo')
      expect(JSON.stringify(e.core.design())).toBe(before)
    })
  })
})

describe('auto-layout-drag', () => {
  describe('editorAutoLayoutDrag', () => {
    describe('press', () => {
      it('starts a drag of layers all in one flow, as one undo step', () => {
        const { reorder, session, frame } = harness_3()
        const drag = reorder.press(frame, [], { x: 125, y: 125 }, ['one'])
        expect(drag).toMatchObject({ kind: 'reorder', parentId: 'row', roots: ['one'], moved: false, outside: false })
        expect(drag?.boxes.get('one')).toMatchObject({ x: 100, y: 100 })
        expect(session.inGesture()).toBe(true)
      })
    })

    describe('drag', () => {
      it('follows the point to its place in the flow, or out of it', () => {
        const { reorder, frame } = harness_3()
        const drag = reorder.press(frame, [], { x: 125, y: 125 }, ['one'])
        if (!drag) throw new Error('no drag')
        reorder.drag(drag, { x: 240, y: 125 }, false)
        expect(drag).toMatchObject({ moved: true, slot: 2, near: { id: 'three', after: true }, outside: false })
        reorder.drag(drag, { x: 160, y: 125 }, false)
        expect(drag).toMatchObject({ slot: 0, near: { id: 'two', after: false } })
        reorder.drag(drag, { x: 500, y: 125 }, false)
        expect(drag.outside).toBe(true)
      })
    })

    describe('dropAt', () => {
      it('finds the laid-out box under a point that the layers are not in, and their place in its flow', () => {
        const { reorder, frame } = dropHarness()
        expect(reorder.dropAt(frame, { x: 625, y: 160 }, ['free'])).toMatchObject({
          boxId: 'col',
          slot: 1,
          near: { id: 'x2', after: false },
        })
        expect(reorder.dropAt(frame, { x: 625, y: 390 }, ['free'])).toMatchObject({
          slot: 2,
          near: { id: 'x2', after: true },
        })
      })
    })

    describe('release', () => {
      it('drops the layers into their new place in the flow, one undo step called move, leaving the copies in the other frame be', () => {
        const { reorder, session, log, frame, order, wideCopies } = harness_3()
        const copies = wideCopies()
        const drag = reorder.press(frame, [], { x: 125, y: 125 }, ['one'])
        if (!drag) throw new Error('no drag')
        reorder.drag(drag, { x: 240, y: 125 }, false)
        reorder.release(drag)
        expect(order()).toEqual(['two', 'three', 'one'])
        expect(wideCopies()).toEqual(copies)
        expect(log).toEqual(['hug one'])
        expect(session.inGesture()).toBe(false)
        expect(session.undoName()).toBe('move')
        session.undo()
        expect(order()).toEqual(['one', 'two', 'three'])
      })

      it("takes the layers out of the box to the frame's top level, where they were dropped; the copies in the other frame stay", () => {
        const { reorder, session, frame, order, wideCopies } = harness_3()
        const copies = wideCopies()
        const drag = reorder.press(frame, [], { x: 125, y: 125 }, ['one'])
        if (!drag) throw new Error('no drag')
        reorder.drag(drag, { x: 525, y: 325 }, false)
        reorder.release(drag)
        expect(order()).toEqual(['two', 'three'])
        expect(session.design().nodes.one?.parentId).toBe('sq')
        expect(session.design().nodes.one?.props).toMatchObject({ x: 500, y: 300 })
        expect(wideCopies()).toEqual(copies)
      })
    })

    describe('nudge', () => {
      it('moves layers one place along the flow, as one undo step', () => {
        const { reorder, session, order } = harness_3()
        reorder.nudge(['one'], 1, 0, session.design())
        expect(order()).toEqual(['two', 'one', 'three'])
        reorder.nudge(['one'], -1, 0, session.design())
        expect(order()).toEqual(['one', 'two', 'three'])
      })

      it('in a grid, moves a layer one place with Left and Right, and a row of places with Up and Down', () => {
        const { reorder, session, log, order } = gridHarness()
        reorder.nudge(['one'], 0, 1, session.design())
        expect(order()).toEqual(['two', 'three', 'one'])
        reorder.nudge(['one'], 0, -10, session.design())
        expect(order()).toEqual(['one', 'two', 'three'])
        reorder.nudge(['one'], 1, 0, session.design())
        expect(order()).toEqual(['two', 'one', 'three'])
        reorder.nudge(['one'], 0, 1, session.design())
        reorder.nudge(['two'], 0, -1, session.design())
        expect(log).toEqual(['flowEnd', 'flowEnd'])
        expect(order()).toEqual(['two', 'one', 'three'])
      })
    })
  })
})
