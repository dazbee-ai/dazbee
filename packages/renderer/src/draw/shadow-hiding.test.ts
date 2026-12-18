import { createHash } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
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

let ck: CanvasKit
let fonts: ResourceBytes['fonts']
let photo: Uint8Array
let noFontCache: ResourceCache
let fontCache: ResourceCache

const BLACK = '#000000FF'
const WHITE = '#FFFFFFFF'
const frame = { width: 400, height: 400, fills: [{ type: 'solid', color: WHITE }] }
const box = { x: 100, y: 100, width: 200, height: 200 }
const solid = (color: string, opacity?: number) => ({
  type: 'solid',
  color,
  ...(opacity === undefined ? {} : { opacity }),
})
const red = (opacity?: number) => [solid('#FF0000FF', opacity)]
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
const card = (props: Record<string, unknown>) => graphic({ kind: 'rect' }, { ...box, ...props })
const pixel = ({ width, pixels }: Pixels, x: number, y: number) => [
  ...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4),
]
const hash = (r: Pixels) => createHash('sha256').update(r.pixels).digest('hex').slice(0, 16)

function expectColor(rgba: number[], expected: number[], within = 1) {
  expect(rgba.map((v, i) => (Math.abs(v - (expected[i] ?? 0)) <= within ? expected[i] : v))).toEqual(expected)
}

beforeAll(async () => {
  ck = await loadCanvasKit()
  fonts = loadFontFiles()
  noFontCache = resourceCache(ck)
  fontCache = resourceCache(ck)
  const surface = ck.MakeSurface(200, 200)
  if (!surface) throw new Error('no surface')
  const canvas = surface.getCanvas()
  const paint = new ck.Paint()
  paint.setColor(ck.Color(30, 120, 200, 1))
  canvas.drawRect(ck.XYWHRect(0, 0, 200, 200), paint)
  paint.setColor(ck.Color(240, 200, 40, 1))
  canvas.drawCircle(100, 100, 60, paint)
  paint.delete()
  const image = surface.makeImageSnapshot()
  const bytes = image.encodeToBytes(ck.ImageFormat.JPEG, 90)
  image.delete()
  surface.dispose()
  if (!bytes) throw new Error('could not encode photo')
  photo = bytes
})

afterAll(() => {
  noFontCache?.delete()
  fontCache?.delete()
})

function hasText(layers: TestLayer[]): boolean {
  return layers.some((l) => l.type === 'text' || (l.children && hasText(l.children)))
}

function draw(layers: TestLayer[], images: Record<string, Uint8Array> = {}) {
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
      frames: { f: { pageId: 'p', name: 'F', x: 0, y: 0, order: 'a0', ...frame } },
      nodes,
    },
    'f',
    needsText
      ? { fonts, fallbackFamilies: [...FALLBACK_FAMILIES], images }
      : { fonts: [], fallbackFamilies: [], images },
    needsText ? fontCache : noFontCache,
  )
}

