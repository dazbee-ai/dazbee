import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { type ResourceBytes, type ResourceCache, resourceCache } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { DEFAULT_EXPORT_NAME } from '@dazbee/schema'

import { crc32, exportDesign, exportVariantBatch, fileName, readZip, zip } from './index.ts'

let ck: CanvasKit
let bytes: ResourceBytes
let cache: ResourceCache

beforeAll(async () => {
  ck = await loadCanvasKit()
  cache = resourceCache(ck)
  bytes = {
    fonts: loadFontFiles().map((f) => ({ family: f.family, bytes: f.bytes })),
    fallbackFamilies: [...FALLBACK_FAMILIES],
    images: {},
  }
})

afterAll(() => {
  cache?.delete()
})

const red = [{ type: 'solid', color: '#FF000080' }]
const box = {
  type: 'graphic',
  index: 'a0',
  name: 'Box',
  props: {
    x: 10,
    y: 10,
    width: 40,
    height: 40,
    shape: { kind: 'rect' },
    fills: [{ type: 'solid', color: '#0000FFFF' }],
  },
}
const title = {
  type: 'text',
  index: 'a0',
  name: 'Title',
  props: {
    x: 4,
    y: 4,
    width: 80,
    height: 40,
    text: 'Sale',
    style: { fontFamily: 'Noto Sans', fontSize: 24, color: '#111111FF' },
  },
}

/** Two pages named alike, each with a square frame and a story frame holding linked copies. */
const design = {
  meta: { designId: 'd', name: 'Summer: sale' },
  pages: {
    p1: { name: 'Hero', order: 'a0' },
    p2: { name: 'Hero', order: 'a1' },
  },
  frames: {
    'p1-sq': { pageId: 'p1', name: 'Square', width: 120, height: 120, x: 0, y: 0, fills: red, order: 'a0' },
    'p1-story': { pageId: 'p1', name: 'Story 9:16', width: 90, height: 160, x: 320, y: 0, fills: red, order: 'a1' },
    'p2-sq': { pageId: 'p2', name: 'Square', width: 120, height: 120, x: 0, y: 0, fills: [], order: 'a0' },
    'p2-story': { pageId: 'p2', name: 'Story 9:16', width: 90, height: 160, x: 320, y: 0, fills: [], order: 'a1' },
  },
  nodes: {
    box: { ...box, parentId: 'p1-sq', link: 'box' },
    'story-box': { ...box, parentId: 'p1-story', link: 'box' },
    title: { ...title, parentId: 'p2-sq', link: 'title' },
    'story-title': { ...title, parentId: 'p2-story', link: 'title' },
  },
}

const pixelAt = (encoded: Uint8Array, x: number, y: number) => {
  const image = ck.MakeImageFromEncoded(encoded)
  if (!image) throw new Error('could not decode')
  try {
    const px = image.readPixels(x, y, {
      width: 1,
      height: 1,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB,
    })
    return { px: [...(px as Uint8Array)], size: [image.width(), image.height()] }
  } finally {
    image.delete()
  }
}

const pixelsOf = (encoded: Uint8Array) => {
  const image = ck.MakeImageFromEncoded(encoded)
  if (!image) throw new Error('could not decode')
  try {
    return [
      ...(image.readPixels(0, 0, {
        width: image.width(),
        height: image.height(),
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB,
      }) as Uint8Array),
    ]
  } finally {
    image.delete()
  }
}

const runExport = (d: unknown, req: Parameters<typeof exportDesign>[2], onDone?: Parameters<typeof exportDesign>[5]) =>
  exportDesign(ck, d, req, bytes, cache, onDone)

