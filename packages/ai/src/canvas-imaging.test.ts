// Consolidated CanvasKit image-processing tests: marks, view/reference sizing, logo rendering, design sheets, and look grids.
import { beforeAll, describe, expect, it } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'
import { readImageHeader } from '@dazbee/schema'

import { LOGO_SIDE, logoPng } from './features/brand-logo.ts'
import { logoFile } from './features/brand-scan-kit.ts'
import { designLabels, drawSheet, SHEET_TILE } from './features/design-sheets.ts'
import { drawGrids, GRID_COLUMNS, GRID_ROWS, TILE_HEIGHT, TILE_WIDTH } from './features/look-grids.ts'
import { drawMarks, MARKED_SIDE } from './marks.ts'
import { fittedSize, viewedPicture } from './sellers/picture-view.ts'
import { patchesOf, REFERENCE_PATCHES, referenceSize, sizedReference } from './sellers/reference-size.ts'
import { heapGrowth, pngOf } from './test-ai.ts'

let ck: Awaited<ReturnType<typeof loadCanvasKit>>

beforeAll(async () => {
  ck = await loadCanvasKit()
})

function decodePixels(bytes: Uint8Array) {
  const image = ck.MakeImageFromEncoded(bytes)
  if (!image) throw new Error('not a picture')
  const info = {
    width: image.width(),
    height: image.height(),
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  }
  const pixels = image.readPixels(0, 0, info) as Uint8Array
  image.delete()
  const at = (x: number, y: number) => [
    ...pixels.slice(
      (Math.floor(y) * info.width + Math.floor(x)) * 4,
      (Math.floor(y) * info.width + Math.floor(x)) * 4 + 4,
    ),
  ]
  return { width: info.width, height: info.height, at }
}

const near = (got: number[], want: readonly number[], tol = 16) =>
  want.every((value, i) => Math.abs((got[i] ?? 0) - value) <= tol)

describe('drawMarks', () => {
  it('overlays marks stretched to picture, downscales > MARKED_SIDE, and rejects invalid marks', async () => {
    const picture = await pngOf(64, 32, [255, 0, 0, 255])
    const marks = await pngOf(32, 16, [0, 0, 255, 255], { quarter: true })
    const marked = decodePixels(await drawMarks(picture, marks))
    expect([marked.width, marked.height]).toEqual([64, 32])
    expect(marked.at(4, 4)).toEqual([0, 0, 255, 255])
    expect(marked.at(48, 24)).toEqual([255, 0, 0, 255])

    const big = await pngOf(4096, 2048, [255, 0, 0, 255])
    const scaled = decodePixels(await drawMarks(big, marks))
    expect([scaled.width, scaled.height]).toEqual([MARKED_SIDE, MARKED_SIDE / 2])

    await expect(drawMarks(picture, new Uint8Array(8))).rejects.toThrow('the marks are not a picture')
  })
})

describe('viewedPicture & sizedReference', () => {
  it('computes fitted sizes, OpenAI patch counts, and downscales within 576 patches', () => {
    expect(fittedSize({ width: 2048, height: 1024 }, 512)).toEqual({ width: 512, height: 256 })
    expect(fittedSize({ width: 400, height: 300 }, 512)).toEqual({ width: 400, height: 300 })
    expect([patchesOf({ width: 1536, height: 860 }), patchesOf({ width: 1024, height: 573 })]).toEqual([1296, 576])
    expect(referenceSize({ width: 768, height: 768 })).toEqual({ width: 768, height: 768 })
    expect(referenceSize({ width: 1024, height: 1024 })).toEqual({ width: 768, height: 768 })
    const fitted = referenceSize({ width: 2400, height: 1343 })
    expect(patchesOf(fitted)).toBeLessThanOrEqual(REFERENCE_PATCHES)
    expect(patchesOf({ width: fitted.width + 32, height: fitted.height + 32 })).toBeGreaterThan(REFERENCE_PATCHES)
  })

  it('passes small/unreadable bytes unchanged and preserves alpha on downscaled reference PNGs without leaking', async () => {
    const small = await pngOf(400, 300, [200, 120, 40, 255])
    const unread = new Uint8Array([1, 2, 3])
    expect(await viewedPicture(small, { side: 512, detail: 'low' })).toBe(small)
    expect(await viewedPicture(unread, { side: 512, detail: 'low' })).toBe(unread)
    expect(await sizedReference(small)).toBe(small)
    expect(await sizedReference(unread)).toBe(unread)

    const big = await pngOf(2048, 1024, [200, 120, 40, 255], { quarter: true })
    expect(readImageHeader(await viewedPicture(big, { side: 1024, detail: 'high' }))).toMatchObject({
      contentType: 'image/jpeg',
      width: 1024,
      height: 512,
    })

    const sent = await sizedReference(big)
    const decoded = decodePixels(sent)
    expect(readImageHeader(sent)).toMatchObject({ contentType: 'image/png' })
    expect(patchesOf(decoded)).toBeLessThanOrEqual(REFERENCE_PATCHES)
    expect([decoded.at(10, 10)[3], decoded.at(decoded.width - 10, decoded.height - 10)[3]]).toEqual([255, 0])
    expect(await sizedReference(sent)).toBe(sent)
    expect(await heapGrowth(() => viewedPicture(big, { side: 1024, detail: 'high' }), 6)).toBeLessThan(16_000_000)
  })
})

