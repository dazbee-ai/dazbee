// Consolidated rendering features suite: rounded boxes, box strokes, flipped layers,
// image adjustments/filters/crops/masks (#48), brand kit bindings (#53), and deterministic animation parity.
import { afterAll, describe, expect, it } from 'vitest'

import { imageColorMatrix, renderDesign, renderFrameAt, renderPixels, resourceCache } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { Design, type ImageAdjust, type ImageFilter } from '@dazbee/schema'

import { loadFixtures } from './fixtures.ts'
import { at, comparePixels, fixtureResources, mirrored, rgbaAt } from './pixels.ts'
import { renderThreeWays, startPdfium, vectorDifference, vectorLimit } from './vector.ts'

const ck = await loadCanvasKit()
const bytes = fixtureResources()
const cache = resourceCache(ck)
const pdfium = await startPdfium(afterAll)
afterAll(() => cache.delete())

const solid = (color: string) => [{ type: 'solid', color }]

// ---------------------------------------------------------------------------
// 1. Rounded boxes & box strokes
// ---------------------------------------------------------------------------
describe('rounded boxes and box strokes', () => {
  const WHITE = [255, 255, 255]
  const RED = [224, 32, 32]
  const BLACK = [0, 0, 0]

  const boxDesign = (boxProps: Record<string, unknown>) => ({
    meta: { designId: 'd', name: 'Box' },
    pages: { p1: { name: 'Page', order: 'a0' } },
    frames: {
      f: { pageId: 'p1', name: 'F', width: 300, height: 300, x: 0, y: 0, fills: solid('#FFFFFFFF'), order: 'a0' },
    },
    nodes: {
      box: {
        type: 'box',
        parentId: 'f',
        link: 'box',
        index: 'a0',
        name: 'Box',
        props: { x: 50, y: 50, width: 200, height: 200, fills: solid('#2050E0FF'), ...boxProps },
      },
      inner: {
        type: 'graphic',
        parentId: 'box',
        link: 'inner',
        index: 'a0',
        name: 'Inner',
        props: { x: 0, y: 0, width: 300, height: 300, shape: { kind: 'rect' }, fills: solid('#E02020FF') },
      },
    },
  })

  it('clips children to uniform/per-corner radii, respects clip:false, and rounds drop shadows', () => {
    const clipped = renderDesign(
      ck,
      boxDesign({ x: 20, y: 20, width: 160, height: 160, cornerRadius: 40 }),
      'f',
      bytes,
      cache,
    )
    expect(at(clipped, 22, 22)).toEqual(WHITE)
    expect(at(clipped, 100, 22)).toEqual(RED)
    const open = renderDesign(
      ck,
      boxDesign({ x: 20, y: 20, width: 160, height: 160, cornerRadius: 40, clip: false }),
      'f',
      bytes,
      cache,
    )
    expect(at(open, 22, 22)).toEqual(RED)

    const perCorner = renderDesign(
      ck,
      boxDesign({ x: 20, y: 20, width: 160, height: 160, cornerRadius: [0, 60, 0, 60] }),
      'f',
      bytes,
      cache,
    )
    expect(at(perCorner, 22, 22)).toEqual(RED)
    expect(at(perCorner, 177, 22)).toEqual(WHITE)
    expect(at(perCorner, 177, 177)).toEqual(RED)
    expect(at(perCorner, 22, 177)).toEqual(WHITE)

    const shadow = { type: 'dropShadow', x: 100, y: 100, blur: 0, spread: 0, color: '#000000FF' }
    const shadowed = renderDesign(
      ck,
      boxDesign({ x: 20, y: 20, width: 160, height: 160, cornerRadius: 60, clip: true, effects: [shadow] }),
      'f',
      bytes,
      cache,
    )
    expect(at(shadowed, 277, 277)).toEqual(WHITE)
    expect(at(shadowed, 277, 200)).toEqual(BLACK)
  })

  it('draws inside/center/outside box strokes over clipped children and matches CPU in PDF and SVG', async () => {
    const stroke = (align: 'inside' | 'center' | 'outside') => [
      { paint: { type: 'solid', color: '#000000FF' }, width: 10, align },
    ]
    const inside = renderDesign(ck, boxDesign({ strokes: stroke('inside') }), 'f', bytes, cache)
    expect(at(inside, 52, 150)).toEqual(BLACK)
    expect(at(inside, 62, 150)).toEqual(RED)
    expect(at(inside, 47, 150)).toEqual(WHITE)

    const center = renderDesign(ck, boxDesign({ strokes: stroke('center') }), 'f', bytes, cache)
    expect(at(center, 46, 150)).toEqual(BLACK)
    expect(at(center, 53, 150)).toEqual(BLACK)

    const outside = renderDesign(
      ck,
      boxDesign({ strokes: stroke('outside'), cornerRadius: [0, 80, 0, 80] }),
      'f',
      bytes,
      cache,
    )
    expect(at(outside, 46, 46)).toEqual(BLACK)
    expect(at(outside, 254, 46)).toEqual(WHITE)

    const angular = {
      paint: {
        type: 'angular',
        center: { x: 0.5, y: 0.5 },
        angle: 0,
        stops: [
          { offset: 0, color: '#E0157FFF' },
          { offset: 1, color: '#3D6BFFFF' },
        ],
      },
      width: 12,
      align: 'outside',
    }
    for (const props of [
      { cornerRadius: [0, 60, 10, 80], strokes: stroke('center') },
      { cornerRadius: 40, clip: false, strokes: stroke('outside') },
      { cornerRadius: 20, rotation: 90, height: 100, strokes: [angular] },
    ]) {
      const { cpu, pdf, svg } = await renderThreeWays(ck, pdfium, boxDesign(props), 'f', bytes, cache)
      expect(vectorDifference(cpu, pdf), `PDF ${JSON.stringify(props)}`).toBeLessThan(1)
      expect(vectorDifference(cpu, svg), `SVG ${JSON.stringify(props)}`).toBeLessThan(1)
    }
  })
})

