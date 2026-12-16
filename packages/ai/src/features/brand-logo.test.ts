import { describe, expect, it } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'

import { canvasKitGrowth, pngOf } from '../test-ai.ts'
import { LOGO_SIDE, logoPng } from './brand-logo.ts'
import { logoFile } from './brand-scan-kit.ts'

/** The PNG's size and the RGB of its pixel at `x`, `y`. */
async function pixelOf(png: Uint8Array, x: number, y: number) {
  const ck = await loadCanvasKit()
  const image = ck.MakeImageFromEncoded(png)
  if (!image) throw new Error('not a picture')
  const width = image.width()
  const height = image.height()
  const pixels = image.readPixels(x, y, {
    width: 1,
    height: 1,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  })
  image.delete()
  return { width, height, rgb: [...(pixels ?? [])].slice(0, 3) }
}

const svg = (body: string, box = '0 0 120 40') =>
  new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${body}</svg>`)

describe('the logo as the brand core is shown it', () => {
  it('frees the memory each logo is drawn in', async () => {
    const picture = await pngOf(800, 300, [23, 116, 255, 255], { quarter: true })
    expect(await canvasKitGrowth(() => logoPng(picture), 100)).toBeLessThan(16_000_000)
  })

  it('draws an SVG file at its longer side, on white with a margin', async () => {
    const png = await logoPng(svg('<rect x="10" y="5" width="100" height="30" fill="#1774ff"/>'))
    if (!png) throw new Error('no logo')
    // Drawn 1024 wide, the rectangle is trimmed out of its empty edges: 100 × 30 of 120 × 40.
    const box = Math.round((LOGO_SIDE * 100) / 120)
    const pad = Math.round(0.08 * box)
    const corner = await pixelOf(png, 2, 2)
    expect(Math.abs(corner.width - (box + 2 * pad))).toBeLessThanOrEqual(2)
    expect(corner.rgb).toEqual([255, 255, 255])
    expect((await pixelOf(png, Math.round(corner.width / 2), Math.round(corner.height / 2))).rgb).toEqual([
      23, 116, 255,
    ])
  })

  it('reads an SVG written into its address, as a site gives it', async () => {
    const markup = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50"><circle cx="25" cy="25" r="20"/></svg>'
    for (const link of [
      `data:image/svg+xml;utf8,${encodeURIComponent(markup)}`,
      `data:image/svg+xml;base64,${Buffer.from(markup).toString('base64')}`,
      // Written raw, with a bare % that is no escape.
      `data:image/svg+xml;utf8,${markup.replace('viewBox="0 0 50 50"', 'width="100%" viewBox="0 0 50 50"')}`,
    ]) {
      const file = await logoFile({}, link)
      const png = file ? await logoPng(file.bytes) : null
      if (!png) throw new Error(`no logo from ${link.slice(0, 30)}`)
      const drawn = await pixelOf(png, 0, 0)
      expect(drawn.width).toBe(drawn.height)
      expect((await pixelOf(png, Math.round(drawn.width / 2), Math.round(drawn.height / 2))).rgb).toEqual([0, 0, 0])
    }
  })

  it('scales a picture up to its longer side and trims it to what it inks', async () => {
    // A 110 × 40 PNG inked over its top-left quarter only.
    const png = await logoPng(await pngOf(110, 40, [200, 30, 40, 255], { quarter: true }))
    if (!png) throw new Error('no logo')
    const box = Math.round(LOGO_SIDE / 2)
    const drawn = await pixelOf(png, 1, 1)
    expect(Math.abs(drawn.width - (box + 2 * Math.round(0.08 * box)))).toBeLessThanOrEqual(6)
    expect(drawn.rgb).toEqual([255, 255, 255])
    expect((await pixelOf(png, Math.round(drawn.width / 2), Math.round(drawn.height / 2))).rgb).toEqual([200, 30, 40])
  })

  it('lays a white logo on near-black, so it is seen', async () => {
    const png = await logoPng(svg('<rect width="120" height="40" fill="#ffffff"/>'))
    if (!png) throw new Error('no logo')
    expect((await pixelOf(png, 1, 1)).rgb).toEqual([17, 17, 17])
  })

  it('leaves out a broken logo, and one whose words are drawn with no font', async () => {
    expect(await logoPng(new TextEncoder().encode('not a picture at all'))).toBeNull()
    expect(await logoPng(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]))).toBeNull()
    expect(await logoPng(svg('<text x="0" y="30" font-size="30">Brand</text>'))).toBeNull()
    expect(await logoPng(svg(''))).toBeNull()
  })
})
