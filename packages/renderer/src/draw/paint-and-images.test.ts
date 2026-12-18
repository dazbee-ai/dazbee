import { createHash } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { parseDesign, TextProps } from '@dazbee/schema'

import { loadCanvasKit } from '../node.ts'
import { type ResourceCache, resourceCache, type Resources } from '../resources.ts'
import { render } from '../scene.ts'
import { type Pixels, renderPixels } from '../seam.ts'
import { layoutText } from '../text/layout.ts'
import { placedBounds } from '../text/placed.ts'
import { drawScene } from './draw.ts'
import { imageBeyond, imagePlacement, imageRect, radialRadius } from './paint.ts'
import { layerReach } from './reach.ts'

let ck: CanvasKit
let quilt: Uint8Array
let fontResources: Resources
let fontCache: ResourceCache
let noFontCache: ResourceCache

const info = (width: number, height: number) => ({
  width,
  height,
  colorType: ck.ColorType.RGBA_8888,
  alphaType: ck.AlphaType.Unpremul,
  colorSpace: ck.ColorSpace.SRGB,
})

function mirrorGap(a: Pixels, b: Pixels, axis: 'x' | 'y'): number {
  let gap = 0
  for (let y = 0; y < a.height; y++)
    for (let x = 0; x < a.width; x++) {
      const mx = axis === 'x' ? a.width - 1 - x : x
      const my = axis === 'y' ? a.height - 1 - y : y
      for (let c = 0; c < 4; c++) {
        const here = a.pixels[(y * a.width + x) * 4 + c] ?? 0
        const there = b.pixels[(my * b.width + mx) * 4 + c] ?? 0
        gap = Math.max(gap, Math.abs(here - there))
      }
    }
  return gap
}

beforeAll(async () => {
  ck = await loadCanvasKit()
  const colours = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
    [0, 255, 255],
    [255, 0, 255],
    [40, 40, 40],
    [220, 220, 220],
  ]
  const made = ck.MakeImage(info(4, 2), Uint8Array.from(colours.flatMap((c) => [...c, 255])), 16)
  const png = made?.encodeToBytes()
  made?.delete()
  if (!png) throw new Error('could not make quilt')
  quilt = png
  fontCache = resourceCache(ck)
  noFontCache = resourceCache(ck)
  fontResources = fontCache.resources({
    fonts: loadFontFiles(),
    fallbackFamilies: [...FALLBACK_FAMILIES],
    images: {},
  })
})

afterAll(() => {
  fontCache?.delete()
  noFontCache?.delete()
})