describe('exportDesign', () => {
  it('exports PNG with transparency and custom names, and JPG over white with quality control', () => {
    const png = runExport(design, { frameIds: ['p1-sq'], type: 'png' })
    expect(png).toMatchObject({ name: 'Square.png', type: 'image/png' })
    const { px, size } = pixelAt(png.bytes, 100, 100)
    expect(size).toEqual([120, 120])
    expect(px[0]).toBe(255)
    expect(Math.abs((px[3] ?? 0) - 128)).toBeLessThanOrEqual(1)

    const named = runExport(design, { frameIds: ['p1-sq'], type: 'png', name: '{design} - {page} - {frame}' })
    expect(named.name).toBe('Summer- sale - Hero - Square.png')
    expect(named.bytes).toEqual(png.bytes)

    const low = runExport(design, { frameIds: ['p1-sq'], type: 'jpg', quality: 20 })
    const high = runExport(design, { frameIds: ['p1-sq'], type: 'jpg', quality: 95 })
    expect(high).toMatchObject({ name: 'Square.jpg', type: 'image/jpeg' })
    expect(low.bytes.length).toBeLessThan(high.bytes.length)
    expect(runExport(design, { frameIds: ['p1-sq'], type: 'jpg', quality: 95 }).bytes).toEqual(high.bytes)
    // Half red over white is pink.
    const [r = 0, g = 0, b = 0] = pixelAt(high.bytes, 100, 100).px
    expect(r).toBeGreaterThan(245)
    expect(Math.abs(g - 127)).toBeLessThanOrEqual(4)
    expect(Math.abs(b - 127)).toBeLessThanOrEqual(4)
  })

  it('exports WebP (transparent, lossless parity with PNG, lossy smaller) and scale-invariant PDF/SVG vectors', () => {
    const webp = runExport(design, { frameIds: ['p1-sq'], type: 'webp' })
    expect(webp).toMatchObject({ name: 'Square.webp', type: 'image/webp' })
    const ascii = (from: number, to: number) => String.fromCharCode(...webp.bytes.subarray(from, to))
    expect([ascii(0, 4), ascii(8, 12)]).toEqual(['RIFF', 'WEBP'])
    const { px, size } = pixelAt(webp.bytes, 100, 100)
    expect(size).toEqual([120, 120])
    expect(px[0]).toBeGreaterThan(245)
    expect(Math.abs((px[3] ?? 0) - 128)).toBeLessThanOrEqual(1)

    const textReq = { frameIds: ['p2-story'], type: 'webp', scale: 2 } as const
    const lossless = runExport(design, { ...textReq, quality: 100 })
    const png = runExport(design, { ...textReq, type: 'png' })
    expect(pixelsOf(lossless.bytes)).toEqual(pixelsOf(png.bytes))
    expect(runExport(design, { ...textReq, quality: 40 }).bytes.length).toBeLessThan(lossless.bytes.length)

    for (const type of ['pdf', 'svg'] as const) {
      const at1 = runExport(design, { frameIds: ['p2-sq'], type })
      const at3 = runExport(design, { frameIds: ['p2-sq'], type, scale: 3 })
      expect(at3).toEqual(at1)
      expect(at3.name).toBe(`Square.${type}`)
    }
  })

  it('renders 2x/3x raster exports at true vector density and numbers repeated names before scale', () => {
    const at2 = runExport(design, { frameIds: ['p1-sq'], type: 'png', scale: 2 })
    expect(at2.name).toBe('Square@2x.png')
    expect(pixelAt(at2.bytes, 0, 0).size).toEqual([240, 240])
    expect(pixelAt(at2.bytes, 19, 19).px.slice(0, 3)).toEqual([255, 0, 0])
    expect(pixelAt(at2.bytes, 20, 20).px).toEqual([0, 0, 255, 255])
    expect(pixelAt(at2.bytes, 99, 99).px).toEqual([0, 0, 255, 255])
    expect(pixelAt(at2.bytes, 100, 100).px.slice(0, 3)).toEqual([255, 0, 0])

    const at3 = runExport(design, { frameIds: ['p1-story'], type: 'jpg', scale: 3 })
    expect(at3.name).toBe('Story 9-16@3x.jpg')
    expect(pixelAt(at3.bytes, 0, 0).size).toEqual([270, 480])

    const dupScaled = runExport(design, { frameIds: ['p1-sq', 'p2-sq'], type: 'webp', scale: 2 })
    expect(readZip(dupScaled.bytes).map((e) => e.path)).toEqual(['Square@2x.webp', 'Square 2@2x.webp'])

    const shapes = (k: number) => ({
      meta: { designId: 'd', name: 'Dense' },
      pages: { p1: { name: 'P', order: 'a0' } },
      frames: { f: { pageId: 'p1', name: 'F', width: 60 * k, height: 40 * k, x: 0, y: 0, fills: [], order: 'a0' } },
      nodes: {
        oval: {
          type: 'graphic',
          parentId: 'f',
          index: 'a0',
          link: 'oval',
          name: 'Oval',
          props: {
            x: 7.3 * k,
            y: 5.1 * k,
            width: 30.7 * k,
            height: 20.2 * k,
            shape: { kind: 'ellipse' },
            fills: [{ type: 'solid', color: '#7C4DFFFF' }],
          },
        },
        dot: {
          type: 'graphic',
          parentId: 'f',
          index: 'a1',
          link: 'dot',
          name: 'Dot',
          props: {
            x: 10 * k,
            y: 22 * k,
            width: 15 * k,
            height: 12 * k,
            shape: { kind: 'ellipse' },
            fills: [{ type: 'solid', color: '#FFC400FF' }],
            effects: [{ type: 'layerBlur', radius: 3 * k }],
          },
        },
      },
    })
    const dense2x = pixelsOf(runExport(shapes(1), { frameIds: ['f'], type: 'png', scale: 2 }).bytes)
    const twiceAsBig = pixelsOf(runExport(shapes(2), { frameIds: ['f'], type: 'png' }).bytes)
    const at1x = pixelsOf(runExport(shapes(1), { frameIds: ['f'], type: 'png' }).bytes)
    const enlarged = Array.from({ length: 120 * 80 * 4 }, (_, i) => {
      const [x, y] = [Math.floor(i / 4) % 120, Math.floor(i / 4 / 120)]
      return at1x[(Math.floor(y / 2) * 60 + Math.floor(x / 2)) * 4 + (i % 4)]
    })
    const differing = (a: number[], b: (number | undefined)[]) =>
      a.filter((v, i) => Math.abs(v - (b[i] ?? 0)) > 1).length
    expect(differing(dense2x, twiceAsBig)).toBe(0)
    expect(differing(dense2x, enlarged)).toBeGreaterThan(500)
  })

  it('packs multi-frame exports in order with case-insensitive, page-order, and sanitized-name numbering', () => {
    const seen: number[] = []
    const shouted = { ...design, frames: { ...design.frames, 'p2-sq': { ...design.frames['p2-sq'], name: 'SQUARE' } } }
    const file = runExport(shouted, { frameIds: ['p1-sq', 'p2-sq', 'p1-story', 'p2-story'], type: 'png' }, (done) =>
      seen.push(done),
    )
    expect(file).toMatchObject({ name: 'Summer- sale.zip', type: 'application/zip' })
    expect(seen).toEqual([1, 2, 3, 4])
    const entries = readZip(file.bytes)
    expect(entries.map((e) => e.path)).toEqual(['Square.png', 'SQUARE 2.png', 'Story 9-16.png', 'Story 9-16 2.png'])
    expect(entries[3]?.bytes).toEqual(runExport(design, { frameIds: ['p2-story'], type: 'png' }).bytes)

    // Same-page duplicates are numbered by page order regardless of selection order, including sanitized collisions.
    const promo = (name: string, order: string) => ({ ...design.frames['p1-sq'], width: 40, height: 40, name, order })
    const promos = {
      ...design,
      pages: { p1: design.pages.p1 },
      frames: { a: promo('Sale/Promo', 'a0'), b: promo('Sale-Promo', 'a1'), c: promo('Sale-Promo', 'a2') },
      nodes: {},
    }
    expect(
      readZip(runExport(promos, { frameIds: ['c', 'b'], type: 'png', name: '{page} {frame}' }).bytes).map(
        (e) => e.path,
      ),
    ).toEqual(['Hero Sale-Promo 3.png', 'Hero Sale-Promo 2.png'])
    expect(runExport(promos, { frameIds: ['b'], type: 'svg' }).name).toBe('Sale-Promo 2.svg')
  })

  it('omits canvas chrome (sections, connectors, stars) across PNG, JPG, PDF, and SVG', () => {
    const sectioned = {
      ...design,
      frames: {
        ...design.frames,
        'p1-sq': { ...design.frames['p1-sq'], sectionId: 'hero', starred: true },
        'p1-story': { ...design.frames['p1-story'], sectionId: 'hero' },
      },
      sections: { hero: { pageId: 'p1', title: 'Hero ads', order: 'a0' } },
      connectors: { one: { pageId: 'p1', from: 'p1-sq', to: 'p1-story', order: 'a0' } },
    }
    for (const type of ['png', 'jpg', 'pdf', 'svg'] as const) {
      const req = { frameIds: ['p1-sq'], type }
      expect(runExport(sectioned, req)).toEqual(runExport(design, req))
    }
  })

  it('validates requests and rejects oversized raster frames before drawing any frame', () => {
    for (const id of ['nope', 'p1', 'box']) {
      expect(() => runExport(design, { frameIds: ['p1-sq', id], type: 'png' })).toThrow(`no frame "${id}"`)
    }
    expect(() => runExport(design, { frameIds: [], type: 'png' })).toThrow()
    expect(() => runExport(design, { frameIds: ['p1-sq'], type: 'jpg', quality: 0 })).toThrow()

    const big = {
      ...design,
      frames: {
        ...design.frames,
        wide: { ...design.frames['p2-sq'], name: 'Billboard', width: 6_000, height: 100, order: 'a2' },
      },
    }
    const drawn: number[] = []
    const run = (type: 'png' | 'jpg' | 'webp' | 'pdf', scale: 1 | 2 | 3) =>
      runExport(big, { frameIds: ['p1-sq', 'wide'], type, scale }, (done) => drawn.push(done))
    for (const type of ['png', 'jpg', 'webp'] as const) {
      expect(() => run(type, 3)).toThrow('too big to export at 3x: "Billboard"')
    }
    expect(drawn).toEqual([])
    expect(readZip(run('png', 2).bytes).map((e) => e.path)).toEqual(['Square@2x.png', 'Billboard@2x.png'])
    expect(run('pdf', 3).name).toBe('Summer- sale.zip')
  })
})