describe('shadow hiding behind layers', () => {
  it('hides shadows and glows behind translucent fills unless showBehind is true, fades with opacity, and casts outside', () => {
    expectColor(pixel(draw([card({ fills: red(0.5), effects: [shadow(0)] })]), 200, 200), [255, 128, 128, 255])
    expectColor(
      pixel(draw([card({ fills: red(0.5), effects: [shadow(0, { showBehind: true })] })]), 200, 200),
      [191, 64, 64, 255],
    )

    const offsetAt = (showBehind: boolean) =>
      draw([card({ fills: red(0.5), effects: [shadow(0, { x: 10, y: 10, blur: 4, showBehind })] })])
    const [hidden, through] = [offsetAt(false), offsetAt(true)]
    expect(pixel(hidden, 305, 200)).toEqual(pixel(through, 305, 200))
    expectColor(pixel(hidden, 200, 200), [255, 128, 128, 255])

    const faded = draw([card({ fills: red(), opacity: 0.5, effects: [shadow(0, { x: 20, y: 20 })] })])
    expectColor(pixel(faded, 200, 200), [255, 128, 128, 255])
    expectColor(pixel(faded, 310, 310), [128, 128, 128, 255])

    const pill = graphic(
      { kind: 'rect', cornerRadius: 50 },
      {
        x: 100,
        y: 150,
        width: 200,
        height: 100,
        fills: red(0.5),
        effects: [{ type: 'glow', blur: 10, spread: 0, color: BLACK }],
      },
    )
    expectColor(pixel(draw([pill]), 200, 200), [255, 128, 128, 255])
  })

  it('hides shadows behind strokes, blurred layers, and clipping boxes (filled vs empty)', () => {
    const strokeOnly = draw([
      card({
        fills: [],
        strokes: [{ paint: solid('#FF0000FF', 0.5), width: 10 }],
        effects: [shadow(0, { x: 40, y: 40 })],
      }),
    ])
    expectColor(pixel(strokeOnly, 140, 200), [128, 128, 128, 255])
    expectColor(pixel(strokeOnly, 140, 300), [255, 128, 128, 255])

    const blurAt = (showBehind: boolean) =>
      draw([card({ fills: red(), effects: [shadow(0, { x: 40, showBehind }), { type: 'layerBlur', radius: 10 }] })])
    const [bHidden, bThrough] = [blurAt(false), blurAt(true)]
    const a = (pixel(bThrough, 300, 200)[0] ?? 0) / 255
    expect(a).toBeGreaterThan(0.3)
    expect(a).toBeLessThan(0.7)
    expectColor(pixel(bHidden, 300, 200), [255 * a * (2 - a), 255 * a * (1 - a), 255 * a * (1 - a), 255], 2)

    const glass: TestLayer = {
      type: 'box',
      props: { ...box, clip: true, fills: [solid('#FF000080')], effects: [shadow(0, { x: 20, y: 20 })] },
      children: [card({ x: 120, y: 120, width: 40, height: 40, fills: [solid('#0000FFFF')] })],
    }
    const gR = draw([glass])
    expectColor(pixel(gR, 200, 200), [255, 128, 128, 255])
    expectColor(pixel(gR, 310, 310), [128, 128, 128, 255])

    const emptyClip: TestLayer = {
      type: 'box',
      props: {
        ...box,
        clip: true,
        fills: [],
        strokes: [{ paint: solid('#FF000080'), width: 10, align: 'outside' }],
        effects: [shadow(0, { x: 20, y: 20 })],
      },
      children: [card({ x: 180, y: 180, width: 40, height: 40, fills: [solid('#0000FFFF')] })],
    }
    const eR = draw([emptyClip])
    expectColor(pixel(eR, 230, 230), [0, 0, 0, 255])
    expectColor(pixel(eR, 305, 115), [223, 96, 96, 255], 2)
  })

  it('hides shadows behind photos, gradients, rotated layers, groups (including multiply/blur children), and preserves opaque hashes', () => {
    const shownPhoto = draw([card({ fills: [{ type: 'image', assetId: 'photo', fit: 'fill', opacity: 0.5 }] })], {
      photo,
    })
    expectColor(
      pixel(
        draw(
          [card({ fills: [{ type: 'image', assetId: 'photo', fit: 'fill', opacity: 0.5 }], effects: [shadow(0)] })],
          { photo },
        ),
        200,
        200,
      ),
      pixel(shownPhoto, 200, 200),
    )

    const grad = draw([
      card({
        fills: [
          {
            type: 'linear',
            from: { x: 0, y: 0.5 },
            to: { x: 1, y: 0.5 },
            stops: [
              { offset: 0, color: '#FF0000FF' },
              { offset: 1, color: '#FF000000' },
            ],
          },
        ],
        effects: [shadow(0)],
      }),
    ])
    expectColor(pixel(grad, 200, 200), [255, 128, 128, 255], 2)
    expectColor(pixel(grad, 299, 200), [255, 254, 254, 255], 2)

    const rot = (showBehind: boolean) =>
      draw([card({ fills: red(0.5), rotation: 30, effects: [shadow(0, { x: 30, showBehind })] })])
    expectColor(pixel(rot(false), 200, 200), [255, 128, 128, 255])
    expectColor(pixel(rot(false), 350, 185), [128, 128, 128, 255])

    const grp: TestLayer = {
      type: 'group',
      props: { ...box, effects: [shadow(0)] },
      children: [card({ fills: red(0.5) })],
    }
    expectColor(pixel(draw([grp]), 200, 200), [223, 96, 96, 255], 2)
    for (const child of [
      card({ fills: red(0.5), blendMode: 'multiply' }),
      card({ fills: red(0.5), effects: [{ type: 'backgroundBlur', radius: 10 }] }),
    ]) {
      const at = (showBehind: boolean) =>
        draw([
          {
            type: 'group',
            props: { ...box, effects: [shadow(0, { x: 20, y: 20 }), shadow(0, { x: 150, showBehind })] },
            children: [child],
          },
        ])
      expect(pixel(at(false), 150, 250)).toEqual(pixel(at(true), 150, 250))
    }

    const effects = [shadow(0, { x: 12, y: 16, blur: 10, color: '#00000099' })]
    const layer = graphic(
      { kind: 'rect', cornerRadius: 30 },
      { ...box, fills: red(), strokes: [{ paint: solid('#2244AAFF'), width: 8, align: 'outside' }], effects },
    )
    const text: TestLayer = {
      type: 'text',
      props: {
        x: 40,
        y: 120,
        width: 320,
        height: 120,
        text: 'Hidden',
        style: {
          fontFamily: 'Noto Sans',
          fontSize: 72,
          fontWeight: 800,
          color: '#D81B60FF',
          outline: { width: 2, color: '#000000FF' },
        },
        effects,
      },
    }
    expect([hash(draw([layer])), hash(draw([text]))]).toEqual(['b05904d4f47ac42a', 'd455ce60a9a1b96c'])
  })
})
