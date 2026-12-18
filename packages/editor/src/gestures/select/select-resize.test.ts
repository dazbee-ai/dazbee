import { describe, expect, it } from 'vitest'

import type { DesignInput } from '@dazbee/schema'

import { HALF } from '../../canvas/test-images.ts'
import type { Box } from '../../layers/transform.ts'
import { pairsIn } from '../../selection.ts'
import { testEditor } from '../../test-editor.ts'
import { dotOf, dots, dragDot, open, r2 } from './test-radius-drag.ts'
import { boxOf, expectOnSnapLines, hold, layer, open as open_3, shape, snapLineAt } from './test-snap-drag.ts'
import { harness, lineProps } from './test-transform-drag.ts'

describe('resize-drag', () => {
  type NodeInput = DesignInput['nodes'][string]

  /** A layer of a type in a parent, with its props. */
  const layer = (type: NodeInput['type'], parentId: string, index: string, props: Record<string, unknown>) =>
    ({ type, parentId, link: `${parentId}-${index}`, index, name: type, props }) as NodeInput
  /** A rect graphic's props at a box, filled grey unless told another fill. */
  const shape = (x: number, y: number, width: number, height: number, extra: Record<string, unknown> = {}) => ({
    x,
    y,
    width,
    height,
    shape: { kind: 'rect' },
    fills: [{ type: 'solid', color: '#C9CED6FF' }],
    ...extra,
  })
  /** A text's props at a box in a box mode. */
  const text = (y: number, boxMode: string) => ({
    x: 40,
    y,
    width: 300,
    height: 150,
    text: 'Words in a box',
    boxMode,
    style: { fontFamily: 'Noto Sans', fontSize: 40, color: '#000000FF' },
  })
  /**
   * A square frame holding a layer of each kind a resize sizes, 200 × 150 or more, each upright but
   * one turned 30° and one in a group turned 30°: a shape, a photo, a group, a box, a boolean, a
   * path, a mask group, a text in each box mode, a layer in a row of an auto layout box and a line.
   */
  const GRID: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: { sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
    nodes: {
      shape: layer('graphic', 'sq', 'a0', shape(40, 40, 200, 150)),
      photo: layer('graphic', 'sq', 'a1', shape(300, 40, 200, 150, { fills: [{ type: 'image', assetId: 'p' }] })),
      group: layer('group', 'sq', 'a2', { x: 560, y: 40, width: 460, height: 150 }),
      gA: layer('graphic', 'group', 'a0', shape(560, 40, 200, 150)),
      gB: layer('graphic', 'group', 'a1', shape(820, 40, 200, 150)),
      box: layer('box', 'sq', 'a3', { x: 40, y: 240, width: 200, height: 150 }),
      boxIn: layer('graphic', 'box', 'a0', shape(60, 260, 100, 80)),
      bool: layer('boolean', 'sq', 'a4', { x: 300, y: 240, width: 200, height: 150, op: 'union' }),
      bA: layer('graphic', 'bool', 'a0', shape(300, 240, 140, 100)),
      bB: layer('graphic', 'bool', 'a1', shape(360, 290, 140, 100)),
      path: layer('graphic', 'sq', 'a5', {
        ...shape(560, 240, 200, 150),
        shape: { kind: 'path', d: 'M0 0 L200 0 L200 150 L0 150 Z', drawnIn: { width: 200, height: 150 } },
      }),
      masks: layer('group', 'sq', 'a6', { x: 820, y: 240, width: 200, height: 150 }),
      mask: layer('graphic', 'masks', 'a0', shape(820, 240, 200, 150, { shape: { kind: 'ellipse' }, mask: 'alpha' })),
      masked: layer('graphic', 'masks', 'a1', shape(820, 240, 200, 150)),
      tFixed: layer('text', 'sq', 'a7', text(440, 'fixed')),
      tWide: layer('text', 'sq', 'a8', text(600, 'autoWidth')),
      tTall: layer('text', 'sq', 'a9', text(760, 'autoHeight')),
      row: layer('box', 'sq', 'b0', { x: 400, y: 440, width: 300, height: 160, layout: { direction: 'row' } }),
      inRow: layer('graphic', 'row', 'a0', shape(0, 0, 200, 150)),
      tilt: layer('group', 'sq', 'b1', { x: 780, y: 440, width: 300, height: 200, rotation: 30 }),
      tiltIn: layer('graphic', 'tilt', 'a0', shape(780, 440, 300, 200)),
      turned: layer('graphic', 'sq', 'b2', shape(420, 680, 300, 200, { rotation: 30 })),
      line: layer('graphic', 'sq', 'b3', { ...lineProps(400, 950, 300) }),
    },
  }

  /** Opens the test editor on a design, snapping off, at a zoom with the frame's corner at the stage's. */
  async function editorAt(design: DesignInput, zoom = 1) {
    const bytes = HALF.encodeToBytes()
    if (!bytes) throw new Error('no image')
    const editor = await testEditor(design, { sources: { assetBytes: () => Promise.resolve(bytes) } })
    editor.core.setSnapping(false)
    editor.core.setCamera({ x: 0, y: 0, zoom })
    editor.core.redraw()
    return editor
  }

  describe('editorResizeDrag', () => {
    describe('pressHandle and a line end', () => {
      it("moves the end grabbed freely, the other staying put, the line's direction kept, as one undo step", () => {
        const { drag, session, selection, frame, boxOf, pressSelection } = harness()
        selection.select(['line'], frame.id)
        const end = pressSelection({ x: 300, y: 900 })
        expect(end).toMatchObject({ kind: 'end', end: 'e', roots: ['line'] })
        drag.drag(end, { x: 300, y: 1000 }, false, false, false)
        // From (100, 900) to (300, 1000): its middle at (200, 950), about 223.6 long, turned 26.57°.
        expect(boxOf('line')).toMatchObject({ x: 88.2, y: 950, width: 223.61, height: 0, rotation: 26.57 })
        drag.release(end)
        session.undo()
        expect(boxOf('line')).toMatchObject({ x: 100, y: 900, width: 200, rotation: 0 })
      })

      it('keeps the line to 45° steps with Shift, about the end that stays, and its start a start', () => {
        const { drag, selection, frame, boxOf, pressSelection } = harness()
        selection.select(['line'], frame.id)
        const start = pressSelection({ x: 100, y: 900 })
        expect(start).toMatchObject({ kind: 'end', end: 'w' })
        // Dragged to below the end at (300, 900), a little off straight down: Shift holds it at 90°.
        drag.drag(start, { x: 290, y: 1100 }, true, false, false)
        const line = boxOf('line')
        // Still drawn from the start to the end: from (300, 1100) up to (300, 900), so turned -90°.
        expect(line.rotation).toBe(-90)
        expect(line.width).toBeCloseTo(200.25, 1)
        expect(line.x + line.width / 2).toBeCloseTo(300)
      })
    })

    describe('pressHandle and resize', () => {
      it('resizes from the handle grabbed, as one undo step called resize', () => {
        const { drag, session, selection, frame, boxOf, pressSelection } = harness()
        selection.select(['a'], frame.id)
        const resize = pressSelection({ x: 200, y: 150 })
        expect(resize).toMatchObject({ kind: 'resize', handle: 'e', roots: ['a'] })
        expect(drag.snapWork().gathered).toBe(1)
        if (resize.kind !== 'resize') throw new Error('not a resize')
        drag.drag(resize, { x: 250, y: 150 }, false, false, false)
        expect(boxOf('a')).toMatchObject({ x: 100, y: 100, width: 150, height: 100 })
        drag.drag(resize, { x: 250, y: 150 }, false, true, false)
        expect(boxOf('a')).toMatchObject({ x: 50, width: 200 })
        drag.release(resize)
        expect(session.undoName()).toBe('resize')
        session.undo()
        expect(boxOf('a')).toMatchObject({ x: 100, width: 100 })
      })

      it('keeps the shape with Shift on a corner', () => {
        const { drag, selection, frame, boxOf, pressSelection } = harness()
        selection.select(['a'], frame.id)
        const resize = pressSelection({ x: 200, y: 200 })
        drag.drag(resize, { x: 300, y: 220 }, true, false, false)
        expect(boxOf('a')).toMatchObject({ width: 200, height: 200 })
      })

      it("scales a text's sizes from a corner, its own runs' too, leaving its copy in the other frame be", () => {
        const { drag, session, selection, frame, copies, pressSelection } = harness()
        const before = copies()
        selection.select(['words'], frame.id)
        const resize = pressSelection({ x: 900, y: 148 })
        expect(resize).toMatchObject({ kind: 'resize', handle: 'se' })
        drag.drag(resize, { x: 1100, y: 196 }, false, false, false)
        expect(session.design().nodes.words?.props).toMatchObject({
          width: 400,
          height: 96,
          style: { fontSize: 40 },
          runs: [{ start: 0, end: 2, style: { fontSize: 80 } }],
        })
        expect(copies()).toEqual(before)
        drag.release(resize)
        session.undo()
        expect(session.design().nodes.words?.props).toMatchObject({
          style: { fontSize: 20 },
          runs: [{ start: 0, end: 2, style: { fontSize: 40 } }],
        })
      })
    })

    describe('text a side resizes, in the test editor', () => {
      it('makes auto width text dragged narrower auto height at the width given, taller as its words wrap', async () => {
        // On one line, 54 high, as its words fit it.
        const oneLine = layer('text', 'sq', 'a8', { ...text(600, 'autoWidth'), height: 54 })
        const editor = await editorAt({ ...GRID, nodes: { ...GRID.nodes, tWide: oneLine } })
        editor.core.select(['tWide'])
        editor.core.redraw()
        const was = editor.core.boxOf('tWide')
        const at = editor.at('e')
        if (!was || !at) throw new Error('no east handle')
        editor.mouse.drag(at, { x: at.x - 120, y: at.y })
        expect(editor.core.design().nodes.tWide?.props).toMatchObject({ boxMode: 'autoHeight' })
        const now = editor.core.boxOf('tWide')
        expect(now?.width).toBeCloseTo(was.width - 120, 0)
        expect(now?.height).toBeGreaterThan(was.height)
        editor.end()
      })
    })
  })
})

