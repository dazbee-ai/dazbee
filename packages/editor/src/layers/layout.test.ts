import { describe, expect, it } from 'vitest'

import type { Design, DesignInput } from '@dazbee/schema'

import { type Frame, pageFrames } from '../canvas/frames.ts'
import { editorSelection, idsOf, pairsIn } from '../selection.ts'
import { FLOW, harness } from '../test-actions.ts'
import { resizedBoxes, scalingTexts, sizingPatches, switchSizing } from './resize.ts'
import { DESIGN, sessionOf, testBoxes } from './test-boxes.ts'
import { type Box } from './transform.ts'

describe('boxes', () => {
  function harness(zoom = 1) {
    const session = sessionOf(DESIGN)
    const frames = pageFrames(session.design(), 'p1').frames
    const selection = editorSelection({ drawn: () => session.design(), frames: () => frames, changed: () => {} })
    const boxes = testBoxes(session, selection, frames, { a1: { width: 400, height: 400 } }, undefined, () => zoom)
    const [square, wide] = frames as [Frame, Frame]
    return { session, selection, frames, boxes, square, wide }
  }

  describe('editorBoxes', () => {
    describe('boxIn', () => {
      it('takes the box auto layout gives a layer in a flow, from the scene', () => {
        const { boxes } = harness()
        expect(boxes.boxIn('a')).toMatchObject({ x: 100, y: 500, width: 50, height: 50 })
        expect(boxes.boxIn('b')).toMatchObject({ x: 160, y: 500, width: 60, height: 50 })
      })
    })

    describe('drawnBoxOf', () => {
      it('turns a layer with the containers it is in', () => {
        const { boxes, square } = harness()
        const drawn = boxes.drawnBoxOf(square, 'inside')
        expect(drawn?.rotation).toBe(90)
        expect(drawn?.x).toBeCloseTo(780)
        expect(drawn?.y).toBeCloseTo(100)
        expect(boxes.drawnBoxOf(square, 'dot')).toEqual({ x: 110, y: 120, width: 30, height: 40, rotation: 0 })
      })
    })

    describe('selectionBox', () => {
      it("is one layer's own box, or the box around several, with where it is drawn and its containers", () => {
        const { selection, boxes, square } = harness()
        expect(boxes.selectionBox()).toBeNull()
        selection.select(['inside'], square.id)
        expect(boxes.selectionBox()).toMatchObject({
          frame: square,
          box: { x: 600, y: 100, width: 20, height: 20, rotation: 0 },
          drawn: { rotation: 90 },
          around: [{ x: 600, y: 100, rotation: 90 }],
        })
        selection.select(['dot', 'zig'], square.id)
        expect(boxes.selectionBox()?.box).toEqual({ x: 100, y: 120, width: 100, height: 680, rotation: 0 })
      })
    })

    describe('handlesFor', () => {
      it('gives every handle, none while locked, and no top or bottom one to text that grows with its words', () => {
        const { selection, boxes, square } = harness()
        expect(boxes.handlesFor()).toEqual([])
        selection.select(['dot'], square.id)
        expect(boxes.handlesFor()).toHaveLength(8)
        selection.select(['label'], square.id)
        expect(boxes.handlesFor()).toEqual(['nw', 'ne', 'e', 'se', 'sw', 'w'])
        selection.select(['pin'], square.id)
        expect(boxes.handlesFor()).toEqual([])
      })
    })

    describe('snapBoxes', () => {
      const TURNED = { x: 600, y: 100, width: 200, height: 200, rotation: 90 }
      const NONE = { width: false, height: false }

      it('in a turned group, gives the layers beside in its space and the group as it fits them, and nothing of the frame', () => {
        const { boxes, square, session } = harness()
        // The group's only layer sets each of its sides: nothing of the group is left.
        expect(boxes.snapBoxes(square, ['inside'], [TURNED])).toEqual({
          parent: 'turned',
          beside: [],
          within: [],
          guides: [],
        })
        session.run('node.create', {
          id: 'beside',
          parentId: 'turned',
          layer: {
            type: 'graphic',
            name: 'Beside',
            props: { x: 700, y: 200, width: 40, height: 40, rotation: 45, shape: { kind: 'rect' } },
          },
        })
        // The layer beside by the box around it as it is turned in the group, which the group fits alone.
        const found = boxes.snapBoxes(square, ['inside'], [TURNED])
        const around = {
          x: expect.closeTo(691.72, 2) as number,
          y: expect.closeTo(191.72, 2) as number,
          width: expect.closeTo(56.57, 2) as number,
          height: expect.closeTo(56.57, 2) as number,
        }
        expect(found?.beside).toEqual([{ ...around, rotation: 0 }])
        expect(found?.within).toEqual([{ ...around, follows: NONE }])
      })
    })

    describe('storedBoxes', () => {
      it('stores a place inside a group the flow moved less how far it moved it, what a container given its place holds under that place', () => {
        const { session, boxes } = harness()
        session.run('node.move', { id: 'card', parentId: 'row' })
        // The row draws the card at 230,500, 130 right and 400 down of where it is stored.
        expect(boxes.storedBoxes(new Map([['dot', { x: 300 }]]))).toEqual(new Map([['dot', { x: 170 }]]))
        expect(
          boxes.storedBoxes(
            new Map([
              ['card', { x: 230, y: 500 }],
              ['dot', { x: 240, y: 520 }],
            ]),
          ),
        ).toEqual(
          new Map([
            ['card', { x: 230, y: 500 }],
            ['dot', { x: 240, y: 520 }],
          ]),
        )
        expect(boxes.storedBoxes(new Map([['pin', { x: 600, y: 700, width: 10 }]]), 'card')).toEqual(
          new Map([['pin', { x: 470, y: 300, width: 10 }]]),
        )
        expect(boxes.storedBoxes(new Map([['pin', { x: 600 }]]))).toEqual(new Map([['pin', { x: 600 }]]))
      })
    })

    describe('target', () => {
      it('picks the top-level layer, a selected layer the press is in, or what is directly in the group gone into', () => {
        const { selection, boxes, square, wide } = harness()
        expect(boxes.target('dot', square.id)).toBe('card')
        selection.select(['dot'], square.id)
        expect(boxes.target('dot', square.id)).toBe('dot')
        expect(boxes.target('wide-dot', wide.id)).toBe('wide-card')
        selection.select([], square.id)
        selection.enter('card')
        expect(boxes.target('dot', square.id)).toBe('dot')
        expect(boxes.target('inside', square.id)).toBe('turned')
      })
    })
  })
})

