import { describe, expect, it } from 'vitest'

import { type SceneLayer } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'

import { alphaMap, opacityAt } from './alpha-map.ts'
import { hitTest, type Looks } from './hit-test.ts'
import { CUT_OUT, FAINT, HALF } from './test-images.ts'
import { boxLayer, layer, photo, rect, RED, shape, text } from './test-layers.ts'
import { testLooks } from './test-looks.ts'

const ck = await loadCanvasKit()

describe('hit-test', () => {
  const looks = testLooks({ half: HALF, faint: FAINT, cutout: CUT_OUT })

  /** A 100 × 100 box at the page's corner. */
  const SQUARE = { x: 0, y: 0, width: 100, height: 100 } as const
  /** A red square at the page's corner with more props set. */
  const faded = (id: string, more: Record<string, unknown> = {}) =>
    layer(id, 'graphic', { ...SQUARE, shape: { kind: 'rect' }, fills: [RED], ...more })
  /** Layers over a larger square, `under`. */
  const over = (...layers: SceneLayer[]) => [rect('under', 0, 0, 200, 200), ...layers]
  /** The layer under a point, by id. */
  const idAt = (layers: SceneLayer[], x: number, y: number, with_: Looks = looks) =>
    hitTest(layers, { x, y }, with_)?.id

  describe('hitTest', () => {
    it('picks the topmost layer under the point, and nothing over empty page', () => {
      const layers = [rect('under', 0, 0, 100, 100), rect('over', 50, 50, 100, 100)]
      expect(idAt(layers, 75, 75)).toBe('over')
      expect(idAt(layers, 25, 25)).toBe('under')
      expect(idAt(layers, 400, 400)).toBeUndefined()
    })

    it('un-rotates the point about the layer centre', () => {
      // A 200×20 bar turned 90° stands upright about its centre (100, 10).
      const bar = [rect('bar', 0, 0, 200, 20, 90)]
      expect(idAt(bar, 100, 80)).toBe('bar')
      expect(idAt(bar, 180, 10)).toBeUndefined()
    })

    it('picks an ellipse, a polygon, a star and a rounded rectangle only inside their outlines', () => {
      const box = { x: 0, y: 0, width: 200, height: 200 }
      const kinds = {
        ellipse: { kind: 'ellipse' },
        polygon: { kind: 'polygon', sides: 6 },
        star: { kind: 'star', points: 5 },
        rounded: { kind: 'rect', cornerRadius: 60 },
        corners: { kind: 'rect', corners: [60, 60, 60, 60] },
      }
      for (const [id, kind] of Object.entries(kinds)) {
        const layers = [rect('under', 0, 0, 200, 200), shape(id, kind, box)]
        expect(idAt(layers, 100, 100), id).toBe(id)
        // The box's top-left corner is empty in every one of them.
        expect(idAt(layers, 8, 8), id).toBe('under')
      }
      // Between a star's points, under its box, what is beneath shows.
      const star = [rect('under', 0, 0, 200, 200), shape('star', kinds.star, box)]
      expect(idAt(star, 100, 20)).toBe('star')
      expect(idAt(star, 40, 60)).toBe('under')
    })

    it('picks a closed path inside its outline, an open one only near its line, and a thin path near it', () => {
      // A triangle, closed and as an open stroke: the closed one is picked inside it, the open one
      // along its edges only, and neither in its box's empty corner.
      const vee = (d: string) =>
        layer('vee', 'graphic', {
          x: 0,
          y: 0,
          width: 200,
          height: 200,
          shape: { kind: 'path', d },
          strokes: [{ paint: RED, width: 4 }],
        })
      const closed = [rect('under', 0, 0, 200, 200), vee('M0 0 L100 200 L200 0 Z')]
      expect(idAt(closed, 100, 50)).toBe('vee')
      expect(idAt(closed, 10, 190)).toBe('under')
      const layers = [rect('under', 0, 0, 200, 200), vee('M0 0 L100 200 L200 0')]
      expect(idAt(layers, 100, 50)).toBe('under')
      expect(idAt(layers, 10, 190)).toBe('under')
      expect(idAt(layers, 50 + 2, 100 - 1)).toBe('vee')
      // 5 px off its left edge, outside the triangle: half the stroke, 2, and 4 more reach it.
      expect(idAt(layers, 50 - 5, 100 + 2)).toBe('vee')
      // A flat path, as thin as a line, is picked a few pixels off it.
      const flat = layer('flat', 'graphic', {
        x: 0,
        y: 100,
        width: 200,
        height: 0,
        shape: { kind: 'path', d: 'M0 0 L200 0' },
        strokes: [{ paint: RED, width: 2 }],
      })
      expect(idAt([rect('under', 0, 0, 200, 200), flat], 100, 104)).toBe('flat')
      expect(idAt([rect('under', 0, 0, 200, 200), flat], 100, 108)).toBe('under')
    })

    it('picks a photo only where it is at least 10% opaque', () => {
      const layers = [rect('under', 0, 0, 400, 400), photo('photo', 'faint', { x: 0, y: 0, width: 200, height: 100 })]
      expect(idAt(layers, 50, 50)).toBe('under')
      expect(idAt(layers, 150, 50)).toBe('photo')
    })

    it("applies a photo fill's fit and crop to find its pixel", () => {
      const under = rect('under', 0, 0, 400, 400)
      const box = { x: 0, y: 0, width: 100, height: 100 }
      // Fill covers the box with the image's middle, x 50 to 150: opaque up to x 50 of the box.
      const fill = [under, photo('p', 'half', box, { fit: 'fill' })]
      expect(idAt(fill, 40, 50)).toBe('p')
      expect(idAt(fill, 70, 50)).toBe('under')
      // Fit puts the whole image in the box's middle band, y 25 to 75, and nothing above or below it.
      const fit = [under, photo('p', 'half', box, { fit: 'fit' })]
      expect(idAt(fit, 20, 50)).toBe('p')
      expect(idAt(fit, 20, 10)).toBe('under')
      expect(idAt(fit, 70, 50)).toBe('under')
      // A crop of x 0 to 125 stretched over the box: opaque up to x 80 of the box.
      const crop = [under, photo('p', 'half', box, { fit: 'crop', crop: { x: 0, y: 0, width: 125, height: 100 } })]
      expect(idAt(crop, 70, 50)).toBe('p')
      expect(idAt(crop, 90, 50)).toBe('under')
      // A crop reaching 100 image pixels above the image: the box's top half shows nothing.
      const past = [under, photo('p', 'half', box, { fit: 'crop', crop: { x: 0, y: -100, width: 100, height: 200 } })]
      expect(idAt(past, 20, 30)).toBe('under')
      expect(idAt(past, 20, 70)).toBe('p')
      // Tile repeats the image at its size from the box's corner.
      const tile = [under, photo('p', 'half', { x: 0, y: 0, width: 400, height: 100 }, { fit: 'tile' })]
      expect(idAt(tile, 250, 50)).toBe('p')
      expect(idAt(tile, 350, 50)).toBe('under')
    })

    it('picks text only on its laid-out lines, not after a short line or below the last', () => {
      const words = text('words', 'Hi\nHello there', { x: 0, y: 0, width: 600, height: 300 })
      const layers = [rect('under', 0, 0, 600, 300), words]
      // "Hi" on the first line, 40 px type: the line is about 54 px tall.
      expect(idAt(layers, 15, 25)).toBe('words')
      expect(idAt(layers, 300, 25)).toBe('under')
      expect(idAt(layers, 150, 80)).toBe('words')
      expect(idAt(layers, 500, 80)).toBe('under')
      expect(idAt(layers, 15, 250)).toBe('under')
    })

    it('picks the child inside a box, the box on its empty part, and hides what a clipping box cuts off', () => {
      const child = rect('child', 150, 150, 100, 100)
      expect(idAt([boxLayer('f', true, [child])], 160, 160)).toBe('child')
      expect(idAt([boxLayer('f', true, [child])], 20, 20)).toBe('f')
      expect(idAt([boxLayer('f', true, [child])], 240, 240)).toBeUndefined()
      expect(idAt([boxLayer('f', false, [child])], 240, 240)).toBe('child')
    })

    it('picks a boolean by its combined outline: a subtracted hole shows what lies beneath', () => {
      const ring = layer('b', 'boolean', { x: 0, y: 0, width: 200, height: 200, op: 'subtract', fills: [RED] }, [
        shape('outer', { kind: 'ellipse' }, { x: 0, y: 0, width: 200, height: 200 }),
        shape('hole', { kind: 'ellipse' }, { x: 50, y: 50, width: 100, height: 100 }),
      ])
      const layers = [rect('under', 0, 0, 200, 200), ring]
      expect(idAt(layers, 100, 100)).toBe('under')
      expect(idAt(layers, 100, 25)).toBe('outer')
      expect(idAt(layers, 8, 8)).toBe('under')
    })

    it('never picks a mask, and picks what it masks only inside it, up to the next mask', () => {
      const mask = layer('mask', 'graphic', {
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        shape: { kind: 'rect' },
        mask: 'alpha',
      })
      const layers = [
        rect('under', 0, 0, 300, 300),
        mask,
        rect('masked', 50, 50, 100, 100),
        { ...mask, id: 'next', props: { ...mask.props, x: 200 } } as SceneLayer,
        rect('after', 120, 120, 30, 30),
      ]
      expect(idAt(layers, 75, 75)).toBe('masked')
      // Outside the mask the masked layer isn't there, nor is the mask: what lies under is picked.
      expect(idAt(layers, 110, 110)).toBe('under')
      expect(idAt(layers, 10, 10)).toBe('under')
      // The next mask starts a run of its own, which the layer after it is in.
      expect(idAt(layers, 130, 130)).toBe('under')
      expect(
        idAt(
          [rect('under', 0, 0, 300, 300), mask, rect('masked', 50, 50, 100, 100), rect('after', 120, 120, 30, 30)],
          130,
          130,
        ),
      ).toBe('under')
    })

    it('reads a gradient by its stops where the point is: all clear passes, a fade passes at its clear end', () => {
      const stops = (from: string, to: string) => [
        { offset: 0, color: from },
        { offset: 1, color: to },
      ]
      const linear = (from: string, to: string) =>
        over(
          faded('linear', {
            fills: [{ type: 'linear', from: { x: 0, y: 0.5 }, to: { x: 1, y: 0.5 }, stops: stops(from, to) }],
          }),
        )
      expect(idAt(linear('#FF000000', '#0000FF00'), 50, 50)).toBe('under')
      expect(idAt(linear('#FF0000FF', '#FF000000'), 10, 50)).toBe('linear')
      expect(idAt(linear('#FF0000FF', '#FF000000'), 95, 50)).toBe('under')
      const radial = over(
        faded('radial', {
          fills: [{ type: 'radial', center: { x: 0.5, y: 0.5 }, radius: 0.5, stops: stops('#FF0000FF', '#FF000000') }],
        }),
      )
      expect(idAt(radial, 50, 50)).toBe('radial')
      expect(idAt(radial, 98, 50)).toBe('under')
      // In a 2:1 box it is as round as it is drawn: 50 px across, so 48 px out it is clear either way.
      const wide = over(
        faded('wide', {
          width: 200,
          fills: [{ type: 'radial', center: { x: 0.5, y: 0.5 }, radius: 0.5, stops: stops('#FF0000FF', '#FF000000') }],
        }),
      )
      expect([idAt(wide, 140, 50), idAt(wide, 148, 50), idAt(wide, 100, 2)]).toEqual(['wide', 'under', 'under'])
    })
  })
})

