import { createHash } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Canvas, CanvasKit } from '@dazbee/canvaskit'
import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'

import { loadCanvasKit } from '../node.ts'
import { type ResourceBytes, type ResourceCache, resourceCache } from '../resources.ts'
import { type Pixels, renderPixels } from '../seam.ts'

interface TestLayer {
  type: 'graphic' | 'boolean' | 'box' | 'group' | 'text'
  props: Record<string, unknown>
  children?: TestLayer[]
}
interface Frame {
  width: number
  height: number
  fills?: unknown[]
}

let ck: CanvasKit
let fonts: ResourceBytes['fonts']
let photo: Uint8Array
let noFontCache: ResourceCache
let fontCache: ResourceCache

const BLACK = '#000000FF'
const WHITE = '#FFFFFFFF'
const at200 = { x: 200, y: 200, width: 200, height: 200 }
const solid = (color: string, opacity?: number) => ({
  type: 'solid',
  color,
  ...(opacity === undefined ? {} : { opacity }),
})
const shadow = (spread: number, more: Record<string, unknown> = {}) => ({
  type: 'dropShadow',
  x: 0,
  y: 0,
  blur: 0,
  spread,
  color: BLACK,
  ...more,
})
const graphic = (shape: Record<string, unknown>, props: Record<string, unknown>): TestLayer => ({
  type: 'graphic',
  props: { shape, fills: [solid(WHITE)], ...props },
})
const pixel = ({ width, pixels }: Pixels, x: number, y: number) => [
  ...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4),
]
const hash = (r: Pixels) => createHash('sha256').update(r.pixels).digest('hex').slice(0, 16)

function encoded(width: number, height: number, paint: (canvas: Canvas) => void, jpeg = false) {
  const surface = ck.MakeSurface(width, height)
  if (!surface) throw new Error('no surface')
  const canvas = surface.getCanvas()
  canvas.clear(ck.TRANSPARENT)
  paint(canvas)
  const image = surface.makeImageSnapshot()
  const bytes = jpeg ? image.encodeToBytes(ck.ImageFormat.JPEG, 90) : image.encodeToBytes()
  image.delete()
  surface.dispose()
  if (!bytes) throw new Error('could not encode')
  return bytes
}

beforeAll(async () => {
  ck = await loadCanvasKit()
  fonts = loadFontFiles()
  noFontCache = resourceCache(ck)
  fontCache = resourceCache(ck)
  photo = encoded(
    200,
    200,
    (canvas) => {
      const paint = new ck.Paint()
      paint.setColor(ck.Color(30, 120, 200, 1))
      canvas.drawRect(ck.XYWHRect(0, 0, 200, 200), paint)
      paint.setColor(ck.Color(240, 200, 40, 1))
      canvas.drawCircle(100, 100, 60, paint)
      paint.delete()
    },
    true,
  )
})

afterAll(() => {
  noFontCache?.delete()
  fontCache?.delete()
})

function hasText(layers: TestLayer[]): boolean {
  return layers.some((l) => l.type === 'text' || (l.children && hasText(l.children)))
}

function draw(
  layers: TestLayer[],
  frame: Frame = { width: 600, height: 600 },
  images: Record<string, Uint8Array> = {},
) {
  const nodes: Record<string, unknown> = {}
  let count = 0
  const add = (layer: TestLayer, parentId: string, i: number) => {
    const id = `n${count++}`
    nodes[id] = {
      type: layer.type,
      parentId,
      index: `a${String(i).padStart(3, '0')}`,
      link: id,
      name: id,
      props: layer.props,
    }
    layer.children?.forEach((child, j) => add(child, id, j))
  }
  layers.forEach((layer, i) => add(layer, 'f', i))
  const needsText = hasText(layers)
  return renderPixels(
    ck,
    {
      meta: { designId: 'd', name: 'Shadows' },
      pages: { p: { name: 'P', order: 'a0' } },
      frames: { f: { pageId: 'p', name: 'F', x: 0, y: 0, order: 'a0', fills: [], ...frame } },
      nodes,
    },
    'f',
    needsText
      ? { fonts, fallbackFamilies: [...FALLBACK_FAMILIES], images }
      : { fonts: [], fallbackFamilies: [], images },
    needsText ? fontCache : noFontCache,
  )
}