// ---------------------------------------------------------------------------
// 2. Flipped layers (flipX, flipY, shadows)
// ---------------------------------------------------------------------------
describe('flipped layers', () => {
  const flips = loadFixtures().find((f) => f.name === 'flips')?.json
  if (!flips) throw new Error('no flips fixture')

  it('mirrors flipped-x and flipped-y on CPU/PDF/SVG and keeps shadow offsets unmirrored', async () => {
    const plain = await renderThreeWays(ck, pdfium, flips, 'plain', bytes, cache)
    for (const [frameId, axis] of [
      ['flipped-x', 'x'],
      ['flipped-y', 'y'],
    ] as const) {
      const flipped = await renderThreeWays(ck, pdfium, flips, frameId, bytes, cache)
      const expected = mirrored(plain.cpu, axis)
      for (const way of ['cpu', 'pdf', 'svg'] as const) {
        const own = vectorDifference(plain.cpu, plain[way])
        expect(vectorDifference(expected, flipped[way]), `${frameId} ${way}`).toBeLessThanOrEqual(vectorLimit(own))
      }
    }
    const shadows = await renderThreeWays(ck, pdfium, flips, 'shadows', bytes, cache)
    const byHand = await renderThreeWays(ck, pdfium, flips, 'by-hand', bytes, cache)
    expect(comparePixels(byHand.cpu, shadows.cpu).differing).toBe(0)
    expect(vectorDifference(byHand.pdf, shadows.pdf), 'pdf').toBe(0)
    expect(vectorDifference(byHand.svg, shadows.svg), 'svg').toBe(0)
  })
})