describe('radius-drag', () => {
  describe('which layer has radius dots', () => {
    it('shows them on one box or rectangle, polygon or star, turned, in a group, in a flow, stroked, with a photo or clipping', async () => {
      const editor = await open()
      const count = (id: string) => dots(editor, id).length
      const ids = ['plain', 'over', 'four', 'turned', 'inGroup', 'inFlow', 'tri', 'star', 'square', 'holder', 'stroked']
      expect(ids.map(count)).toEqual([4, 4, 4, 4, 4, 4, 1, 1, 4, 4, 4])
      expect(count('photo')).toBe(4)
      editor.end()
    })

    it('shows none on an ellipse, a text, a group, a layer under 48px on screen, one style locked or hidden', async () => {
      const editor = await open()
      const count = (id: string) => dots(editor, id).length
      expect(['oval', 'words', 'group', 'small', 'styled', 'inHidden'].map(count)).toEqual([0, 0, 0, 0, 0, 0])
      expect(count('plain')).toBe(4)
      editor.core.setHidden(['plain'], true)
      expect(count('plain')).toBe(0)
      editor.end()
    })
  })

  describe('where radius dots sit', () => {
    it('sits 12px in at radius 0, at the centre of the arc past it, at the limit and a lone corner’s top', async () => {
      const editor = await open()
      const place = (id: string) => dots(editor, id).map((d) => [r2(d.x), r2(d.y)])
      expect(place('plain')).toEqual([
        [12, 12],
        [188, 12],
        [188, 108],
        [12, 108],
      ])
      expect(place('four')).toEqual([
        [12, 12],
        [160, 40],
        [188, 108],
        [20, 100],
      ])
      expect(place('over')).toEqual([
        [60, 60],
        [140, 60],
        [140, 60],
        [60, 60],
      ])
      const corner = dotOf(editor, 'plain', 1)
      dragDot(editor, corner.at, { x: corner.at.x - 400, y: corner.at.y + 400 }, { alt: true })
      expect(place('plain')).toEqual([
        [12, 12],
        [92, 108],
        [188, 108],
        [12, 108],
      ])
      editor.end()
    })
  })
})