describe('fileName, zip, and crc32', () => {
  it('sanitizes file names, expands placeholders, computes CRC-32, and writes UTF-8 zip archives', () => {
    expect(fileName('{design}/{page}', { design: 'A:B', page: '..x', frame: 'f' })).toBe('A-B-..x')
    expect(fileName('{frame}', { design: 'd', page: 'p', frame: '   ' })).toBe('untitled')
    const values = { design: 'Cold brew', page: 'Cover', frame: 'Story' }
    expect(DEFAULT_EXPORT_NAME).toBe('{frame}')
    expect(fileName('{design} - {page} - {frame}', values)).toBe('Cold brew - Cover - Story')
    expect(fileName('{size}', values)).toBe('{size}')
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)

    const entries = [
      { path: 'Carré/a.txt', bytes: new TextEncoder().encode('hello') },
      { path: 'b.bin', bytes: new Uint8Array([0, 1, 2, 255]) },
    ]
    const archive = zip(entries)
    const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength)
    // Local file header signature (PK\x03\x04) and UTF-8 language encoding flag (bit 11 = 0x0800).
    expect(view.getUint32(0, true)).toBe(0x04034b50)
    expect(view.getUint16(6, true) & 0x0800).toBe(0x0800)
    expect(readZip(archive)).toEqual(entries)
  })
})