describe('brand-logo', () => {
  const svg = (body: string) =>
    new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40">${body}</svg>`)

  it('renders SVG, data-URI SVG, and PNG logos trimmed with contrast backdrop, and rejects invalid/fontless inputs', async () => {
    const png = await logoPng(svg('<rect x="10" y="5" width="100" height="30" fill="#1774ff"/>'))
    if (!png) throw new Error('no logo')
    const box = Math.round((LOGO_SIDE * 100) / 120)
    const pad = Math.round(0.08 * box)
    const decoded = decodePixels(png)
    expect(Math.abs(decoded.width - (box + 2 * pad))).toBeLessThanOrEqual(2)
    expect(decoded.at(2, 2).slice(0, 3)).toEqual([255, 255, 255])
    expect(decoded.at(decoded.width / 2, decoded.height / 2).slice(0, 3)).toEqual([23, 116, 255])

    const white = await logoPng(svg('<rect width="120" height="40" fill="#ffffff"/>'))
    if (!white) throw new Error('no white logo')
    expect(decodePixels(white).at(1, 1).slice(0, 3)).toEqual([17, 17, 17])

    const markup = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50"><circle cx="25" cy="25" r="20"/></svg>'
    const file = await logoFile({}, `data:image/svg+xml;base64,${Buffer.from(markup).toString('base64')}`)
    expect(file && (await logoPng(file.bytes))).not.toBeNull()

    expect(await logoPng(new TextEncoder().encode('not a picture'))).toBeNull()
    expect(await logoPng(svg('<text x="0" y="30" font-size="30">Brand</text>'))).toBeNull()
    expect(await logoPng(svg(''))).toBeNull()
  })
})

describe('design-sheets & look-grids', () => {
  it('draws design sheets with layout rows, labels, fallback tiles, and assigns designLabels', async () => {
    const red = await pngOf(300, 150, [220, 30, 30, 255])
    const green = await pngOf(100, 200, [30, 180, 60, 255])
    const sheet = await drawSheet('Studio', [
      {
        name: 'Hero',
        designs: [
          { label: 'D1', picture: red },
          { label: 'D2', picture: green },
        ],
      },
      { name: 'Review', designs: [{ label: 'D3', picture: new Uint8Array() }] },
    ])
    if (!sheet) throw new Error('no sheet')
    const { width, height, at } = decodePixels(sheet)
    expect([width, height]).toEqual([2 * (SHEET_TILE + 8) + 8, 2 * (22 + SHEET_TILE + 30) + 8])
    const top = 8 + 22
    expect(near(at(8 + 120, top + 50), [220, 30, 30])).toBe(true)
    expect(near(at(8 + 40, top + 17), [0, 0, 0])).toBe(true)
    const row2 = 8 + 22 + SHEET_TILE + 30 + 22
    expect(near(at(8 + 100, row2 + 100), [255, 255, 255])).toBe(true)
    expect(await drawSheet('Studio', [])).toBeNull()

    expect(
      Object.fromEntries(
        designLabels([{ layouts: [{ pastAds: ['a', 'b'] }] }, { layouts: [{ pastAds: ['c', 'a'] }] }]),
      ),
    ).toEqual({ a: 'D4', b: 'D2', c: 'D3' })
  })

  it('paginates 21 pictures across 2 numbered grids and leaves undecodable tiles white', async () => {
    const red = await pngOf(200, 250, [200, 40, 40, 255])
    const blue = await pngOf(200, 250, [40, 60, 200, 255])
    const pictures = [...Array.from({ length: 20 }, () => red), blue]
    const grids = await drawGrids(pictures)
    expect(grids).toHaveLength(2)
    const [g0, g1] = grids
    if (!g0 || !g1) throw new Error('expected 2 grids')
    const first = decodePixels(g0)
    expect([first.width, first.height]).toEqual([GRID_COLUMNS * TILE_WIDTH, GRID_ROWS * TILE_HEIGHT])
    expect(near(first.at(TILE_WIDTH / 2, TILE_HEIGHT / 2), [200, 40, 40])).toBe(true)
    const second = decodePixels(g1)
    expect(near(second.at(TILE_WIDTH / 2, TILE_HEIGHT / 2), [40, 60, 200])).toBe(true)
    expect(near(second.at(TILE_WIDTH + TILE_WIDTH / 2, TILE_HEIGHT / 2), [255, 255, 255])).toBe(true)

    const [fb] = await drawGrids([new Uint8Array([1, 2, 3])])
    if (!fb) throw new Error('expected fallback grid')
    const fallback = decodePixels(fb)
    expect(near(fallback.at(150, 150), [255, 255, 255])).toBe(true)
  })
})