describe('box-layout', () => {
  const copy = (design: Design) => JSON.parse(JSON.stringify(design)) as Design
  const layoutOf = (design: Design, id: string) => {
    const node = design.nodes[id]
    return node?.type === 'box' ? node.props.layout : undefined
  }

  describe('editorBoxLayout', () => {
    describe('setLayout', () => {
      it('keeps every drawn box, its own included, as a Fit box that grew since it was made goes Free', () => {
        const { session, selection, boxes, frame, boxLayout } = harness(false, FLOW)
        // The hugging row, laid out in the flow, grows round a bigger square, far past its stored 10 × 10.
        session.run('node.update', { ids: ['inHug'], patch: { width: 200, height: 100 } })
        for (const id of ['hugging', 'flow']) {
          const before = copy(session.design())
          selection.select([id], frame.id)
          expect(boxLayout.setLayout('free')).toBe('set')
          const after = session.design()
          expect(layoutOf(after, id)).toBeUndefined()
          expect(boxes.drawnAlike(frame.id, before, after)).toBe(true)
          expect(after.nodes[id]?.props.sizing).toEqual({ width: 'fixed', height: 'fixed' })
          session.undo()
          expect(layoutOf(session.design(), id)).toBeDefined()
          session.redo()
          expect(boxes.drawnAlike(frame.id, before, session.design())).toBe(true)
          session.undo()
        }
        expect(boxes.drawnBoxOf(frame, 'hugging')).toMatchObject({ width: 260, height: 160 })
      })

      it('lays out the selected boxes in every frame as one undo step, leaving other layers alone', () => {
        const { session, selection, frame, wide, boxLayout } = harness()
        session.run('node.box', { ids: ['a'], id: 'square-box' })
        session.run('node.box', { ids: ['wide-a'], id: 'wide-box' })
        selection.selectAcross([...pairsIn(frame.id, ['square-box', 'b']), ...pairsIn(wide.id, ['wide-box'])])
        const before = session.design()
        expect(boxLayout.setLayout('grid')).toBe('set')
        for (const id of ['square-box', 'wide-box']) expect(layoutOf(session.design(), id)?.direction).toBe('grid')
        expect(session.design().nodes.b).toBe(before.nodes.b)
        session.undo()
        expect(session.design()).toEqual(before)
      })
    })
    describe('layOutInPlace and wrapInLayout', () => {
      const sizingOf = (design: Design, id: string) => design.nodes[id]?.props.sizing

      it('lays one Free box out itself, no box made and the box kept where it starts, its row read off its layers, at Fit both ways', () => {
        const { session, boxLayout } = harness()
        session.run('node.box', { ids: ['a', 'c'], id: 'free' })
        const before = Object.keys(session.design().nodes).length
        boxLayout.layOutInPlace('free')
        const after = session.design()
        expect(layoutOf(after, 'free')?.direction).toBe('row')
        expect(sizingOf(after, 'free')).toEqual({ width: 'hug', height: 'hug' })
        expect(Object.keys(after.nodes)).toHaveLength(before)
        expect(after.nodes.a?.parentId).toBe('free')
        expect(after.nodes.free?.props).toMatchObject({ x: 100, y: 100 })
      })
    })
    describe('the layout keys', () => {
      it('goes back to Free with Alt+Shift+A, every layer, and the box, kept where and as big as they are drawn', () => {
        const { actions, session, selection, boxes, frame } = harness(false, FLOW)
        // A group the flow places away from where it is stored, and the box in the flow fitting its square.
        session.run('node.group', { ids: ['a', 'b'], id: 'pair', name: 'Pair' })
        session.run('node.move', { id: 'pair', parentId: 'flow' })
        for (const id of ['hugging', 'flow']) {
          const before = JSON.parse(JSON.stringify(session.design())) as Design
          selection.select([id], frame.id)
          expect(actions.perform('layoutFree')).toBe(true)
          expect(session.design().nodes[id]?.props).not.toHaveProperty('layout')
          expect(boxes.drawnAlike(frame.id, before, session.design())).toBe(true)
          session.undo()
          expect(session.design().nodes[id]?.props).toHaveProperty('layout')
          session.redo()
          expect(boxes.drawnAlike(frame.id, before, session.design())).toBe(true)
          session.undo()
        }
      })

      it('wraps two shapes side by side in a new row with Shift+A, its gap and alignment read off them and nothing moved', () => {
        const { actions, session, selection, boxes, frame } = harness()
        const shape = (id: string, x: number, width: number, height: number) =>
          session.run('node.create', {
            id,
            parentId: 'sq',
            layer: { type: 'graphic', name: id, props: { x, y: 600, width, height, shape: { kind: 'rect' } } },
          })
        // Tops lined up, 40 apart.
        shape('e', 120, 200, 160)
        shape('f', 360, 120, 100)
        selection.select(['e', 'f'], frame.id)
        const before = copy(session.design())
        expect(actions.perform('autoLayout')).toBe(true)
        const after = session.design()
        const [made = ''] = idsOf(selection.current())
        expect([after.nodes.e?.parentId, after.nodes.f?.parentId]).toEqual([made, made])
        expect(after.nodes[made]?.props).toMatchObject({
          layout: { direction: 'row', gap: 40, align: 'start' },
          sizing: { width: 'hug', height: 'hug' },
        })
        expect(boxes.drawnAlike(frame.id, before, after)).toBe(true)
        expect(boxes.drawnBoxOf(frame, made)).toEqual({ x: 120, y: 600, width: 360, height: 160, rotation: 0 })
      })
    })
  })
})