describe('exportVariantBatch', () => {
  const variantDesign = {
    meta: { designId: 'd', name: 'Spring Launch' },
    pages: { p1: { name: 'Main', order: 'a0' } },
    frames: {
      sq: {
        pageId: 'p1',
        name: 'Square',
        width: 40,
        height: 40,
        x: 0,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        bindings: { fill: 'var:bg' },
        order: 'a0',
      },
      story: {
        pageId: 'p1',
        name: 'Story 9:16',
        width: 40,
        height: 60,
        x: 100,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        bindings: { fill: 'var:bg' },
        order: 'a1',
      },
    },
    nodes: {},
  }

  it('renders Sizes × Variants with overrides, supports folder layouts, and cancels on AbortSignal', async () => {
    const progress: [number, number][] = []
    const byVariant = await exportVariantBatch(
      ck,
      variantDesign,
      {
        frameIds: ['sq', 'story'],
        variants: [
          {
            id: 'v1',
            label: 'Matcha Latte',
            frameVariables: { sq: { 'var:bg': '#00FF00FF' }, story: { 'var:bg': '#FF00FFFF' } },
          },
          {
            id: 'v2',
            label: 'Cold Brew',
            frameVariables: { sq: { 'var:bg': '#0000FFFF' }, story: { 'var:bg': '#0000FFFF' } },
          },
        ],
        type: 'png',
        folderStructure: 'by-variant',
      },
      bytes,
      { onProgress: (done, total) => progress.push([done, total]) },
    )
    expect(byVariant).toMatchObject({ name: 'Spring Launch-variants.zip', type: 'application/zip' })
    expect(progress).toEqual([
      [1, 4],
      [2, 4],
      [3, 4],
      [4, 4],
    ])
    const entries = new Map(readZip(byVariant.bytes).map((e) => [e.path, e.bytes]))
    expect([...entries.keys()]).toEqual([
      'Matcha Latte/Square.png',
      'Matcha Latte/Story 9-16.png',
      'Cold Brew/Square.png',
      'Cold Brew/Story 9-16.png',
    ])
    expect(pixelAt(entries.get('Matcha Latte/Square.png') as Uint8Array, 10, 10).px).toEqual([0, 255, 0, 255])
    expect(pixelAt(entries.get('Matcha Latte/Story 9-16.png') as Uint8Array, 10, 10).px).toEqual([255, 0, 255, 255])
    expect(pixelAt(entries.get('Cold Brew/Square.png') as Uint8Array, 10, 10).px).toEqual([0, 0, 255, 255])

    const one = {
      frameIds: ['sq'],
      variants: [{ id: 'v1', label: 'Matcha', frameVariables: { sq: { 'var:bg': '#112233FF' } } }],
      type: 'png' as const,
    }
    const bySize = await exportVariantBatch(ck, variantDesign, { ...one, folderStructure: 'by-size' }, bytes)
    expect(readZip(bySize.bytes).map((e) => e.path)).toEqual(['Square/Matcha.png'])
    const flat = await exportVariantBatch(ck, variantDesign, { ...one, folderStructure: 'flat' }, bytes)
    expect(readZip(flat.bytes).map((e) => e.path)).toEqual(['Square_Matcha.png'])

    const controller = new AbortController()
    controller.abort()
    await expect(exportVariantBatch(ck, variantDesign, one, bytes, { signal: controller.signal })).rejects.toThrow(
      'export cancelled',
    )
  })
})