// ---------------------------------------------------------------------------
// 3. Image fills, adjustments, filters, crops, and masks (#48)
// ---------------------------------------------------------------------------
describe('image fills, crops, and masks (#48)', () => {
  const SIZE = 40
  const BASE = [150, 100, 60] as const
  const flatPixels = new Uint8Array(SIZE * SIZE * 4)
  for (let i = 0; i < flatPixels.length; i += 4) flatPixels.set([...BASE, 255], i)
  const flatImg = ck.MakeImage(
    {
      width: SIZE,
      height: SIZE,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB,
    },
    flatPixels,
    SIZE * 4,
  )
  const flatPng = flatImg?.encodeToBytes()
  flatImg?.delete()
  if (!flatPng) throw new Error('could not make flat image')
  const imgBytes = { ...bytes, images: { ...bytes.images, flat: flatPng } }

  type Node = Record<string, unknown>
  const rect = (index: string, props: Record<string, unknown>, parentId = 'f'): Node => ({
    type: 'graphic',
    parentId,
    index,
    name: index,
    props: { x: 0, y: 0, width: 100, height: 100, shape: { kind: 'rect' }, ...props },
  })
  const draw = (nodes: Record<string, Node>) =>
    renderDesign(
      ck,
      {
        meta: { designId: 'd', name: 'Image fills' },
        pages: { p1: { name: 'Page', order: 'a0' } },
        frames: {
          f: { pageId: 'p1', name: 'F', width: 100, height: 100, x: 0, y: 0, fills: solid('#FFFFFFFF'), order: 'a0' },
        },
        nodes: Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, { ...node, link: id }])),
      },
      'f',
      imgBytes,
      cache,
    )

  it('applies every image adjustment and filter colour matrix accurately', () => {
    type Case = { adjust?: Partial<ImageAdjust>; filter?: ImageFilter }
    const cases: Case[] = [
      ...(['exposure', 'contrast', 'saturation', 'temperature', 'tint'] as const).map((key) => ({
        adjust: { [key]: 60 },
      })),
      { adjust: { exposure: -60 } },
      ...(['mono', 'sepia', 'vivid', 'fade', 'warm', 'cool'] as const).map((filter) => ({ filter })),
      { adjust: { exposure: 30, contrast: 40, saturation: -50, temperature: 20, tint: -20 }, filter: 'vivid' },
    ]
    const [r, g, b] = BASE.map((v) => v / 255)
    for (const paint of cases) {
      const adjust = paint.adjust && {
        exposure: 0,
        contrast: 0,
        saturation: 0,
        temperature: 0,
        tint: 0,
        ...paint.adjust,
      }
      const fill = {
        type: 'image',
        assetId: 'flat',
        fit: 'fill',
        ...(adjust && { adjust }),
        ...(paint.filter && { filter: paint.filter }),
      }
      const drawn = rgbaAt(draw({ a: rect('a0', { fills: [fill] }) }), 50, 50)
      const m = imageColorMatrix(adjust, paint.filter) ?? []
      const expected = [0, 1, 2].map((row) =>
        Math.round(
          255 *
            Math.min(
              1,
              Math.max(
                0,
                (m[row * 5] ?? 0) * (r ?? 0) +
                  (m[row * 5 + 1] ?? 0) * (g ?? 0) +
                  (m[row * 5 + 2] ?? 0) * (b ?? 0) +
                  (m[row * 5 + 3] ?? 0) +
                  (m[row * 5 + 4] ?? 0),
              ),
            ),
        ),
      )
      for (const [i, v] of expected.entries())
        expect(Math.abs((drawn[i] ?? 0) - v), JSON.stringify(paint)).toBeLessThanOrEqual(1)
      expect(drawn[3]).toBe(255)
      expect(drawn.slice(0, 3)).not.toEqual([...BASE])
    }
  })

  it('handles crops inside and outside image bounds', () => {
    const WHITE = [255, 255, 255, 255]
    const past = draw({
      a: rect('a0', {
        fills: [{ type: 'image', assetId: 'flat', fit: 'crop', crop: { x: -40, y: 0, width: 80, height: 40 } }],
      }),
    })
    expect(rgbaAt(past, 25, 50)).toEqual(WHITE)
    expect(rgbaAt(past, 75, 50)).toEqual([...BASE, 255])

    const inside = draw({
      a: rect('a0', {
        fills: [{ type: 'image', assetId: 'flat', fit: 'crop', crop: { x: 10, y: 10, width: 20, height: 20 } }],
      }),
    })
    expect(rgbaAt(inside, 0, 0)).toEqual([...BASE, 255])
    expect(rgbaAt(inside, 99, 99)).toEqual([...BASE, 255])
  })

  it('clips alpha, translucent, luminance, scoped, and hidden masks correctly', () => {
    const RED = [255, 0, 0, 255]
    const WHITE = [255, 255, 255, 255]
    const alpha = draw({
      m: rect('a0', {
        x: 20,
        y: 20,
        width: 60,
        height: 60,
        shape: { kind: 'ellipse' },
        fills: solid('#0000FFFF'),
        mask: 'alpha',
      }),
      a: rect('a1', { fills: solid('#FF0000FF') }),
    })
    expect(rgbaAt(alpha, 50, 50)).toEqual(RED)
    expect(rgbaAt(alpha, 5, 5)).toEqual(WHITE)
    expect(rgbaAt(alpha, 23, 23)).toEqual(WHITE)

    const translucent = draw({
      m: rect('a0', { fills: solid('#00000080'), mask: 'alpha' }),
      a: rect('a1', { fills: solid('#FF0000FF') }),
    })
    expect(translucent && rgbaAt(translucent, 50, 50)[0]).toBe(255)
    expect(Math.abs((rgbaAt(translucent, 50, 50)[1] ?? 0) - 127)).toBeLessThanOrEqual(1)

    const lum = draw({
      m: rect('a0', {
        width: 50,
        fills: [
          {
            type: 'linear',
            from: { x: 0, y: 0 },
            to: { x: 1, y: 0 },
            stops: [
              { offset: 0, color: '#000000FF' },
              { offset: 1, color: '#FFFFFFFF' },
            ],
          },
        ],
        mask: 'luminance',
      }),
      a: rect('a1', { fills: solid('#FF0000FF') }),
    })
    expect(rgbaAt(lum, 1, 50)[1]).toBeGreaterThan(240)
    expect(rgbaAt(lum, 48, 50)[1]).toBeLessThan(20)
    expect(rgbaAt(lum, 75, 50)).toEqual(WHITE)

    const scoped = draw({
      g: { type: 'group', parentId: 'f', index: 'a0', name: 'g', props: { x: 0, y: 0, width: 100, height: 100 } },
      m1: rect('a0', { width: 50, height: 100, fills: solid('#000000FF'), mask: 'alpha' }, 'g'),
      a: rect('a1', { fills: solid('#FF0000FF') }, 'g'),
      m2: rect('a2', { x: 50, width: 50, height: 50, fills: solid('#000000FF'), mask: 'alpha' }, 'g'),
      b: rect('a3', { y: 40, height: 20, fills: solid('#0000FFFF') }, 'g'),
      c: rect('a1', { x: 90, y: 90, width: 10, height: 10, fills: solid('#00FF00FF') }),
      hidden: rect('a2', { width: 10, height: 10, fills: solid('#000000FF'), mask: 'alpha', visible: false }),
      d: rect('a3', { x: 60, y: 80, width: 10, height: 10, fills: solid('#FFFF00FF') }),
    })
    expect(rgbaAt(scoped, 10, 10)).toEqual(RED)
    expect(rgbaAt(scoped, 75, 45)).toEqual([0, 0, 255, 255])
    expect(rgbaAt(scoped, 75, 55)).toEqual(WHITE)
    expect(rgbaAt(scoped, 95, 95)).toEqual([0, 255, 0, 255])
    expect(rgbaAt(scoped, 65, 85)).toEqual([255, 255, 0, 255])
  })
})

