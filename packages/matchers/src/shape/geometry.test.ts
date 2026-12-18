import { describe, expect, it } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'
import type { DropShadow } from '@dazbee/schema'

import { drawGraphics, type ShapeLayer } from './draw-layers.ts'
import { repeatsRound } from './fit/symmetry.ts'
import { FRINGE, fringeOf } from './fringe.ts'
import { holds, type Loop, marchingSquares } from './outlines.ts'
import { hexRgb } from './parts/colour.ts'
import { type FloatPicture, shrinkFloats, toFloatPicture } from './parts/float-picture.ts'
import { distanceTo, fitPrimitives, type Primitive } from './primitives.ts'
import { shadowOf } from './shadow.ts'
import { ellipse, graphic, rectangle, shadowed } from './test-pieces.ts'

const ck = await loadCanvasKit()
const INK = '#111827FF'
const WIDTH = 200
const HEIGHT = 140

const outlineOf = (layer: ShapeLayer): Float32Array => {
  const drawn = drawGraphics(ck, [layer], WIDTH, HEIGHT)
  const cover = Float32Array.from({ length: WIDTH * HEIGHT }, (_, i) => (drawn.pixels[i * 4 + 3] ?? 0) / 255)
  const [outline, ...others] = marchingSquares(cover, WIDTH, HEIGHT, 0.5, 0.5)
  if (!outline || others.length) throw new Error('the graphic draws no single outline')
  return outline.points
}

const fitted = (layer: ShapeLayer): Primitive[] => fitPrimitives(outlineOf(layer)).sort((a, b) => a.mean - b.mean)

const closest = (layer: ShapeLayer): Primitive => {
  const [first] = fitted(layer)
  if (!first) throw new Error('no primitive was fitted')
  return first
}

const perimeter = (x0: number, y0: number, width: number, height: number, swell = 0): Float32Array => {
  const out = (k: number, count: number) => (k === 0 || k === count - 1 ? swell : 0)
  const xy: number[] = []
  for (let x = 0; x < width; x++) xy.push(x0 + x + 0.5, y0 - out(x, width))
  for (let y = 0; y < height; y++) xy.push(x0 + width + out(y, height), y0 + y + 0.5)
  for (let x = width - 1; x >= 0; x--) xy.push(x0 + x + 0.5, y0 + height + out(x, width))
  for (let y = height - 1; y >= 0; y--) xy.push(x0 - out(y, height), y0 + y + 0.5)
  return Float32Array.from(xy)
}

const expectPlaced = (
  fit: Primitive,
  box: { x: number; y: number; width: number; height: number; rotation?: number },
) => {
  expect(Math.abs(fit.cx - (box.x + box.width / 2))).toBeLessThan(0.5)
  expect(Math.abs(fit.cy - (box.y + box.height / 2))).toBeLessThan(0.5)
  expect(Math.abs(fit.width - box.width)).toBeLessThan(0.5)
  expect(Math.abs(fit.height - box.height)).toBeLessThan(0.5)
  expect(Math.abs(fit.rotation - (box.rotation ?? 0))).toBeLessThan(0.5)
}

const expectBox = (fit: Primitive, box: Parameters<typeof expectPlaced>[1]) => {
  expectPlaced(fit, box)
  expect(fit.max).toBeLessThan(0.5)
}

const corner = graphic(
  {
    kind: 'path',
    d: 'M0 0 L40 0 L40 60 L100 60 L100 100 L0 100 Z',
    fillRule: 'nonzero',
    drawnIn: { width: 100, height: 100 },
  },
  { x: 50, y: 20, width: 100, height: 100 },
  { fill: { type: 'solid', color: INK } },
)