describe('resize', () => {
  const STYLE = { fontFamily: 'Noto Sans', fontSize: 20, color: '#000000FF' }
  const rect = (
    parentId: string,
    index: string,
    box: { x: number; y: number; width: number; height: number; rotation?: number },
  ) => ({
    type: 'graphic' as const,
    parentId,
    index,
    name: 'Rect',
    props: { ...box, shape: { kind: 'rect' as const } },
  })
  const text = (parentId: string, index: string, boxMode: 'fixed' | 'autoWidth' | 'autoHeight') => ({
    type: 'text' as const,
    parentId,
    index,
    name: 'Text',
    props: { x: 0, y: 0, width: 100, height: 24, text: 'Hi', boxMode, style: STYLE },
  })
  const row = (parentId: string) => ({
    type: 'box' as const,
    parentId,
    index: 'a2',
    name: 'Row',
    props: { x: 0, y: 200, width: 300, height: 100, layout: { direction: 'row' as const } },
  })
  /**
   * One page with a square frame and a wide one. The square holds a group with a text and a rect, a
   * box holding a text, a row laid out by auto layout holding a rect, a text that grows with its
   * words, and one whose style is locked; the wide frame holds copies of the row, its rect and the
   * text that grows.
   */
  const DESIGN: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: {
      sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
      wide: { pageId: 'p1', name: 'Wide', width: 1200, height: 628, x: 1280, y: 0, order: 'a1' },
    },
    nodes: {
      group: {
        type: 'group',
        parentId: 'sq',
        link: 'group',
        index: 'a0',
        name: 'Group',
        props: { x: 0, y: 0, width: 100, height: 100 },
      },
      grouped: { ...text('group', 'a0', 'fixed'), link: 'grouped' },
      inGroup: { ...rect('group', 'a1', { x: 50, y: 50, width: 50, height: 50 }), link: 'inGroup' },
      card: {
        type: 'box',
        parentId: 'sq',
        link: 'card',
        index: 'a1',
        name: 'Card',
        props: { x: 0, y: 0, width: 100, height: 100 },
      },
      framed: { ...text('card', 'a0', 'fixed'), link: 'framed' },
      row: { ...row('sq'), link: 'row' },
      flowing: { ...rect('row', 'a0', { x: 0, y: 200, width: 50, height: 50 }), link: 'flowing' },
      grows: { ...text('sq', 'a3', 'autoWidth'), link: 'grows' },
      styled: { ...text('sq', 'a4', 'fixed'), link: 'styled', lock: { style: true } },
      'wide-row': { ...row('wide'), link: 'row' },
      'wide-flowing': { ...rect('wide-row', 'a0', { x: 0, y: 200, width: 50, height: 50 }), link: 'flowing' },
      'wide-grows': { ...text('wide', 'a3', 'autoWidth'), link: 'grows' },
    },
  }
  const box = (x: number, y: number, width: number, height: number, rotation = 0): Box => ({
    x,
    y,
    width,
    height,
    rotation,
  })

  /** A session over the design. */
  function harness() {
    const session = sessionOf(DESIGN)
    const prop = (id: string, key: string) => (session.design().nodes[id]?.props as Record<string, unknown>)[key]
    /** The wide frame's copies as they are now. */
    const copies = () => Object.entries(session.design().nodes).filter(([id]) => id.startsWith('wide-'))
    return { session, prop, copies }
  }

  describe('resizedBoxes', () => {
    it('gives one root the new box itself, and scales several within it', () => {
      const { session } = harness()
      const one = resizedBoxes(
        session.design(),
        ['grows'],
        new Map([['grows', box(0, 0, 100, 24)]]),
        box(0, 0, 100, 24),
        box(0, 0, 200, 48),
      )
      expect(one.get('grows')).toEqual(box(0, 0, 200, 48))
      const start = new Map([
        ['grows', box(0, 0, 50, 50)],
        ['styled', box(50, 50, 50, 50)],
      ])
      const several = resizedBoxes(
        session.design(),
        ['grows', 'styled'],
        start,
        box(0, 0, 100, 100),
        box(0, 0, 200, 200),
      )
      expect(several.get('grows')).toEqual(box(0, 0, 100, 100))
      expect(several.get('styled')).toEqual(box(100, 100, 100, 100))
    })

    it("scales a group's layers with it, and with `keep` keeps a box's where they are", () => {
      const { session } = harness()
      const group = resizedBoxes(
        session.design(),
        ['group'],
        new Map([
          ['group', box(0, 0, 100, 100)],
          ['inGroup', box(50, 50, 50, 50)],
        ]),
        box(0, 0, 100, 100),
        box(0, 0, 200, 200),
      )
      expect(group.get('inGroup')).toEqual(box(100, 100, 100, 100))
      const card = resizedBoxes(
        session.design(),
        ['card'],
        new Map([
          ['card', box(0, 0, 100, 100)],
          ['framed', box(10, 10, 50, 24)],
        ]),
        box(0, 0, 100, 100),
        box(-100, 0, 200, 100),
        true,
      )
      expect(card.get('card')).toEqual(box(-100, 0, 200, 100))
      expect(card.get('framed')).toEqual(box(10, 10, 50, 24))
    })
  })

  describe('scalingTexts', () => {
    it('gives the text a corner scales, selected or in a group, with its sizes', () => {
      const { session } = harness()
      const texts = scalingTexts(session.design(), ['group', 'grows', 'card'], 'se')
      expect([...texts.keys()]).toEqual(['grouped', 'grows'])
      expect(texts.get('grows')).toMatchObject({ style: STYLE, runs: [] })
    })
  })

  describe('switchSizing', () => {
    it('fixes the axes a resize drags: text that grows with its words gets a box, its copy in the other frame not', () => {
      const { session, prop, copies } = harness()
      const before = copies()
      switchSizing(session, ['grows'], 'e', session.design(), new Map())
      expect(prop('grows', 'boxMode')).toBe('autoHeight')
      switchSizing(session, ['grows'], 's', session.design(), new Map())
      expect(prop('grows', 'boxMode')).toBe('fixed')
      expect(copies()).toEqual(before)
    })
  })

  describe('sizingPatches', () => {
    it('sets the side of each layer; Fill along the flow of a box that fits it fixes that box too', () => {
      const { session } = harness()
      session.run('node.update', { ids: ['row'], patch: { sizing: { width: 'hug', height: 'hug' } } })
      const design = session.design()
      expect(sizingPatches(design, ['flowing'], { width: 'fill' })).toEqual(
        new Map([
          ['flowing', { sizing: { width: 'fill', height: 'fixed' } }],
          ['row', { sizing: { width: 'fixed', height: 'hug' } }],
        ]),
      )
      expect(sizingPatches(design, ['flowing'], { height: 'fill' })).toEqual(
        new Map([['flowing', { sizing: { width: 'fixed', height: 'fill' } }]]),
      )
    })
  })
})