// ---------------------------------------------------------------------------
// 4. Brand kit bindings at the render seam (#53)
// ---------------------------------------------------------------------------
describe('brand kit bindings at the render seam (#53)', () => {
  const box = {
    type: 'graphic',
    index: 'a0',
    name: 'Box',
    bindings: { fill: 'brand:primary' },
    props: { x: 0, y: 0, width: 100, height: 100, shape: { kind: 'rect' }, fills: solid('#14213DFF') },
  }
  const word = {
    type: 'text',
    index: 'a1',
    name: 'Word',
    bindings: { textColor: 'brand:primary', fontFamily: 'brand:heading' },
    props: {
      x: 100,
      y: 0,
      width: 100,
      height: 100,
      text: '■■',
      style: { fontFamily: 'Noto Sans', fontSize: 60, color: '#14213DFF' },
    },
  }
  const brandDesign = {
    meta: { designId: 'd', name: 'Brand kit' },
    pages: { p1: { name: 'Page', order: 'a0' } },
    frames: {
      f: { pageId: 'p1', name: 'F', width: 200, height: 100, x: 0, y: 0, fills: solid('#FFFFFFFF'), order: 'a0' },
      wide: {
        pageId: 'p1',
        name: 'Wide',
        width: 400,
        height: 100,
        x: 400,
        y: 0,
        fills: solid('#FFFFFFFF'),
        order: 'a1',
      },
    },
    nodes: {
      box: { ...box, parentId: 'f', link: 'box' },
      word: { ...word, parentId: 'f', link: 'word' },
      'wide-box': { ...box, parentId: 'wide', link: 'box', props: { ...box.props, x: 300 } },
      'wide-word': { ...word, parentId: 'wide', link: 'word' },
    },
  }
  const draw = (variables?: Record<string, string>, frameId = 'f') =>
    renderDesign(ck, brandDesign, frameId, { ...bytes, ...(variables ? { variables } : {}) }, cache)
  const inked = (r: { pixels: Uint8Array; width: number }, x0: number, x1: number) => {
    const seen = new Set<string>()
    for (let y = 0; y < 100; y++)
      for (let x = x0; x < x1; x++)
        if (r.pixels[(y * r.width + x) * 4 + 3] === 255 && at(r, x, y).join() !== '255,255,255')
          seen.add(at(r, x, y).join())
    return seen
  }

  it('draws bound colours and fonts across linked frames and falls back to stored values when unbound', () => {
    const red = draw({ 'brand:primary': '#E0262BFF', 'brand:heading': 'Noto Sans' })
    expect(at(red, 50, 50)).toEqual([224, 38, 43])
    expect(inked(red, 100, 200).has('224,38,43')).toBe(true)

    const green = draw({ 'brand:primary': '#1F9D55FF', 'brand:heading': 'Noto Sans' })
    expect(at(green, 50, 50)).toEqual([31, 157, 85])
    expect(inked(green, 100, 200).has('31,157,85')).toBe(true)
    expect(inked(green, 100, 200).has('224,38,43')).toBe(false)
    expect(at(draw({ 'brand:primary': '#1F9D55FF' }, 'wide'), 350, 50)).toEqual([31, 157, 85])

    expect(at(draw(), 50, 50)).toEqual([20, 33, 61])
    expect(at(draw({ 'brand:accent': '#E0262BFF' }), 50, 50)).toEqual([20, 33, 61])

    const sans = draw({ 'brand:primary': '#14213DFF', 'brand:heading': 'Noto Sans' }).png
    const arabic = draw({ 'brand:primary': '#14213DFF', 'brand:heading': 'Noto Naskh Arabic' }).png
    expect(Buffer.from(arabic).equals(Buffer.from(sans))).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// 5. Deterministic renderFrameAt(t) animation parity
// ---------------------------------------------------------------------------
describe('renderFrameAt(t) pixel parity', () => {
  const ANIMATED_AD = Design.parse({
    meta: { designId: 'anim-parity-1', name: 'Animated Pixel Parity' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      sq: {
        pageId: 'p1',
        name: 'Square',
        order: 'a0',
        x: 0,
        y: 0,
        width: 320,
        height: 320,
        fills: [{ type: 'solid', color: '#F8F7F4FF' }],
        timeline: { duration: 4, fps: 30, loop: true },
      },
    },
    nodes: {
      card: {
        type: 'graphic',
        parentId: 'sq',
        name: 'Card',
        link: 'card',
        index: 'a0',
        props: {
          x: 40,
          y: 50,
          width: 240,
          height: 120,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#6C47FFFF' }],
          motion: {
            clips: [
              {
                id: 'c-in',
                kind: 'enter',
                style: 'slideIn',
                direction: 'up',
                start: 0,
                duration: 0.8,
                ease: 'power3.out',
              },
              { id: 'c-out', kind: 'exit', style: 'fadeOut', start: 3.2, duration: 0.6, ease: 'power2.in' },
            ],
          },
        },
      },
      headline: {
        type: 'text',
        parentId: 'sq',
        name: 'Headline',
        link: 'headline',
        index: 'a1',
        props: {
          x: 40,
          y: 200,
          width: 240,
          height: 60,
          text: 'Spring Drop',
          style: { fontFamily: 'Noto Sans', fontSize: 32, fontWeight: 700, color: '#111827FF' },
          motion: {
            clips: [
              {
                id: 't-in',
                kind: 'enter',
                style: 'wordRise',
                start: 0.2,
                duration: 0.7,
                ease: 'power3.out',
                split: 'words',
                stagger: { each: 0.08, from: 'start' },
              },
            ],
          },
        },
      },
    },
  })

  it('is byte-identical across repeated evaluations, matches static render at rest/edit, and animates across time', () => {
    for (const t of [0, 0.35, 1.5, 4.0]) {
      const a = renderFrameAt(ck, ANIMATED_AD, 'sq', t, 'live', bytes, cache)
      const b = renderFrameAt(ck, ANIMATED_AD, 'sq', t, 'live', bytes, cache)
      expect(comparePixels(a, b).differing, `determinism failed at t=${t}`).toBe(0)
    }
    const staticRender = renderPixels(ck, ANIMATED_AD, 'sq', bytes, cache)
    expect(comparePixels(renderFrameAt(ck, ANIMATED_AD, 'sq', 0, 'edit', bytes, cache), staticRender).differing).toBe(0)
    const atRest = renderFrameAt(ck, ANIMATED_AD, 'sq', 1.5, 'live', bytes, cache)
    expect(comparePixels(atRest, staticRender).differing).toBe(0)
    expect(
      comparePixels(renderFrameAt(ck, ANIMATED_AD, 'sq', 0, 'live', bytes, cache), atRest).differing,
    ).toBeGreaterThan(500)
    expect(
      comparePixels(renderFrameAt(ck, ANIMATED_AD, 'sq', 4.0, 'live', bytes, cache), atRest).differing,
    ).toBeGreaterThan(500)
  })
})