describe('outlines & symmetry', () => {
  const maskOf = (width: number, height: number, cover: (x: number, y: number) => number): Float32Array =>
    Float32Array.from({ length: width * height }, (_, i) => cover(i % width, Math.floor(i / width)))

  const rightOf = (loop: Loop | undefined): number => {
    let right = -Infinity
    for (let k = 0; k < (loop?.points.length ?? 0); k += 2) right = Math.max(right, loop?.points[k] ?? 0)
    return right
  }

  it('traces outer/hole contours with subpixel precision and offset, and tests point containment for both windings', () => {
    const block = maskOf(12, 10, (x, y) => (x >= 2 && x < 10 && y >= 2 && y < 8 ? 1 : 0))
    const [outline, ...others] = marchingSquares(block, 12, 10, 0.5, 0.5)
    expect(others).toEqual([])
    expect(outline?.area).toBeCloseTo(8 * 6 - 0.5, 5)

    const holed = maskOf(12, 10, (x, y) =>
      x >= 2 && x < 10 && y >= 2 && y < 8 && !(x >= 5 && x < 7 && y >= 4 && y < 6) ? 1 : 0,
    )
    const areas = marchingSquares(holed, 12, 10, 0.5, 0.5).map((loop) => loop.area)
    expect(areas).toHaveLength(2)
    expect(Math.max(...areas)).toBeCloseTo(8 * 6 - 0.5, 5)
    expect(Math.min(...areas)).toBeCloseTo(-(2 * 2 - 0.5), 5)

    for (const cover of [0.25, 0.75]) {
      const mask = maskOf(9, 7, (x, y) => (y < 2 || y > 4 || x < 2 ? 0 : x < 5 ? 1 : x === 5 ? cover : 0))
      expect(Math.abs(rightOf(marchingSquares(mask, 9, 7, 0.5, 0.5)[0]) - (5 + cover))).toBeLessThan(0.1)
    }

    const small = maskOf(6, 6, (x, y) => (x >= 2 && x < 4 && y >= 2 && y < 4 ? 1 : 0))
    const here = rightOf(marchingSquares(small, 6, 6, 0.5, 0.5)[0])
    expect(rightOf(marchingSquares(small, 6, 6, 30.5, 0.5)[0])).toBeCloseTo(here + 30, 5)

    const cw = [10, 10, 30, 10, 30, 30, 10, 30]
    const ccw = [10, 30, 30, 30, 30, 10, 10, 10]
    expect(holds(cw, 20, 20)).toBe(true)
    expect(holds(cw, 5, 20)).toBe(false)
    expect(holds(ccw, 20, 20)).toBe(true)
    expect(holds(ccw, 35, 20)).toBe(false)
  })

  it('detects rotational symmetry on stars and regular polygons but not circles, rectangles, or L-shapes', () => {
    const star = graphic(
      { kind: 'star', points: 5, innerRadius: 0.382, cornerRadius: 0 },
      { x: 50, y: 20, width: 100, height: 100 },
      { fill: { type: 'solid', color: INK } },
    )
    const hexagon = graphic(
      { kind: 'polygon', sides: 6, cornerRadius: 0 },
      { x: 50, y: 20, width: 100, height: 100 },
      { fill: { type: 'solid', color: INK } },
    )
    expect(repeatsRound(outlineOf(star))).toBe(true)
    expect(repeatsRound(outlineOf(hexagon))).toBe(true)
    expect(repeatsRound(outlineOf(ellipse({ x: 50, y: 20, width: 100, height: 100 }, INK)))).toBe(false)
    expect(repeatsRound(outlineOf(rectangle({ x: 30, y: 30, width: 140, height: 80 }, INK)))).toBe(false)
    expect(repeatsRound(outlineOf(corner))).toBe(false)
  })
})