describe('transform-drag', () => {
  describe('editorTransformDrag', () => {
    describe('shown', () => {
      it('shows the snap lines a move snapped to, in its frame, until the snap lines are let go', () => {
        const { drag, frame } = harness()
        const move = drag.pressMove(frame, [], { x: 150, y: 150 }, ['a'])
        // The right edge lands on b's left edge, 3 pixels away.
        drag.drag(move, { x: 347, y: 150 }, false, false, true)
        const shown = drag.shown()
        expect(shown?.frame).toBe(frame)
        expect(shown?.snapLines.map((line) => [line.axis, line.at])).toContainEqual(['x', 400])
        drag.clearSnapLines()
        expect(drag.shown()).toBeNull()
      })
    })

    describe('pressHandle and rotate', () => {
      it('turns the layer about its centre from outside a corner, in 15° steps with Shift, as one undo step', () => {
        const { drag, session, selection, frame, boxOf, pressSelection } = harness()
        selection.select(['a'], frame.id)
        const rotate = pressSelection({ x: 210, y: 210 })
        expect(rotate).toMatchObject({ kind: 'rotate', roots: ['a'] })
        // From the bottom right corner to straight below the centre: an eighth of a turn.
        drag.drag(rotate, { x: 150, y: 220 }, false, false, false)
        expect(boxOf('a').rotation).toBe(45)
        drag.drag(rotate, { x: 160, y: 220 }, true, false, false)
        expect(boxOf('a').rotation % 15).toBe(0)
        drag.release(rotate)
        expect(session.undoName()).toBe('rotate')
      })
    })

    describe('pressHandle and resize on a turned layer', () => {
      it('sizes a layer turned 30° along its own side from its east handle, its west middle, turn and height kept, and a move keeps the turn', () => {
        const { drag, session, selection, frame, boxOf, pressSelection } = harness()
        session.run('node.update', { ids: ['a'], patch: { rotation: 30 } })
        selection.select(['a'], frame.id)
        const [cos, sin] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)]
        // The middles of its west and east sides, turned about its centre (150, 150).
        const west = (b: { x: number; y: number; width: number; height: number }) => ({
          x: b.x + b.width / 2 - (b.width / 2) * cos,
          y: b.y + b.height / 2 - (b.width / 2) * sin,
        })
        const was = west(boxOf('a'))
        const east = { x: 150 + 50 * cos, y: 150 + 50 * sin }
        const resize = pressSelection(east)
        expect(resize).toMatchObject({ kind: 'resize', handle: 'e' })
        drag.drag(resize, { x: east.x + 100 * cos, y: east.y + 100 * sin }, false, false, false)
        drag.release(resize)
        expect(boxOf('a')).toMatchObject({ rotation: 30, height: 100 })
        expect(boxOf('a').width).toBeCloseTo(200, 1)
        expect(west(boxOf('a')).x).toBeCloseTo(was.x, 1)
        expect(west(boxOf('a')).y).toBeCloseTo(was.y, 1)
        const move = drag.pressMove(frame, [], { x: 200, y: 180 }, ['a'])
        drag.drag(move, { x: 180, y: 160 }, false, false, false)
        expect(boxOf('a').rotation).toBe(30)
      })
    })

    describe('marquee', () => {
      it('selects the layers it touches that can be picked, with those selected before', () => {
        const { drag, selection, frame } = harness()
        drag.marquee({ kind: 'marquee', from: { x: 50, y: 50 }, to: { x: 450, y: 150 }, base: [] })
        expect(selection.current()).toEqual(pairsIn(frame.id, ['a', 'b']))
        drag.marquee({
          kind: 'marquee',
          from: { x: 650, y: 650 },
          to: { x: 800, y: 800 },
          base: pairsIn(frame.id, ['b']),
        })
        expect(selection.current()).toEqual(pairsIn(frame.id, ['b']))
        drag.marquee({ kind: 'marquee', from: { x: 650, y: 650 }, to: { x: 800, y: 800 }, base: [] })
        expect(selection.current()).toBeNull()
      })

      it('selects a group whole when it touches one of its layers, and a move of the group carries its layers', () => {
        const { drag, session, selection, frame, boxOf } = harness()
        for (const [id, x] of [
          ['left', 800],
          ['right', 910],
        ] as const)
          session.run('node.create', {
            id,
            parentId: frame.id,
            layer: { type: 'graphic', name: id, props: { x, y: 300, width: 90, height: 100, shape: { kind: 'rect' } } },
          })
        session.run('node.group', { ids: ['left', 'right'], id: 'pair', name: 'Pair' })
        drag.marquee({ kind: 'marquee', from: { x: 780, y: 280 }, to: { x: 820, y: 320 }, base: [] })
        expect(selection.current()).toEqual(pairsIn(frame.id, ['pair']))
        const move = drag.pressMove(frame, [], { x: 850, y: 350 }, ['pair'])
        drag.drag(move, { x: 890, y: 310 }, false, false, false)
        expect([boxOf('pair'), boxOf('left'), boxOf('right')]).toMatchObject([
          { x: 840, y: 260, width: 200 },
          { x: 840, y: 260 },
          { x: 950, y: 260 },
        ])
      })
    })
  })
})

