import { beforeAll, describe, expect, it } from 'vitest'

import type { Pixels } from '@dazbee/renderer'
import type { Rgb } from '@dazbee/schema'

import { ciede2000, type Lab, srgbToLab } from './colour.ts'
import { farShare, LOOKS_SAME, looksSame, shrunk } from './rule.ts'
import { drawShapes, ellipse, type PrototypePair, prototypePairs, recoloured, rect, ring } from './test-pictures.ts'

/** Sharma, Wu and Dalal (2005) Table 1 CIEDE2000 reference pairs. */
const SHARMA_PAIRS: readonly (readonly [Lab, Lab, number])[] = [
  [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
  [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
  [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
  [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
  [[50, -1.1848, -84.8006], [50, 0, -82.7485], 1.0],
  [[50, -0.9009, -85.5211], [50, 0, -82.7485], 1.0],
  [[50, 0, 0], [50, -1, 2], 2.3669],
  [[50, -1, 2], [50, 0, 0], 2.3669],
  [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
  [[50, 2.49, -0.001], [50, -2.49, 0.001], 7.1792],
  [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
  [[50, 2.49, -0.001], [50, -2.49, 0.0012], 7.2195],
  [[50, -0.001, 2.49], [50, 0.0009, -2.49], 4.8045],
  [[50, -0.001, 2.49], [50, 0.001, -2.49], 4.8045],
  [[50, -0.001, 2.49], [50, 0.0011, -2.49], 4.7461],
  [[50, 2.5, 0], [50, 0, -2.5], 4.3065],
  [[50, 2.5, 0], [73, 25, -18], 27.1492],
  [[50, 2.5, 0], [61, -5, 29], 22.8977],
  [[50, 2.5, 0], [56, -27, -3], 31.903],
  [[50, 2.5, 0], [58, 24, 15], 19.4535],
  [[50, 2.5, 0], [50, 3.1736, 0.5854], 1.0],
  [[50, 2.5, 0], [50, 3.2972, 0], 1.0],
  [[50, 2.5, 0], [50, 1.8634, 0.5757], 1.0],
  [[50, 2.5, 0], [50, 3.2592, 0.335], 1.0],
  [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
  [[63.0109, -31.0961, -5.8663], [62.8187, -29.7946, -4.0864], 1.263],
  [[61.2901, 3.7196, -5.3901], [61.4292, 2.248, -4.962], 1.8731],
  [[35.0831, -44.1164, 3.7933], [35.0232, -40.0716, 1.5901], 1.8645],
  [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
  [[36.4612, 47.858, 18.3852], [36.2715, 50.5065, 21.2231], 1.4146],
  [[90.8027, -2.0831, 1.441], [91.1528, -1.6435, 0.0447], 1.4441],
  [[90.9257, -0.5406, -0.9208], [88.6381, -0.8985, -0.7239], 1.5381],
  [[6.7747, -0.2908, -2.4247], [5.8714, -0.0985, -2.2286], 0.6377],
  [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
]

const WHITE: Rgb = [255, 255, 255]
const BLACK: Rgb = [0, 0, 0]
const BLUE: Rgb = [40, 90, 200]
const VIOLET: Rgb = [116, 70, 178]

const badge = (colour: Rgb) =>
  drawShapes(160, 120, [
    [rect(10, 10, 140, 100), colour],
    [ellipse(80, 60, 30, 30), WHITE],
  ])

const withoutLastThird = (picture: Pixels): Pixels => {
  const { width, height } = picture
  const columns = new Array<number>(width).fill(0)
  let ink = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if ((picture.pixels[(y * width + x) * 4 + 3] ?? 0) > 127) {
        columns[x] = (columns[x] ?? 0) + 1
        ink++
      }
  let kept = 0
  let cut = 0
  while (cut < width && kept + (columns[cut] ?? 0) <= (ink * 2) / 3) kept += columns[cut++] ?? 0
  const pixels = new Uint8Array(picture.pixels)
  for (let y = 0; y < height; y++) for (let x = cut; x < width; x++) pixels[(y * width + x) * 4 + 3] = 0
  return { width, height, pixels }
}

let pairs: PrototypePair[] = []
const pair = (id: string) => {
  const found = pairs.find((p) => p.id === id)
  if (!found) throw new Error(`no pair ${id}`)
  return found
}

beforeAll(async () => {
  pairs = await prototypePairs()
})

describe('colour (srgbToLab & ciede2000)', () => {
  it('matches D65 Lab primaries, identity 0, and all 34 Sharma-Wu-Dalal ΔE00 reference pairs symmetrically', () => {
    const near = (lab: Lab, expected: Lab) => lab.forEach((v, i) => expect(v).toBeCloseTo(expected[i] ?? NaN, 3))
    near(srgbToLab(255, 255, 255), [100, 0, 0])
    near(srgbToLab(0, 0, 0), [0, 0, 0])
    near(srgbToLab(255, 0, 0), [53.2408, 80.0925, 67.2032])
    near(srgbToLab(0, 255, 0), [87.7347, -86.1827, 83.1793])
    near(srgbToLab(0, 0, 255), [32.297, 79.1875, -107.8602])

    expect(ciede2000([50, 2.5, 0], [50, 2.5, 0])).toBe(0)
    expect(SHARMA_PAIRS).toHaveLength(34)
    for (const [a, b, expected] of SHARMA_PAIRS) {
      expect(Math.abs(ciede2000(a, b) - expected)).toBeLessThan(1e-4)
      expect(Math.abs(ciede2000(b, a) - expected)).toBeLessThan(1e-4)
    }
  })
})

describe('looksSame', () => {
  it('passes identical pictures, rejects mismatched sizes, and fails missing ink or ΔE00 15 colour shifts', () => {
    const text = pair('s241').piece
    expect(looksSame('text', text, text)).toEqual({
      same: true,
      scores: { ssim: 1, inkMissed: 0, far: 0, inkColour: 0 },
    })
    expect(looksSame('shape', badge(BLUE), badge(BLUE))).toEqual({
      same: true,
      scores: { ssim: 1, inkMissed: 0, far: 0 },
    })
    expect(() => looksSame('shape', badge(BLUE), drawShapes(10, 10, []))).toThrow(
      'the rebuild is 10×10, the piece 160×120',
    )

    const missed = looksSame('text', text, withoutLastThird(text))
    expect(missed.same).toBe(false)
    expect(missed.scores.inkMissed).toBeGreaterThan(LOOKS_SAME.text.inkMissed)
    expect(missed.scores.inkMissed).toBeLessThan(0.34)

    expect(ciede2000(srgbToLab(...BLUE), srgbToLab(...VIOLET))).toBeCloseTo(15, 1)
    const shiftedShape = looksSame('shape', badge(BLUE), badge(VIOLET))
    expect(shiftedShape.same).toBe(false)
    expect(shiftedShape.scores.far).toBeGreaterThan(LOOKS_SAME.shape.far)

    const shiftedText = looksSame('text', recoloured(text, BLUE), recoloured(text, VIOLET), { backgrounds: [WHITE] })
    expect(shiftedText.same).toBe(false)
    expect(shiftedText.scores.ssim).toBeGreaterThanOrEqual(LOOKS_SAME.text.ssim)
    expect(shiftedText.scores.inkMissed).toBe(0)
    expect(shiftedText.scores.inkColour).toBeCloseTo(15, 1)
  })

  it('judges transparent pieces over the worst background given and defaults to see-through grey', () => {
    const piece = drawShapes(100, 100, [[ring(50, 50, 40, 25), BLACK]])
    const filled = drawShapes(100, 100, [
      [ellipse(50, 50, 25, 25), WHITE],
      [ring(50, 50, 40, 25), BLACK],
    ])
    expect(looksSame('shape', piece, filled, { backgrounds: [WHITE] }).same).toBe(true)
    const overBoth = looksSame('shape', piece, filled, { backgrounds: [WHITE, BLACK] })
    expect(overBoth.same).toBe(false)
    expect(overBoth.scores.far).toBe(looksSame('shape', piece, filled, { backgrounds: [BLACK] }).scores.far)

    const overNone = looksSame('shape', piece, filled)
    expect(overNone.same).toBe(false)
    expect(overNone).toEqual(looksSame('shape', piece, filled, { backgrounds: [LOOKS_SAME.seeThrough] }))
    expect(looksSame('shape', piece, filled, { backgrounds: [] })).toEqual(overNone)
    expect(LOOKS_SAME.seeThrough).toEqual([180, 180, 180])

    const textOverBoth = looksSame('text', piece, filled, { backgrounds: [WHITE, BLACK] }).scores.ssim
    expect(textOverBoth).toBe(
      Math.min(
        looksSame('text', piece, filled, { backgrounds: [BLACK] }).scores.ssim,
        looksSame('text', piece, filled, { backgrounds: [WHITE] }).scores.ssim,
      ),
    )
  })

  it('matches prototype scores and decisions across representative pass/fail, flat-crop, and multi-bg pairs', () => {
    // s196: colour-guard fail & shape pass on grey; s316: pieceInk inkMissed fail;
    // s213: pieceInk text pass on single/grey & fail on multi-bg; s241: cut-out pass; s131: exact shape+text pass.
    const selected = [
      { id: 's196', views: [0, 1] },
      { id: 's316', views: [0] },
      { id: 's213', views: [0, 2] },
      { id: 's241', views: [1] },
      { id: 's131', views: [0, 2] },
    ]
    for (const { id, views } of selected) {
      const p = pair(id)
      for (const viewIdx of views) {
        const prototype = p.seen[viewIdx]
        if (!prototype) throw new Error(`missing view ${viewIdx} on ${id}`)
        const options = {
          ...(prototype.backgrounds ? { backgrounds: prototype.backgrounds } : {}),
          ...(p.pieceInk ? { pieceInk: p.pieceInk } : {}),
        }
        const scores = { ssim: prototype.ssim, inkMissed: prototype.inkMissed, far: prototype.far }
        expect(looksSame('text', p.piece, p.rebuild, options)).toEqual({
          same: prototype.textLooksSame,
          scores: { ...scores, inkColour: p.inkColour },
        })
        expect(looksSame('shape', p.piece, p.rebuild, options)).toEqual({ same: prototype.shapeLooksSame, scores })
      }
    }

    // Determinism check
    const { piece, rebuild, pieceInk, background } = pair('s150')
    const seen = { backgrounds: [background, WHITE], ...(pieceInk ? { pieceInk } : {}) }
    expect(looksSame('text', piece, rebuild, seen)).toEqual(looksSame('text', piece, rebuild, seen))
  })
})

describe('farShare & shrunk', () => {
  it('measures far share symmetrically, matches looksSame shape far score, and handles shrunk sizes', () => {
    expect(farShare(badge(BLUE), badge(BLUE))).toBe(0)
    const shifted = farShare(badge(BLUE), badge(VIOLET))
    expect(shifted).toBeGreaterThan(0.75)
    expect(shifted).toBeLessThan(0.85)
    expect(shifted).toBe(looksSame('shape', badge(BLUE), badge(VIOLET)).scores.far)

    const whole = drawShapes(200, 100, [
      [rect(20, 20, 80, 60), BLUE],
      [rect(120, 20, 40, 60), BLUE],
    ])
    const half = drawShapes(200, 100, [[rect(20, 20, 80, 60), BLUE]])
    expect(farShare(whole, half)).toBeGreaterThan(0.3)
    expect(farShare(whole, half)).toBeLessThan(0.4)
    expect(farShare(half, whole)).toBe(farShare(whole, half))

    const shapes = (scale: number, colour: Rgb) =>
      drawShapes(1024 * scale, 300 * scale, [[rect(100 * scale, 50 * scale, 800 * scale, 200 * scale), colour]])
    const piece = shapes(1, BLUE)
    expect(farShare(piece, shapes(1, BLUE))).toBe(0)
    expect(farShare(piece, shapes(0.5, BLUE))).toBe(0)
    expect(farShare(piece, shapes(0.5, VIOLET))).toBeGreaterThan(0.9)
    expect(() => farShare(piece, shapes(0.25, BLUE))).toThrow('the rebuild is 256×75, the piece 1024×300')
  })

  it('shrinks pictures while preserving colours, transparency, and identity at the same size', () => {
    const picture = badge(BLUE)
    expect(shrunk(picture, 160, 120)).toBe(picture)
    const half = shrunk(picture, 80, 60)
    expect(half).toMatchObject({ width: 80, height: 60 })
    expect(half.pixels).toHaveLength(80 * 60 * 4)
    const at = (x: number, y: number) => [...half.pixels.subarray((y * 80 + x) * 4, (y * 80 + x) * 4 + 4)]
    expect(at(10, 10)).toEqual([...BLUE, 255])
    expect(at(40, 30)).toEqual([...WHITE, 255])
    expect(at(2, 2)).toEqual([0, 0, 0, 0])
  })
})