function alphaAt({ width, height, pixels }: Pixels, x: number, y: number) {
  const [px, py] = [x - 0.5, y - 0.5]
  const [x0, y0] = [Math.floor(px), Math.floor(py)]
  const at = (ix: number, iy: number) =>
    ix < 0 || iy < 0 || ix >= width || iy >= height ? 0 : (pixels[(iy * width + ix) * 4 + 3] ?? 0)
  const [fx, fy] = [px - x0, py - y0]
  return (
    (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
    (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
  )
}

function expectNear(value: number, expected: number) {
  expect(value).toBeGreaterThanOrEqual(expected - 1)
  expect(value).toBeLessThanOrEqual(expected + 1)
}

function reach(r: Pixels, x: number, y: number, dx: number, dy: number) {
  const length = Math.hypot(dx, dy)
  let last = 0
  for (let t = 0; t < 1000; t += 0.05) {
    if (alphaAt(r, x + (t * dx) / length, y + (t * dy) / length) < 127.5) break
    last = t
  }
  return last
}

function covered(r: Pixels, x: number, y: number, width: number, height: number) {
  let count = 0
  for (let j = y; j < y + height; j++) for (let i = x; i < x + width; i++) if ((pixel(r, i, j)[3] ?? 0) > 0) count++
  return count
}

function largestDifference(a: Pixels, b: Pixels) {
  let most = 0
  for (let i = 0; i < a.pixels.length; i++) most = Math.max(most, Math.abs((a.pixels[i] ?? 0) - (b.pixels[i] ?? 0)))
  return most
}

function expectColor(rgba: number[], expected: number[], within = 1) {
  expect(rgba.map((v, i) => (Math.abs(v - (expected[i] ?? 0)) <= within ? expected[i] : v))).toEqual(expected)
}

describe('drawDropShadow spread', () => {
  it('grows ellipses, rounded corners, stars, open paths, butt strokes, photos, and rotated cards along outlines', () => {
    expectNear(reach(draw([graphic({ kind: 'ellipse' }, { ...at200, effects: [shadow(20)] })]), 300, 300, -1, -1), 120)
    expectNear(
      reach(draw([graphic({ kind: 'rect', cornerRadius: 40 }, { ...at200, effects: [shadow(20)] })]), 240, 240, -1, -1),
      60,
    )
    expect(
      reach(draw([graphic({ kind: 'star' }, { ...at200, effects: [shadow(10)] })]), 300, 200, 0, -1),
    ).toBeGreaterThanOrEqual(30)
    expectNear(
      reach(
        draw([
          graphic(
            { kind: 'path', d: 'M0 0 L200 0 L100 170' },
            { x: 200, y: 200, width: 200, height: 170, effects: [shadow(20)] },
          ),
        ]),
        250,
        285,
        -170,
        100,
      ),
      20,
    )
    const strokeR = draw(
      [
        graphic(
          { kind: 'path', d: 'M0 10 L200 10' },
          {
            x: 100,
            y: 50,
            width: 200,
            height: 20,
            fills: [],
            strokes: [{ paint: solid(BLACK), width: 10 }],
            effects: [shadow(20, { y: 100 })],
          },
        ),
      ],
      { width: 400, height: 300 },
    )
    expectNear(reach(strokeR, 300, 160, 1, 0), 20)
    expectNear(reach(strokeR, 100, 160, -1, 0), 20)
    expectNear(
      reach(
        draw(
          [
            graphic(
              { kind: 'rect', cornerRadius: 40 },
              { ...at200, fills: [{ type: 'image', assetId: 'photo', fit: 'fill' }], effects: [shadow(20)] },
            ),
          ],
          undefined,
          { photo },
        ),
        240,
        240,
        -1,
        -1,
      ),
      60,
    )
    const rotCard = { x: 200, y: 200, width: 260, height: 160, rotation: -10 }
    const rotR = draw([graphic({ kind: 'rect', cornerRadius: 20 }, { ...rotCard, effects: [shadow(10)] })], {
      width: 700,
      height: 600,
    })
    const turn = (-10 * Math.PI) / 180
    const [cx, cy] = [rotCard.x + rotCard.width / 2, rotCard.y + rotCard.height / 2]
    const [px, py] = [rotCard.x + 20 - cx, rotCard.y + 20 - cy]
    expectNear(
      reach(
        rotR,
        cx + px * Math.cos(turn) - py * Math.sin(turn),
        cy + px * Math.sin(turn) + py * Math.cos(turn),
        -Math.cos(turn) + Math.sin(turn),
        -Math.sin(turn) - Math.cos(turn),
      ),
      30,
    )
  })

  it('shrinks ellipses and overlapping contours, closes ring/stroke holes, vanishes past half-size, and never clips stars', () => {
    const shrunk = draw(
      [graphic({ kind: 'ellipse' }, { x: 100, y: 200, width: 200, height: 200, effects: [shadow(-20, { x: 400 })] })],
      { width: 900, height: 600 },
    )
    expectNear(reach(shrunk, 600, 300, -1, -1), 80)

    const circle = (cx: number, r = 100, cy = 100) =>
      `M${cx - r} ${cy} A${r} ${r} 0 1 0 ${cx + r} ${cy} A${r} ${r} 0 1 0 ${cx - r} ${cy} Z`
    const overlap = draw(
      [
        graphic(
          { kind: 'path', d: `${circle(100)} ${circle(220)}` },
          { x: 100, y: 100, width: 320, height: 200, effects: [shadow(-20, { y: 300 })] },
        ),
      ],
      { width: 600, height: 700 },
    )
    expect(alphaAt(overlap, 290, 500)).toBeGreaterThan(250)
    expectNear(reach(overlap, 200, 500, -1, -1), 80)

    const ring = draw(
      [
        graphic(
          { kind: 'path', d: `${circle(80, 80, 80)} ${circle(80, 20, 80)}`, fillRule: 'evenodd' },
          { x: 40, y: 40, width: 160, height: 160, effects: [shadow(30, { x: 300 })] },
        ),
      ],
      { width: 600, height: 240 },
    )
    expect([alphaAt(ring, 420, 120), alphaAt(ring, 430, 120)]).toEqual([255, 255])

    const strokedRing = draw(
      [
        graphic(
          { kind: 'ellipse' },
          {
            x: 80,
            y: 80,
            width: 40,
            height: 40,
            fills: [],
            strokes: [{ paint: solid(BLACK), width: 10 }],
            effects: [shadow(40, { x: 200 })],
          },
        ),
      ],
      { width: 500, height: 200 },
    )
    expect(alphaAt(strokedRing, 300, 100)).toBe(255)

    const gone = draw(
      [graphic({ kind: 'ellipse' }, { x: 50, y: 50, width: 100, height: 100, effects: [shadow(-55, { x: 200 })] })],
      { width: 400, height: 200 },
    )
    expect(covered(gone, 200, 0, 200, 200)).toBe(0)

    const star = (effects: unknown[]) => draw([graphic({ kind: 'star' }, { ...at200, effects })])
    expect(largestDifference(star([shadow(10)]), star([shadow(10), shadow(40, { color: '#00000000' })]))).toBe(0)

    const alphaShadow = (spread: number) =>
      draw(
        [
          graphic(
            { kind: 'rect' },
            {
              x: 100,
              y: 100,
              width: 200,
              height: 200,
              fills: [solid('#FF0000FF', 0.5)],
              effects: [shadow(spread, { x: 300 })],
            },
          ),
        ],
        { width: 700, height: 400 },
      )
    expect(
      Math.abs((pixel(alphaShadow(1), 500, 200)[3] ?? 0) - (pixel(alphaShadow(0), 500, 200)[3] ?? 0)),
    ).toBeLessThanOrEqual(1)
  })

  it('matches pinned pixel hashes for spread 0, text, and sharp rects', () => {
    const zero = draw(
      [
        graphic(
          { kind: 'rect', cornerRadius: 30 },
          {
            x: 40,
            y: 40,
            width: 160,
            height: 120,
            effects: [shadow(0, { x: 8, y: 12, blur: 16, color: '#00000088' })],
          },
        ),
        graphic(
          { kind: 'ellipse' },
          {
            x: 260,
            y: 40,
            width: 160,
            height: 120,
            fills: [solid('#3366CCFF', 0.5)],
            effects: [shadow(0, { x: -6, y: 10, blur: 6, showBehind: true })],
          },
        ),
        graphic(
          { kind: 'star' },
          {
            x: 40,
            y: 220,
            width: 160,
            height: 160,
            effects: [{ type: 'glow', blur: 20, spread: 0, color: '#FF8800CC' }],
          },
        ),
        graphic(
          { kind: 'path', d: 'M0 0 L160 40 L40 160 Z' },
          {
            x: 260,
            y: 220,
            width: 160,
            height: 160,
            strokes: [{ paint: solid('#226622FF'), width: 10, align: 'outside' }],
            effects: [shadow(0, { x: 10, y: 10, blur: 10, color: '#00000066' })],
          },
        ),
      ],
      { width: 480, height: 420, fills: [solid('#F0F0E0FF')] },
    )
    const text = draw(
      [
        {
          type: 'text',
          props: {
            x: 40,
            y: 60,
            width: 420,
            height: 120,
            text: 'Spread',
            style: { fontFamily: 'Noto Sans', fontSize: 96, fontWeight: 800, color: '#D81B60FF' },
            effects: [shadow(4, { x: 6, y: 8, blur: 8, color: '#00000099' })],
          },
        },
      ],
      { width: 500, height: 240, fills: [solid(WHITE)] },
    )
    const sharp = draw(
      [
        graphic(
          { kind: 'rect' },
          {
            ...at200,
            fills: [solid('#43A047FF')],
            effects: [shadow(10, { x: 20, y: 30, blur: 12, color: '#1B5E20AA' })],
          },
        ),
      ],
      { width: 600, height: 600, fills: [solid(WHITE)] },
    )
    expect([zero, text, sharp].map(hash)).toEqual(['1720e890be47f0f0', '6378e9282411a3be', '29097f935cd9ee9c'])
  })
})

describe('drawInnerShadow', () => {
  it('casts translucent edge shadow, fills whole interior past half-size, and matches pinned hashes & group parity', () => {
    const r = draw(
      [
        graphic(
          { kind: 'rect' },
          {
            x: 100,
            y: 100,
            width: 200,
            height: 200,
            fills: [solid('#FF0000FF', 0.5)],
            effects: [{ type: 'innerShadow', x: 0, y: 0, blur: 20, spread: 0, color: BLACK }],
          },
        ),
      ],
      { width: 400, height: 400, fills: [solid(WHITE)] },
    )
    expectColor(pixel(r, 200, 200), [255, 128, 128, 255], 1)
    expect(pixel(r, 101, 200)[0]).toBeLessThan(200)

    const inner = (spread: number) =>
      draw(
        [
          graphic(
            { kind: 'ellipse' },
            {
              x: 50.5,
              y: 50.5,
              width: 100,
              height: 100,
              effects: [{ type: 'innerShadow', x: 0, y: 0, blur: 0, spread, color: BLACK }],
            },
          ),
        ],
        { width: 200, height: 200, fills: [solid(WHITE)] },
      )
    expect([45, 60].map((s) => pixel(inner(s), 100, 100)[0])).toEqual([255, 0])

    const effects = (spread: number) => [{ type: 'innerShadow', x: 4, y: 6, blur: 10, spread, color: '#000000B0' }]
    const frame = { width: 440, height: 360, fills: [solid(WHITE)] }
    const box = { x: 100, y: 100, width: 240, height: 160 }
    const layer = (shape: Record<string, unknown>, props: Record<string, unknown>) =>
      graphic(shape, { ...box, fills: [solid('#4FC3F7FF')], ...props })
    expect(
      [{ kind: 'rect', cornerRadius: 24 }, { kind: 'star' }].map((s) =>
        hash(draw([layer(s, { effects: effects(0) })], frame)),
      ),
    ).toEqual(['ca2770219899b63c', 'c0f60f3edeb0cf8e'])

    const smallFrame = { width: 200, height: 160, fills: [solid(WHITE)] }
    const smallBox = { x: 40, y: 40, width: 120, height: 80 }
    const smallSharp = graphic({ kind: 'rect' }, { ...smallBox, fills: [solid('#4FC3F7FF')] })
    expect(
      largestDifference(
        draw([{ ...smallSharp, props: { ...smallSharp.props, effects: effects(4) } }], smallFrame),
        draw([{ type: 'group', props: { ...smallBox, effects: effects(4) }, children: [smallSharp] }], smallFrame),
      ),
    ).toBeLessThanOrEqual(1)
  })
})
