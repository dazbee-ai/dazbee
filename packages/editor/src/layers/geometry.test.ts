import { describe, expect, it } from 'vitest'

import { childrenOf } from '@dazbee/doc'
import type { DesignInput } from '@dazbee/schema'

import { FLOW, harness } from '../test-actions.ts'
import { measureBetween } from './measure.ts'
import { draggedRadii, radiiOf, radiusCorners, radiusPatch } from './radius.ts'
import { snapMove, snapResize, snapTargets } from './snap.ts'
import { type Box, cornersOf, resize } from './transform.ts'

describe('transform', () => {
  const box: Box = { x: 100, y: 100, width: 200, height: 100, rotation: 0 }
  const near = (b: Box) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, Math.round(v * 1000) / 1000]))

  describe('resize', () => {
    it('moves only the dragged edge or corner, keeping the opposite one', () => {
      expect(resize(box, 'se', { x: 400, y: 250 })).toEqual({ x: 100, y: 100, width: 300, height: 150, rotation: 0 })
      expect(resize(box, 'w', { x: 50, y: 999 })).toEqual({ x: 50, y: 100, width: 250, height: 100, rotation: 0 })
      expect(resize(box, 'n', { x: 0, y: 150 })).toEqual({ x: 100, y: 150, width: 200, height: 50, rotation: 0 })
    })

    it('keeps proportions with shift, following the side that moved more', () => {
      expect(resize(box, 'se', { x: 500, y: 210 }, { keepRatio: true })).toEqual({
        x: 100,
        y: 100,
        width: 400,
        height: 200,
        rotation: 0,
      })
      // An edge handle grows the other side about its middle.
      expect(resize(box, 'e', { x: 500, y: 0 }, { keepRatio: true })).toEqual({
        x: 100,
        y: 50,
        width: 400,
        height: 200,
        rotation: 0,
      })
    })

    it('resizes a turned box along its own sides, keeping the opposite corner where it is on the page', () => {
      const turned = { ...box, rotation: 90 }
      const [nw] = cornersOf(turned)
      // Turned a quarter, the box's east side faces down the page.
      const se = cornersOf(turned)[2] as { x: number; y: number }
      const out = resize(turned, 'se', { x: se.x - 50, y: se.y + 100 })
      expect(near(out)).toMatchObject({ width: 300, height: 150, rotation: 90 })
      expect(cornersOf(out)[0]?.x).toBeCloseTo(nw?.x ?? 0)
      expect(cornersOf(out)[0]?.y).toBeCloseTo(nw?.y ?? 0)
    })
  })
})