describe('paintFor, radialRadius, and image placement', () => {
  const noFonts = (images: Record<string, Uint8Array> = {}) => ({ fonts: [], fallbackFamilies: [], images })

  const framed = (width: number, height: number, fill: unknown) =>
    renderPixels(
      ck,
      {
        meta: { designId: 'd', name: 'Paints' },
        pages: { p: { name: 'P', order: 'a0' } },
        frames: { f: { pageId: 'p', name: 'F', x: 0, y: 0, order: 'a0', width, height, fills: [fill] } },
        nodes: {},
      },
      'f',
      noFonts(),
      noFontCache,
    )

  const covered = (width: number, height: number, fill: unknown, flips: object = {}) =>
    renderPixels(
      ck,
      {
        meta: { designId: 'd', name: 'Flips' },
        pages: { p: { name: 'P', order: 'a0' } },
        frames: { f: { pageId: 'p', name: 'F', x: 0, y: 0, order: 'a0', width, height } },
        nodes: {
          r: {
            type: 'graphic',
            parentId: 'f',
            link: 'r',
            index: 'a0',
            name: 'R',
            props: { x: 0, y: 0, width, height, shape: { kind: 'rect' }, fills: [fill], ...flips },
          },
        },
      },
      'f',
      noFonts({ quilt }),
      noFontCache,
    )

  it('mirrors linear, radial, angular gradients and images with flipped layers', () => {
    const stops = [
      { offset: 0, color: '#000000FF' },
      { offset: 0.4, color: '#FF3366FF' },
      { offset: 1, color: '#FFFFFFFF' },
    ]
    for (const fill of [
      { type: 'linear', from: { x: 0.1, y: 0.2 }, to: { x: 0.8, y: 0.9 }, stops },
      { type: 'radial', center: { x: 0.2, y: 0.3 }, radius: 0.6, stops },
      { type: 'angular', center: { x: 0.3, y: 0.6 }, angle: 30, stops },
      { type: 'image', assetId: 'quilt', fit: 'fill' },
    ]) {
      const plain = covered(64, 48, fill)
      expect(mirrorGap(covered(64, 48, fill, { flipX: true }), plain, 'x')).toBeLessThanOrEqual(1)
      expect(mirrorGap(covered(64, 48, fill, { flipY: true }), plain, 'y')).toBeLessThanOrEqual(1)
    }
  })

  it('draws round radials in 2:1 boxes and matches pinned bytes in a square box', () => {
    const radial = (center: { x: number; y: number }, radius: number) => ({
      type: 'radial',
      center,
      radius,
      stops: [
        { offset: 0, color: '#000000FF' },
        { offset: 1, color: '#FFFFFFFF' },
      ],
    })
    const r = framed(400, 200, radial({ x: 0.5, y: 0.5 }, 0.5))
    const red = (x: number, y: number) => r.pixels[(y * r.width + x) * 4] ?? 0
    expect(Math.abs(red(199, 50) - red(249, 99))).toBeLessThanOrEqual(1)
    expect(Math.abs(red(249, 99) - 126)).toBeLessThanOrEqual(2)

    const sq = framed(300, 300, radial({ x: 0.3, y: 0.6 }, 0.7))
    expect(createHash('sha256').update(sq.pixels).digest('hex').slice(0, 16)).toBe('b67b078042119e9b')
  })

  it('computes radialRadius, imagePlacement, imageRect, and imageBeyond across all fits', () => {
    const image = { width: 2000, height: 1000 }
    const box = { x: 100, y: 100, width: 400, height: 400 }
    expect(radialRadius({ radius: 0.5 }, { width: 400, height: 200 })).toBe(100)
    expect(radialRadius({ radius: 0.25 }, { width: 120, height: 480 })).toBe(30)

    expect(imagePlacement(image, { fit: 'fill' }, box)).toEqual({ x: -100, y: 100, width: 800, height: 400 })
    expect(imagePlacement(image, { fit: 'fit' }, box)).toEqual({ x: 100, y: 200, width: 400, height: 200 })
    const crop = { x: 500, y: 0, width: 1000, height: 1000 }
    expect(imagePlacement(image, { fit: 'crop', crop }, box)).toEqual({ x: -100, y: 100, width: 800, height: 400 })
    expect(imageRect(crop, image, box)).toEqual({ x: -100, y: 100, width: 800, height: 400 })
    expect(imagePlacement(image, { fit: 'crop' }, box)).toEqual(imagePlacement(image, { fit: 'fill' }, box))
    expect(imagePlacement(image, { fit: 'tile', tileScale: 0.5 }, box)).toEqual({
      x: 100,
      y: 100,
      width: 1000,
      height: 500,
    })

    expect(imageBeyond(image, { fit: 'tile' })).toEqual({ x: 'repeat', y: 'repeat' })
    expect(imageBeyond(image, { fit: 'fit' })).toEqual({ x: 'clear', y: 'clear' })
    expect(imageBeyond(image, { fit: 'fill' })).toEqual({ x: 'edge', y: 'edge' })
    expect(imageBeyond(image, { fit: 'crop', crop: { x: -1, y: 0, width: 800, height: 1000 } })).toEqual({
      x: 'clear',
      y: 'edge',
    })
    expect(imageBeyond(image, { fit: 'crop', crop: { x: 0, y: 200, width: 800, height: 900 } })).toEqual({
      x: 'edge',
      y: 'clear',
    })
  })
})