describe('fitPrimitives & distanceTo', () => {
  it('fits square, swelled, subpixel, per-corner/pill rounded, and rotated rectangles accurately', () => {
    const box = { x: 30, y: 30, width: 140, height: 80 }
    const rectPts = outlineOf(rectangle(box, INK))
    const fits = fitPrimitives(rectPts)
    expect(fitPrimitives(rectPts)).toEqual(fits)
    const rectFit = fits.sort((a, b) => a.mean - b.mean)[0]
    if (!rectFit) throw new Error('no fit')
    expect(rectFit.kind).toBe('rect')
    expectBox(rectFit, box)
    expect(rectFit.corners).toEqual([0, 0, 0, 0])

    for (const [w, h] of [
      [40, 218],
      [300, 47],
    ] as const) {
      const swelled = fitPrimitives(perimeter(30, 20, w, h, 0.09)).find((fit) => fit.kind === 'rect')
      if (!swelled) throw new Error('no swelled rect')
      expectPlaced(swelled, { x: 30, y: 20, width: w, height: h })
      expect(swelled.corners).toEqual([0, 0, 0, 0])
    }

    const subBox = { x: 30.4, y: 30.7, width: 140.3, height: 80.5 }
    expectBox(closest(rectangle(subBox, INK)), subBox)

    const radii = [0, 30, 0, 14] as const
    const perCorner = closest(
      graphic({ kind: 'rect', cornerRadius: 0, corners: [...radii] }, box, { fill: { type: 'solid', color: INK } }),
    )
    expectBox(perCorner, box)
    perCorner.corners.forEach((radius, i) => expect(Math.abs(radius - (radii[i] ?? 0))).toBeLessThan(0.5))

    const pill = closest(rectangle(box, INK, 40))
    expectBox(pill, box)
    pill.corners.forEach((radius) => expect(Math.abs(radius - 40)).toBeLessThan(0.5))

    const turnedBox = { x: 40, y: 40, width: 120, height: 60, rotation: -30 }
    const turned = closest(rectangle(turnedBox, INK))
    expect(turned.kind).toBe('rect')
    expectBox(turned, turnedBox)
  })

  it('fits circles and turned ellipses, rejects L-shapes/tiny outlines, and recovers occluded outlines', () => {
    const circleBox = { x: 50, y: 20, width: 100, height: 100 }
    const circle = closest(ellipse(circleBox, INK))
    expect(circle.kind).toBe('ellipse')
    expectBox(circle, circleBox)
    expect(circle.width).toBe(circle.height)

    const ovalBox = { x: 30, y: 35, width: 140, height: 70, rotation: 25 }
    const oval = closest(ellipse(ovalBox, INK))
    expect(oval.kind).toBe('ellipse')
    expectBox(oval, ovalBox)

    const cornerFits = fitted(corner)
    expect(cornerFits.map((fit) => fit.kind).sort()).toEqual(['ellipse', 'rect'])
    for (const fit of cornerFits) {
      expect(fit.mean).toBeGreaterThan(4)
      expect(fit.max).toBeGreaterThan(20)
    }

    const box = { x: 30, y: 30, width: 140, height: 80 }
    const bitten = graphic(
      {
        kind: 'path',
        d: 'M0 0 L140 0 L140 20 L110 20 L110 60 L140 60 L140 80 L0 80 Z',
        fillRule: 'nonzero',
        drawnIn: { width: 140, height: 80 },
      },
      box,
      { fill: { type: 'solid', color: INK } },
    )
    const points = outlineOf(bitten)
    const free = Uint8Array.from({ length: points.length / 2 }, (_, k) => {
      const x = points[k * 2] ?? 0
      const y = points[k * 2 + 1] ?? 0
      return x > 108 && y > 48 && y < 92 ? 1 : 0
    })
    const whole = fitPrimitives(points, free).find((fit) => fit.kind === 'rect')
    if (!whole) throw new Error('no occluded rect')
    expectPlaced(whole, box)
    expect(fitPrimitives(points).find((fit) => fit.kind === 'rect')?.max).toBeGreaterThan(5)

    expect(fitPrimitives(Float32Array.from([0, 0, 10, 0, 10, 10, 0, 10]))).toEqual([])
  })

  it('computes signed distance to rectangles, rounded corners, turned rectangles, and ellipses', () => {
    const rectFit = closest(rectangle({ x: 30, y: 30, width: 140, height: 80 }, INK))
    expect(distanceTo(rectFit, 100, 70)).toBeCloseTo(-40, 1)
    expect(distanceTo(rectFit, 30, 70)).toBeCloseTo(0, 1)
    expect(distanceTo(rectFit, 173, 114)).toBeCloseTo(5, 1)

    const pillFit = closest(rectangle({ x: 30, y: 30, width: 140, height: 80 }, INK, 40))
    expect(distanceTo(pillFit, 130 + 40 * Math.SQRT1_2, 70 + 40 * Math.SQRT1_2)).toBeCloseTo(0, 0)
    expect(distanceTo(pillFit, 168, 32)).toBeGreaterThan(10)

    const turnedFit = closest(rectangle({ x: 40, y: 40, width: 120, height: 60, rotation: 90 }, INK))
    expect(distanceTo(turnedFit, 100, 20)).toBeCloseTo(-10, 0)
    expect(distanceTo(turnedFit, 140, 70)).toBeCloseTo(10, 0)

    const ellipseFit = closest(ellipse({ x: 30, y: 35, width: 140, height: 70 }, INK))
    expect(distanceTo(ellipseFit, 100, 70)).toBeCloseTo(-35, 0)
    expect(distanceTo(ellipseFit, 170, 70)).toBeCloseTo(0, 0)
    expect(distanceTo(ellipseFit, 180, 70)).toBeCloseTo(10, 0)
  })
})