describe('snap', () => {
  const frame = { x: 0, y: 0, width: 1080, height: 1080 }
  const a = { x: 100, y: 100, width: 200, height: 100 }
  const b = { x: 600, y: 400, width: 100, height: 100 }

  describe('snapTargets', () => {
    it('snaps to the lines of the boxes the layers are within, and measures no equal gap to them', () => {
      // A parent box 100 to 200 and a layer beside 500 to 600: centred between them, a box would be
      // 100 from each, but a parent holds the layer and is not beside it.
      const parent = { x: 100, y: 500, width: 100, height: 100 }
      const right = { x: 500, y: 500, width: 100, height: 100 }
      const targets = snapTargets([right], [parent, frame], 'sq')
      expect(targets.beside).toEqual([right])
      expect(snapMove({ x: 297, y: 520, width: 100, height: 60 }, targets, 6)).toMatchObject({ dx: 0, gaps: [] })
      // Its lines snap: a left side 3 past the parent's right side snaps back onto it.
      const s = snapMove({ x: 203, y: 520, width: 100, height: 60 }, targets, 6)
      expect(s.dx).toBe(-3)
      expect(s.snapLines).toContainEqual(expect.objectContaining({ axis: 'x', at: 200 }))
    })

    it('snaps to the frame’s guides, each snap line across the frame and crossed only where the box meets it', () => {
      const targets = snapTargets([], [frame], 'sq', [
        { axis: 'x', at: 333, from: 0, to: 1080 },
        { axis: 'y', at: 900, from: 0, to: 1080 },
      ])
      expect(targets.xs.at(-1)).toEqual({ at: 333, box: -1, span: { from: 0, to: 1080 } })
      const s = snapMove({ x: 129, y: 400, width: 200, height: 100 }, targets, 6)
      expect(s.dx).toBe(4)
      expect(s.snapLines).toEqual([{ axis: 'x', at: 333, from: 0, to: 1080, points: [400, 500] }])
      expect(snapResize({ x: 100, y: 700, width: 100, height: 197 }, 's', targets, 6).dy).toBe(3)
    })
  })

  describe('snapMove', () => {
    it('lines up edges and centres with other layers and the frame, showing why', () => {
      const targets = snapTargets([a, b], [frame], 'sq')
      // Its left edge 4 px past A's: it snaps back onto it, and a snap line spans both.
      const s = snapMove({ x: 104, y: 300, width: 80, height: 80 }, targets, 6)
      expect(s.dx).toBe(-4)
      expect(s.snapLines).toContainEqual({ axis: 'x', at: 100, from: 100, to: 380, points: [100, 200, 300, 380] })
      // Its centre near the frame's centre lines up with it.
      const c = snapMove({ x: 497, y: 700, width: 80, height: 80 }, targets, 6)
      expect(c.dx).toBe(3)
      expect(c.snapLines.some((g) => g.axis === 'x' && g.at === 540)).toBe(true)
    })

    it('snaps to equal spacing: centred between neighbours, or as far as two others are apart', () => {
      const left = { x: 100, y: 500, width: 100, height: 100 }
      const right = { x: 500, y: 500, width: 100, height: 100 }
      const targets = snapTargets([left, right], [frame], 'sq')
      // Centred between them, 100 from each.
      const centred = snapMove({ x: 297, y: 520, width: 100, height: 60 }, targets, 6)
      expect(centred.dx).toBe(3)
      expect(centred.gaps.map((g) => [g.from, g.to])).toEqual([
        [200, 300],
        [400, 500],
      ])
      // Past the right one at the same 300 gap the other two have.
      const after = snapMove({ x: 896, y: 520, width: 100, height: 60 }, targets, 6)
      expect(after.dx).toBe(4)
      expect(after.gaps.map((g) => [g.from, g.to])).toEqual([
        [200, 500],
        [600, 900],
      ])
    })
  })
})

describe('measure', () => {
  const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
  /** Each line as `axis from→to value`, a dashed one with no value. */
  const shown = (a: ReturnType<typeof rect>, b: ReturnType<typeof rect>) =>
    measureBetween(a, b).map(
      (l) => `${l.axis} ${l.from.x},${l.from.y}→${l.to.x},${l.to.y}${l.value === null ? ' dashed' : ` ${l.value}`}`,
    )

  describe('measureBetween', () => {
    it('measures a selection inside the other box to each of its four sides, along its middle', () => {
      expect(shown(rect(20, 30, 40, 20), rect(0, 0, 100, 100))).toEqual([
        'x 0,40→20,40 20',
        'x 60,40→100,40 40',
        'y 40,0→40,30 30',
        'y 40,50→40,100 50',
      ])
    })

    it('measures the gap between boxes apart on one axis across the rows they share, with no dashes', () => {
      expect(shown(rect(0, 0, 40, 40), rect(70, 20, 30, 40))).toEqual(['x 40,30→70,30 30'])
      expect(shown(rect(0, 50, 40, 40), rect(10, 0, 40, 20))).toEqual(['y 25,50→25,20 30'])
    })

    it('measures overlapping boxes between their matching sides, across the middle of the overlap', () => {
      expect(shown(rect(0, 0, 60, 60), rect(40, 20, 60, 60))).toEqual([
        'x 0,40→40,40 40',
        'x 60,40→100,40 40',
        'y 50,0→50,20 20',
        'y 50,60→50,80 20',
      ])
    })
  })
})