describe('alpha-map', () => {
  /** An image of a size with its left half drawn at `alpha` and its right half clear. */
  const halfImage = (width: number, height: number, alpha: number) => {
    const surface = ck.MakeSurface(width, height)
    if (!surface) throw new Error('no surface')
    const canvas = surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    const paint = new ck.Paint()
    paint.setColor(ck.Color(10, 200, 90, alpha))
    canvas.drawRect(ck.XYWHRect(0, 0, width / 2, height), paint)
    paint.delete()
    const image = surface.makeImageSnapshot()
    surface.delete()
    return image
  }

  describe('alphaMap', () => {
    it('draws a big image at most 256 px on its long side, keeping its shape', () => {
      const map = alphaMap(ck, halfImage(3000, 2000, 1))
      expect([map.width, map.height]).toEqual([256, 171])
      expect([map.imageWidth, map.imageHeight]).toEqual([3000, 2000])
    })

    it("reads a display copy in the image's own pixels", () => {
      const map = alphaMap(ck, halfImage(600, 400, 1), { width: 3000, height: 2000 })
      expect([map.width, map.height, map.imageWidth, map.imageHeight]).toEqual([256, 171, 3000, 2000])
      expect(opacityAt(map, 1400, 1000)).toBe(1)
      expect(opacityAt(map, 1600, 1000)).toBe(0)
    })

    it('keeps a small image at its own size', () => {
      const map = alphaMap(ck, halfImage(40, 20, 1))
      expect([map.width, map.height]).toEqual([40, 20])
    })
  })

  describe('opacityAt', () => {
    it("reads how opaque the image is at a point in the image's own pixels, and 0 outside it", () => {
      const map = alphaMap(ck, halfImage(3000, 2000, 0.5))
      expect(opacityAt(map, 700, 1000)).toBeCloseTo(0.5, 1)
      expect(opacityAt(map, 2300, 1000)).toBe(0)
      expect(opacityAt(map, -10, 1000)).toBe(0)
      expect(opacityAt(map, 700, 2000)).toBe(0)
    })
  })
})