describe('transform-drag-snap', () => {
  const G = { x: 300, y: 300, width: 400, height: 300 }
  const INNER = { x: 420, y: 320, width: 200, height: 150 }
  /**
   * A square frame holding a tag, and a group turned by `turn` holding two squares at its corners,
   * `s1` and `s2`, a small one `m` between them, and an inner group turned by `inner` holding two
   * more, `i1` and `i2`. `parent` makes the outer one a Free box of the same size instead.
   */
  const design = (turn: number, inner = 0, extra: DesignInput['nodes'] = {}, parent: 'group' | 'box' = 'group') => ({
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: { sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
    nodes: {
      tag: layer('graphic', 'sq', 'a0', shape(60, 60, 160, 80)),
      g: layer(parent, 'sq', 'a1', { ...G, rotation: turn }),
      s1: layer('graphic', 'g', 'a0', shape(300, 300, 100, 100)),
      s2: layer('graphic', 'g', 'a1', shape(600, 500, 100, 100)),
      m: layer('graphic', 'g', 'a2', shape(450, 520, 60, 60)),
      in: layer('group', 'g', 'a3', { ...INNER, rotation: inner }),
      i1: layer('graphic', 'in', 'a0', shape(420, 320, 50, 50)),
      i2: layer('graphic', 'in', 'a1', shape(570, 420, 50, 50)),
      ...extra,
    },
  })
  /** A frame holding one group turned by `turn`, with the layers given in it. */
  const groupOf = (turn: number, box: Omit<Box, 'rotation'>, nodes: DesignInput['nodes']): DesignInput => ({
    ...design(0),
    nodes: { g: layer('group', 'sq', 'a1', { ...box, rotation: turn }), ...nodes },
  })
  /** A group holding `a` at its top left and `b`, which sets its right and bottom sides. */
  const pair = (turn: number) =>
    groupOf(
      turn,
      { x: 300, y: 300, width: 400, height: 200 },
      {
        a: layer('graphic', 'g', 'a0', shape(300, 300, 100, 100)),
        b: layer('graphic', 'g', 'a1', shape(600, 400, 100, 100)),
      },
    )

  describe('a move inside a turned group', () => {
    for (const turn of [30, 90, 180, -45]) {
      it(`in a group turned ${turn}°, snaps to the layers beside and to the group in the group's space, gathering once`, async () => {
        const editor = await open_3(design(turn))
        const before = editor.core.snapWork()
        // m's left side comes 3 from s1's right side at x = 400, its top 2 from the group's middle at y = 450.
        const around = hold(editor, 'm', { x: 480, y: 550 }, { x: -47, y: -68 })
        const shown = editor.modules.transformDrag.shown()
        expect(boxOf(editor, 'm')).toMatchObject({ x: 400, y: 450 })
        expect(around).toEqual([{ ...G, rotation: turn }])
        expect(shown?.around).toEqual(around)
        // Each snap line in the group's space, through the points that lined up.
        expect(snapLineAt(shown?.snapLines, 'x')).toEqual({
          axis: 'x',
          at: 400,
          from: 300,
          to: 510,
          points: [300, 400, 450, 510],
        })
        expect(snapLineAt(shown?.snapLines, 'y')).toMatchObject({ at: 450, from: 300, to: 700 })
        expectOnSnapLines(editor, 'm')
        // The two squares, the inner group, and the group as it fits them.
        expect(editor.core.snapWork()).toEqual({ gathered: before.gathered + 1, moves: before.moves + 4, targets: 4 })
        editor.mouse.up()
        expect(editor.modules.transformDrag.shown()).toBeNull()
        editor.end()
      })
    }

    it('reaches 6 screen pixels at any zoom: 3 design pixels at 200%, 60 at 10%', async () => {
      for (const [off, lands] of [
        [2.6, 400],
        [3.6, 404],
      ] as const) {
        const editor = await open_3(design(30), 2)
        hold(editor, 'm', { x: 480, y: 550 }, { x: -50 + off, y: 20 })
        expect(boxOf(editor, 'm').x).toBe(lands)
        editor.end()
      }
      // a's right side is taken to 50 and to 70 from b's left side, the nearest line.
      for (const [by, lands] of [
        [150, 500],
        [130, 430],
      ] as const) {
        const editor = await open_3(pair(30), 0.1)
        hold(editor, 'a', { x: 350, y: 350 }, { x: by, y: 0 })
        expect(boxOf(editor, 'a').x).toBe(lands)
        editor.end()
      }
    })

    it('snaps nothing with the deep key held or snapping off, landing on whole pixels of the group', async () => {
      for (const off of ['key', 'setting'] as const) {
        const editor = await open_3(design(30))
        if (off === 'setting') editor.core.setSnapping(false)
        else editor.keys.down('Control')
        hold(editor, 'm', { x: 480, y: 550 }, { x: -47, y: -68 })
        expect(boxOf(editor, 'm')).toMatchObject({ x: 403, y: 452 })
        expect(editor.modules.transformDrag.shown()).toBeNull()
        editor.end()
      }
    })

    it('undoes and redoes a snapped move as one step', async () => {
      const editor = await open_3(design(30))
      hold(editor, 'm', { x: 480, y: 550 }, { x: -47, y: -68 })
      editor.mouse.up()
      expect(boxOf(editor, 'm')).toMatchObject({ x: 400, y: 450 })
      editor.press('undo')
      expect(boxOf(editor, 'm')).toMatchObject({ x: 450, y: 520 })
      editor.press('redo')
      expect(boxOf(editor, 'm')).toMatchObject({ x: 400, y: 450 })
      editor.end()
    })
  })
})