describe('radius', () => {
  const polygon = { shape: { kind: 'polygon', sides: 5, cornerRadius: 8 } }
  const star = { shape: { kind: 'star', points: 5, innerRadius: 0.4, cornerRadius: 8 } }
  const rect = (shape: object = {}) => ({ shape: { kind: 'rect', cornerRadius: 0, ...shape } })
  const triangle = { shape: { kind: 'polygon', sides: 3, cornerRadius: 0 } }
  /** A drag of a corner of a 200 by 120 rectangle with these props by `along` along its bisector, its own alone with `own`. */
  function dragged(props: Record<string, unknown>, corner: number, along: number, own = false, across = 0) {
    const corners = radiusCorners('graphic', props, 200, 120)
    const c = corners[corner]
    if (!c) throw new Error(`no corner ${corner}`)
    const by = { x: c.into.x * along - c.into.y * across, y: c.into.y * along + c.into.x * across }
    return draggedRadii(corners, corner, { x: by.x / Math.sin(c.half), y: by.y / Math.sin(c.half) }, own, 200, 120)
  }

  describe('radiiOf', () => {
    it('reads one radius or each corner’s own where each type keeps them, nothing for a type without', () => {
      expect(radiiOf('box', { cornerRadius: 8 })).toBe(8)
      expect(radiiOf('box', { cornerRadius: [1, 2, 3, 4] })).toEqual([1, 2, 3, 4])
      expect(radiiOf('graphic', { shape: { kind: 'rect', cornerRadius: 5 } })).toBe(5)
      expect(radiiOf('graphic', { shape: { kind: 'rect', cornerRadius: 5, corners: [1, 2, 3, 4] } })).toEqual([
        1, 2, 3, 4,
      ])
      expect(radiiOf('graphic', polygon)).toBe(8)
      expect(radiiOf('graphic', star)).toBe(8)
      expect(radiiOf('graphic', { shape: { kind: 'ellipse' } })).toBeUndefined()
      expect(radiiOf('text', { text: 'Hi' })).toBeUndefined()
    })
  })

  describe('radiusPatch', () => {
    it('sets every corner to a radius past 200, kept to hundredths, never below 0', () => {
      expect(radiusPatch('box', { cornerRadius: 8 }, () => 300)).toEqual({ cornerRadius: 300 })
      expect(radiusPatch('graphic', polygon, () => 12.345)).toEqual({
        shape: { ...polygon.shape, cornerRadius: 12.35 },
      })
      expect(radiusPatch('graphic', star, () => -4)).toEqual({ shape: { ...star.shape, cornerRadius: 0 } })
    })
  })

  describe('draggedRadii', () => {
    it('adds the travel along the bisector to the radius drawn at the press, in whole numbers from 0', () => {
      expect([0, 0.4, 0.6, 1, 2.5, 10].map((along) => dragged(rect(), 0, along))).toEqual([
        { value: 0, radii: null },
        { value: 0, radii: null },
        { value: 1, radii: 1 },
        { value: 1, radii: 1 },
        { value: 3, radii: 3 },
        { value: 10, radii: 10 },
      ])
      expect(dragged(rect({ cornerRadius: 20 }), 2, -30)).toEqual({ value: 0, radii: 0 })
    })

    it('stops every corner at half the shorter side, the top kept to the hundredth under it', () => {
      expect(dragged(rect(), 0, 400)).toEqual({ value: 60, radii: 60 })
      const corners = radiusCorners('graphic', triangle, 200, 100)
      expect(draggedRadii(corners, 0, { x: 0, y: 400 }, false, 200, 100).value).toBe(70.71)
      expect(draggedRadii(corners, 0, { x: 0, y: 400 }, true, 200, 100).value).toBe(70.71)
    })

    it('with `own`, stops at the width less the radius along its side and the height less the one down it', () => {
      expect(dragged(rect({ corners: [10, 40, 0, 20] }), 0, 400, true).value).toBe(100)
      expect(dragged(rect(), 1, 400, true)).toEqual({ value: 120, radii: [0, 120, 0, 0] })
      expect(dragged(rect({ corners: [0, 0, 0, 150] }), 2, 400, true).value).toBe(80)
    })
  })
})

