import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { CanvasKit } from '@dazbee/canvaskit'
import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { renderPixels, type ResourceBytes, type ResourceCache } from '@dazbee/renderer'

export interface Pixels {
  width: number
  height: number
  pixels: Uint8Array
}

export const ASSETS_DIR = join(import.meta.dirname, '..', 'assets')
export const REFERENCE_DIR = join(import.meta.dirname, '..', 'reference')
export const OUTPUT_DIR = join(import.meta.dirname, '..', 'output')

let cachedImages: Record<string, Uint8Array> | undefined
let cachedFonts: ReturnType<typeof loadFontFiles> | undefined

/** The shipped fonts and every fixture image, as bytes (read once per worker process). */
export function fixtureResources(): ResourceBytes {
  cachedImages ??= Object.fromEntries(
    readdirSync(ASSETS_DIR)
      .filter((f) => /\.(jpg|png)$/.test(f))
      .map((f) => [f.replace(/\.(jpg|png)$/, ''), new Uint8Array(readFileSync(join(ASSETS_DIR, f)))]),
  )
  cachedFonts ??= loadFontFiles()
  return { fonts: [...cachedFonts], fallbackFamilies: [...FALLBACK_FAMILIES], images: { ...cachedImages } }
}

/**
 * A fixture's frame drawn at 1x on the CPU surface: its reference image where it has one, which
 * render.test.ts holds the render to pixel for pixel, else drawn here.
 */
export function cpuRender(
  ck: CanvasKit,
  { name, json, frameId }: { name: string; json: unknown; frameId: string },
  bytes: ResourceBytes,
  cache: ResourceCache,
): Pixels {
  const reference = join(REFERENCE_DIR, name, `${frameId}.png`)
  return existsSync(reference)
    ? decodePng(ck, new Uint8Array(readFileSync(reference)))
    : renderPixels(ck, json, frameId, bytes, cache)
}

/** Decodes a PNG to unpremultiplied RGBA with CanvasKit. */
export function decodePng(ck: CanvasKit, png: Uint8Array): Pixels {
  const image = ck.MakeImageFromEncoded(png)
  if (!image) throw new Error('not a PNG CanvasKit can read')
  const width = image.width()
  const height = image.height()
  const pixels = image.readPixels(0, 0, {
    width,
    height,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  })
  image.delete()
  if (!(pixels instanceof Uint8Array)) throw new Error('could not read the PNG pixels')
  return { width, height, pixels }
}

export function encodePng(ck: CanvasKit, { width, height, pixels }: Pixels): Uint8Array {
  const image = ck.MakeImage(
    {
      width,
      height,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB,
    },
    pixels,
    width * 4,
  )
  const png = image?.encodeToBytes()
  image?.delete()
  if (!png) throw new Error('could not encode a PNG')
  return png
}

/**
 * Counts pixels that differ in any channel. The diff image shows the expected image faded,
 * with every differing pixel in solid magenta.
 */
export function comparePixels(expected: Pixels, actual: Pixels): { differing: number; diff: Pixels } {
  if (expected.width !== actual.width || expected.height !== actual.height) {
    throw new Error(
      `size ${actual.width}×${actual.height} differs from the reference ${expected.width}×${expected.height}`,
    )
  }
  const diff = new Uint8Array(expected.pixels.length)
  let differing = 0
  for (let i = 0; i < diff.length; i += 4) {
    const same =
      expected.pixels[i] === actual.pixels[i] &&
      expected.pixels[i + 1] === actual.pixels[i + 1] &&
      expected.pixels[i + 2] === actual.pixels[i + 2] &&
      expected.pixels[i + 3] === actual.pixels[i + 3]
    if (same) {
      const grey =
        255 -
        Math.round(
          (255 - ((expected.pixels[i] ?? 0) + (expected.pixels[i + 1] ?? 0) + (expected.pixels[i + 2] ?? 0)) / 3) / 4,
        )
      diff.set([grey, grey, grey, 255], i)
    } else {
      differing++
      diff.set([255, 0, 255, 255], i)
    }
  }
  return { differing, diff: { width: expected.width, height: expected.height, pixels: diff } }
}

/** The red, green and blue of the pixel at x, y. */
export function at(image: Pick<Pixels, 'width' | 'pixels'>, x: number, y: number): number[] {
  return rgbaAt(image, x, y).slice(0, 3)
}

/** The red, green, blue and alpha of the pixel at x, y. */
export function rgbaAt(image: Pick<Pixels, 'width' | 'pixels'>, x: number, y: number): number[] {
  const i = (y * image.width + x) * 4
  return [...image.pixels.slice(i, i + 4)]
}

/** The pixels mirrored across their vertical (`x`) or horizontal (`y`) centre line. */
export function mirrored({ width, height, pixels }: Pixels, axis: 'x' | 'y'): Pixels {
  const out = new Uint8Array(pixels.length)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const from = axis === 'x' ? (y * width + width - 1 - x) * 4 : ((height - 1 - y) * width + x) * 4
      out.set(pixels.subarray(from, from + 4), (y * width + x) * 4)
    }
  return { width, height, pixels: out }
}