describe('fringeOf & shadowOf', () => {
  const SIDE = 60
  const BLOCK = { x: 20, y: 20, width: 20, height: 20 }
  const pictureOf = (width: number, height: number, alphaAt: (x: number, y: number) => number): FloatPicture => {
    const data = new Float32Array(width * height * 4)
    for (let i = 0; i < width * height; i++) data[i * 4 + 3] = alphaAt(i % width, Math.floor(i / width))
    return { width, height, data }
  }
  const maskOf = (width: number, height: number, marked: (x: number, y: number) => boolean): Uint8Array =>
    Uint8Array.from({ length: width * height }, (_, i) => (marked(i % width, Math.floor(i / width)) ? 1 : 0))
  const away = (x: number, y: number): number =>
    Math.max(0, BLOCK.x - x, x - (BLOCK.x + BLOCK.width - 1), BLOCK.y - y, y - (BLOCK.y + BLOCK.height - 1))
  const marks = (mask: Uint8Array): number => mask.reduce((sum, mark) => sum + mark, 0)

  const pill = rectangle({ x: 40, y: 40, width: 140, height: 48 }, '#16A34AFF', 24)
  const drawn = (layers: ShapeLayer[]): FloatPicture => toFloatPicture(drawGraphics(ck, layers, 220, 140))

  const expectShadowColour = (fit: DropShadow | null, color: string) => {
    const [r, g, b] = hexRgb(fit?.color ?? '')
    const [wr, wg, wb] = hexRgb(color)
    expect(Math.abs(r - wr)).toBeLessThanOrEqual(8)
    expect(Math.abs(g - wg)).toBeLessThanOrEqual(8)
    expect(Math.abs(b - wb)).toBeLessThanOrEqual(8)
    const alpha = (hex: string) => parseInt(hex.slice(7, 9), 16) / 255
    expect(Math.abs(alpha(fit?.color ?? '') - alpha(color))).toBeLessThan(0.08)
  }

  it('marks fading shadow fringes (synthetic and rendered) while ignoring solid cores, hard edges, and thin strokes', () => {
    const fadingShadow = pictureOf(SIDE, SIDE, (x, y) => {
      const d = away(x, y)
      return d === 0 ? 1 : Math.max(0, 0.8 - 0.04 * d)
    })
    expect(fringeOf(fadingShadow, 0.5, 1)).toEqual(maskOf(SIDE, SIDE, (x, y) => away(x, y) >= 2 && away(x, y) <= 7))

    const pillShadow = toFloatPicture(
      drawGraphics(
        ck,
        [
          shadowed(rectangle({ x: 40, y: 30, width: 140, height: 48 }, '#16A34AFF', 24), {
            x: 0,
            y: 16,
            blur: 16,
            color: '#000000CC',
          }),
        ],
        220,
        140,
      ),
    )
    const fringe = fringeOf(pillShadow, 0.5, 1)
    const at = (x: number, y: number) => y * 220 + x
    expect(fringe[at(110, 54)]).toBe(0)
    expect(fringe[at(110, 78)]).toBe(0)
    expect(fringe[at(110, 84)]).toBe(1)
    expect(fringe[at(110, 96)]).toBe(0)
    expect(marks(fringe)).toBeGreaterThan(1000)
    const alphas = [...fringe].flatMap((mark, i) => (mark ? [pillShadow.data[i * 4 + 3] ?? 0] : []))
    expect(Math.min(...alphas)).toBeGreaterThanOrEqual(0.5)
    expect(Math.max(...alphas)).toBeLessThan(FRINGE.solid)

    expect(
      marks(
        fringeOf(
          pictureOf(SIDE, SIDE, (x, y) => (away(x, y) === 0 ? 0.6 : 0)),
          0.5,
          1,
        ),
      ),
    ).toBe(0)
    expect(
      marks(
        fringeOf(
          pictureOf(SIDE, SIDE, (x, y) => {
            const d = away(x, y)
            return d === 0 ? 1 : Math.max(0, 0.63 - 0.08 * d)
          }),
          0.5,
          1,
        ),
      ),
    ).toBe(0)
    expect(
      marks(
        fringeOf(
          pictureOf(40, 30, (_, y) => Math.max(0, 0.62 - 0.09 * Math.abs(y - 15))),
          0.5,
          1,
        ),
      ),
    ).toBe(0)
    expect(
      fringeOf(
        pictureOf(40, 30, (_, y) => Math.max(0, 0.62 - 0.09 * Math.max(0, 10 - y, y - 21))),
        0.5,
        1,
      ),
    ).toEqual(maskOf(40, 30, (_, y) => y >= 9 && y <= 22))

    const translucent = pictureOf(SIDE, SIDE, (x, y) => Math.max(0, 0.6 - 0.024 * away(x, y)))
    expect(fringeOf(translucent, 0.3, 1 / 0.6)).toEqual(
      maskOf(SIDE, SIDE, (x, y) => away(x, y) >= 4 && away(x, y) <= 12),
    )
    expect(
      fringeOf(
        pictureOf(8, 6, () => 0),
        0.5,
        1,
      ),
    ).toEqual(new Uint8Array(48))
  })

  it('fits drop shadow offset/blur/colour, zero-offset glows, and scaled shadows accurately', () => {
    const base = drawn([pill])
    const shadow = { x: 4, y: 8, blur: 16, color: '#00000066' }
    const withShadow = drawn([shadowed(pill, shadow)])
    const fit = shadowOf(withShadow, base, 1)
    expect(fit).toMatchObject({ type: 'dropShadow', spread: 0 })
    expect(Math.abs((fit?.x ?? NaN) - 4)).toBeLessThan(1.5)
    expect(Math.abs((fit?.y ?? NaN) - 8)).toBeLessThan(1.5)
    expect(Math.abs((fit?.blur ?? NaN) - 16)).toBeLessThan(4)
    expectShadowColour(fit, shadow.color)

    const negShadow = { x: -6, y: -6, blur: 10, color: '#1E3A8A80' }
    const negFit = shadowOf(drawn([shadowed(pill, negShadow)]), base, 1)
    expect(Math.abs((negFit?.x ?? NaN) + 6)).toBeLessThan(1.5)
    expect(Math.abs((negFit?.y ?? NaN) + 6)).toBeLessThan(1.5)
    expectShadowColour(negFit, negShadow.color)

    const glow = { x: 0, y: 0, blur: 18, color: '#F59E0BCC' }
    const glowFit = shadowOf(drawn([shadowed(pill, glow)]), base, 1)
    expect(Math.abs(glowFit?.x ?? NaN)).toBeLessThan(0.5)
    expect(Math.abs(glowFit?.y ?? NaN)).toBeLessThan(0.5)
    expect(Math.abs((glowFit?.blur ?? NaN) - 18)).toBeLessThan(4)
    expectShadowColour(glowFit, glow.color)

    const scaledFit = shadowOf(shrinkFloats(withShadow, 110, 70), shrinkFloats(base, 110, 70), 0.5)
    expect(Math.abs((scaledFit?.x ?? NaN) - 4)).toBeLessThan(1.5)
    expect(Math.abs((scaledFit?.y ?? NaN) - 8)).toBeLessThan(1.5)
    expect(Math.abs((scaledFit?.blur ?? NaN) - 16)).toBeLessThan(4)
  })

  it('returns null when there is no fringe or uncovered pixels are a sharp non-shadow shape', () => {
    const base = drawn([pill])
    expect(shadowOf(base, base, 1)).toBeNull()
    const disc = ellipse({ x: 10, y: 100, width: 30, height: 30 }, '#111827FF')
    expect(shadowOf(drawn([pill, disc]), base, 1)).toBeNull()
  })
})