describe('flip', () => {
  const WRAPPING: DesignInput = {
    ...FLOW,
    nodes: {
      ...FLOW.nodes,
      wrap: {
        type: 'box',
        parentId: 'sq',
        link: 'wrap',
        index: 'a6',
        name: 'Wrap',
        props: {
          x: 700,
          y: 100,
          width: 150,
          height: 10,
          sizing: { width: 'fixed', height: 'hug' },
          layout: { direction: 'row', wrap: true, gap: 10, padding: { top: 0, right: 0, bottom: 0, left: 0 } },
        },
      },
      ...Object.fromEntries(
        ['a', 'b', 'c', 'd', 'e'].map((k, i) => [
          `wrap-${k}`,
          {
            type: 'graphic',
            parentId: 'wrap',
            link: `wrap-${k}`,
            index: `a${i}`,
            name: 'Tile',
            props: { x: 0, y: 0, width: 40, height: 40, shape: { kind: 'rect' } },
          },
        ]),
      ),
    },
  }
  /** A layer's props, as stored. */
  const propsOf = (session: ReturnType<typeof harness>['session'], id: string) =>
    session.design().nodes[id]?.props as Record<string, unknown>

  describe('flipLayers', () => {
    it('flips one layer in place with Shift+H, as one undo step named flip', () => {
      const { actions, session, selection, frame, at } = harness()
      selection.select(['a'], frame.id)
      expect(actions.perform('flipHorizontal')).toBe(true)
      expect(propsOf(session, 'a')).toMatchObject({ x: 100, y: 100, flipX: true })
      expect(session.undoName()).toBe('flip')
      session.undo()
      expect(propsOf(session, 'a')).not.toHaveProperty('flipX')
      expect(at('a')).toEqual({ x: 100, y: 100 })
    })

    it('moves several layers to their mirrors across the centre of the box round them, each flipped, and back again', () => {
      const { actions, session, selection, frame, at } = harness()
      const before = JSON.stringify(session.design())
      selection.select(['a', 'c'], frame.id)
      // a runs from x 100 to 200 and c from 700 to 800: the centre is x 450.
      actions.perform('flipHorizontal')
      expect([at('a'), at('c')]).toEqual([
        { x: 700, y: 100 },
        { x: 100, y: 120 },
      ])
      expect([propsOf(session, 'a').flipX, propsOf(session, 'c').flipX]).toEqual([true, true])
      actions.perform('flipVertical')
      // Down, a runs from y 100 to 200 and c from 120 to 220: the centre is y 160.
      expect([at('a'), at('c')]).toEqual([
        { x: 700, y: 120 },
        { x: 100, y: 100 },
      ])
      actions.perform('flipVertical')
      actions.perform('flipHorizontal')
      expect(JSON.stringify(session.design())).toBe(before)
    })

    it('keeps a layer a flow places in its slot, flipped, and mirrors the others round the box of them all', () => {
      const { actions, session, selection, boxes, frame, at } = harness()
      selection.select(['a', 'inRow'], frame.id)
      const slot = boxes.drawnBoxOf(frame, 'inRow')
      // a runs from x 100 to 200, and the row draws inRow from 100 to 150: the centre is x 150.
      actions.perform('flipHorizontal')
      expect(at('a')).toEqual({ x: 100, y: 100 })
      expect(boxes.drawnBoxOf(frame, 'inRow')).toEqual(slot)
      expect(propsOf(session, 'inRow').flipX).toBe(true)
    })

    it('runs each line of a wrapping row the other way as it is drawn, and back again; down it, keeps its order', () => {
      const { actions, session, selection, frame } = harness(false, WRAPPING)
      const order = () => childrenOf(session.design(), 'wrap').map(([id]) => id)
      selection.select(['wrap'], frame.id)
      actions.perform('flipHorizontal')
      expect(order()).toEqual(['wrap-c', 'wrap-b', 'wrap-a', 'wrap-e', 'wrap-d'])
      actions.perform('flipHorizontal')
      expect(order()).toEqual(['wrap-a', 'wrap-b', 'wrap-c', 'wrap-d', 'wrap-e'])
      actions.perform('flipVertical')
      expect(order()).toEqual(['wrap-a', 'wrap-b', 'wrap-c', 'wrap-d', 'wrap-e'])
    })
  })
})