describe('strokes, display image sizes, mipmaps, and layerReach', () => {
  it('mirrors flipped dashed lines with asymmetric ends vertically and preserves them horizontally', () => {
    const lined = (flips: object = {}) =>
      renderPixels(
        ck,
        {
          meta: { designId: 'd', name: 'Lines' },
          pages: { p: { name: 'P', order: 'a0' } },
          frames: { f: { pageId: 'p', name: 'F', x: 0, y: 0, order: 'a0', width: 240, height: 80 } },
          nodes: {
            l: {
              type: 'graphic',
              parentId: 'f',
              link: 'l',
              index: 'a0',
              name: 'L',
              props: {
                x: 20,
                y: 20,
                width: 200,
                height: 40,
                shape: { kind: 'line', start: 'arrow', end: 'triangle' },
                strokes: [{ paint: { type: 'solid', color: '#202020FF' }, width: 6, dashes: [30, 10, 5] }],
                ...flips,
              },
            },
          },
        },
        'f',
        { fonts: [], fallbackFamilies: [], images: {} },
        noFontCache,
      )
    const plain = lined()
    expect(mirrorGap(plain, plain, 'x')).toBeGreaterThan(8)
    expect(mirrorGap(lined({ flipX: true }), plain, 'x')).toBeLessThanOrEqual(8)
    expect(lined({ flipY: true }).pixels).toEqual(plain.pixels)
  })

  it('draws a downscaled display copy by its original imageSizes across fill, fit, crop, and tile', () => {
    const [W, H] = [400, 300]
    const raw = new Uint8Array(W * H * 4)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        raw.set([(x * 255) / W, (y * 255) / H, ((x + y) * 127) / (W + H), 255], (y * W + x) * 4)
    const img = ck.MakeImage(info(W, H), raw, W * 4)
    const photo = img?.encodeToBytes()
    img?.delete()
    if (!photo) throw new Error('no photo')

    const layer = (name: string, index: string, x: number, fill: Record<string, unknown>) => ({
      type: 'graphic',
      parentId: 'f',
      index,
      link: name,
      name,
      props: {
        x,
        y: 10,
        width: 90,
        height: 120,
        shape: { kind: 'rect' },
        fills: [{ type: 'image', assetId: 'photo', ...fill }],
      },
    })
    const parsed = parseDesign({
      meta: { designId: 'd', name: 'Copies' },
      pages: { p: { name: 'P', order: 'a0' } },
      frames: { f: { pageId: 'p', name: 'F', width: 420, height: 140, x: 0, y: 0, fills: [], order: 'a0' } },
      nodes: {
        fill: layer('fill', 'a0', 10, { fit: 'fill' }),
        fit: layer('fit', 'a1', 110, { fit: 'fit' }),
        crop: layer('crop', 'a2', 210, { fit: 'crop', crop: { x: 250, y: 50, width: 75, height: 100 } }),
        tile: layer('tile', 'a3', 310, { fit: 'tile' }),
      },
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const scene = render(parsed.design, 'f')

    const drawn = (copySide: number | null, sized: boolean) => {
      const cache = resourceCache(ck)
      try {
        const res = cache.resources({ fonts: [], fallbackFamilies: [], images: { photo } })
        let image = res.images.get('photo')
        if (!image) throw new Error('missing photo')
        if (copySide !== null) {
          const [w, h] = [copySide, (copySide * H) / W]
          const s = ck.MakeSurface(w, h)
          if (!s) throw new Error('no surface')
          s.getCanvas().drawImageRectOptions(
            image,
            ck.XYWHRect(0, 0, W, H),
            ck.XYWHRect(0, 0, w, h),
            ck.FilterMode.Linear,
            ck.MipmapMode.Nearest,
            null,
          )
          const px = s.getCanvas().readPixels(0, 0, info(w, h)) as Uint8Array
          s.dispose()
          const decodedCopy = ck.MakeImage(info(w, h), px, w * 4)
          if (!decodedCopy) throw new Error('no copy image')
          image = decodedCopy
        }
        const withCopy: Resources = {
          ...res,
          images: new Map([['photo', image]]),
          ...(sized ? { imageSizes: new Map([['photo', { width: W, height: H }]]) } : {}),
        }
        const surface = ck.MakeSurface(420, 140)
        if (!surface) throw new Error('no surface')
        drawScene(ck, surface.getCanvas(), scene, withCopy)
        const pixels = surface.getCanvas().readPixels(0, 0, info(420, 140)) as Uint8Array
        surface.dispose()
        if (copySide !== null) image.delete()
        return pixels
      } finally {
        cache.delete()
      }
    }

    const own = drawn(null, false)
    const diff = (px: Uint8Array) => {
      let n = 0
      for (let i = 0; i < own.length; i++) if (Math.abs((px[i] ?? 0) - (own[i] ?? 0)) > 6) n++
      return n
    }
    expect(diff(drawn(200, true))).toBeLessThan(own.length / 200)
    expect(diff(drawn(200, false))).toBeGreaterThan(5_000)
  })

  it('uses mipmaps for heavily shrunk zone plates with high PSNR and deterministic bytes', () => {
    const SIDE = 512
    const src = new Uint8Array(SIDE * SIDE * 4)
    for (let y = 0; y < SIDE; y++)
      for (let x = 0; x < SIDE; x++) {
        const r2 = (x - SIDE / 2) ** 2 + (y - SIDE / 2) ** 2
        const v = Math.round(127.5 + 127.5 * Math.cos((Math.PI * r2) / SIDE))
        src.set([v, v, v, 255], (y * SIDE + x) * 4)
      }
    const img = ck.MakeImage(info(SIDE, SIDE), src, SIDE * 4)
    const plate = img?.encodeToBytes()
    img?.delete()
    if (!plate) throw new Error('no plate')

    const drawnAt = (side: number) =>
      renderPixels(
        ck,
        {
          meta: { designId: 'd', name: 'Shrunk' },
          pages: { p: { name: 'P', order: 'a0' } },
          frames: { f: { pageId: 'p', name: 'F', width: side, height: side, x: 0, y: 0, fills: [], order: 'a0' } },
          nodes: {
            photo: {
              type: 'graphic',
              parentId: 'f',
              index: 'a0',
              link: 'photo',
              name: 'Photo',
              props: {
                x: 0,
                y: 0,
                width: side,
                height: side,
                shape: { kind: 'rect' },
                fills: [{ type: 'image', assetId: 'plate', fit: 'fill' }],
              },
            },
          },
        },
        'f',
        { fonts: [], fallbackFamilies: [], images: { plate } },
        noFontCache,
      )

    const psnr = (drawn: Uint8Array, side: number) => {
      const step = SIDE / side
      let error = 0
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) {
          let sum = 0
          let weight = 0
          const [x0, x1, y0, y1] = [x * step, (x + 1) * step, y * step, (y + 1) * step]
          for (let sy = Math.floor(y0); sy < Math.ceil(y1); sy++)
            for (let sx = Math.floor(x0); sx < Math.ceil(x1); sx++) {
              const w = (Math.min(x1, sx + 1) - Math.max(x0, sx)) * (Math.min(y1, sy + 1) - Math.max(y0, sy))
              sum += (src[(sy * SIDE + sx) * 4] ?? 0) * w
              weight += w
            }
          error += ((drawn[(y * side + x) * 4] ?? 0) - sum / weight) ** 2
        }
      return 10 * Math.log10(255 ** 2 / (error / (side * side)))
    }

    const at128 = drawnAt(128)
    expect(psnr(at128.pixels, 128)).toBeGreaterThan(22)
    expect(psnr(drawnAt(64).pixels, 64)).toBeGreaterThan(35)
    expect(drawnAt(128).pixels).toEqual(at128.pixels)
  })

  it('computes layerReach around curved text glyph boxes with half-font-size margin', () => {
    const props = TextProps.parse({
      x: 100,
      y: 50,
      width: 10,
      height: 10,
      text: 'ROUND BADGE',
      style: { fontFamily: 'Noto Sans', fontSize: 40, color: '#000000FF' },
      curve: { shape: 'circle', amount: 100 },
    })
    const laid = layoutText(ck, props, fontResources)
    const bounds = laid.placed && placedBounds(laid.placed.runs)
    laid.delete()
    if (!bounds) throw new Error('not placed')
    const reach = layerReach(ck, { id: 't', type: 'text', props, children: [] }, fontResources)
    expect(reach.x).toBeCloseTo(100 + bounds.x - 20, 4)
    expect(reach.y).toBeCloseTo(50 + bounds.y - 20, 4)
    expect(reach.width).toBeCloseTo(bounds.width + 40, 4)
    expect(reach.height).toBeCloseTo(bounds.height + 40, 4)
  })
})
