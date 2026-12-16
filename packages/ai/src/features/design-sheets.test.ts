// A look's design sheet, drawn from plain coloured pictures and read back pixel by pixel: a row a layout under its
// heading, each design's picture fitted into its tile with its label's black box at the tile's top left; and the
// labels the designs are given across the looks.
import { describe, expect, it } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'

import { canvasKitGrowth, pngOf } from '../test-ai.ts'
import { designLabels, drawSheet, SHEET_TILE } from './design-sheets.ts'

/** The pixels of the JPEG `sheet`, and their colour at `x`, `y`. */
async function pixelsOf(sheet: Uint8Array) {
  const ck = await loadCanvasKit()
  const image = ck.MakeImageFromEncoded(sheet)
  if (!image) throw new Error('the sheet is not a picture')
  const info = {
    width: image.width(),
    height: image.height(),
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  }
  const pixels = image.readPixels(0, 0, info) as Uint8Array
  image.delete()
  const at = (x: number, y: number) => [...pixels.slice((y * info.width + x) * 4, (y * info.width + x) * 4 + 3)]
  return { width: info.width, height: info.height, at }
}

/** Whether `got` is `want` within what a JPEG changes. */
function near(got: number[], want: readonly number[]): boolean {
  return got.every((value, i) => Math.abs(value - (want[i] ?? 0)) <= 16)
}

describe('drawSheet', () => {
  it('draws a row a layout, each design fitted into its tile under the heading, with its label at the top left', async () => {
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
      { name: 'Review', designs: [{ label: 'D3', picture: green }] },
    ])
    if (!sheet) throw new Error('no sheet')
    const { width, height, at } = await pixelsOf(sheet)
    // Two tiles wide, as its widest row, and two rows of a heading, a tile and the space below.
    expect([width, height]).toEqual([2 * (SHEET_TILE + 8) + 8, 2 * (22 + SHEET_TILE + 30) + 8])

    // The red picture fills its tile's width and half its height, from the tile's top left; white below it.
    const top = 8 + 22
    expect(near(at(8 + 120, top + 50), [220, 30, 30])).toBe(true)
    expect(near(at(8 + 120, top + 120), [255, 255, 255])).toBe(true)
    // Its label's black box sits on the tile's top left, beside the white figures.
    expect(near(at(8 + 40, top + 17), [0, 0, 0])).toBe(true)
    // The green picture, twice as tall as wide, fills its tile's height and half its width.
    const second = 8 + SHEET_TILE + 8
    expect(near(at(second + 50, top + 120), [30, 180, 60])).toBe(true)
    expect(near(at(second + 120, top + 120), [255, 255, 255])).toBe(true)
    // The second row's only tile is the green picture; the rest of the row stays white.
    const row = 8 + 22 + SHEET_TILE + 30 + 22
    expect(near(at(8 + 50, row + 120), [30, 180, 60])).toBe(true)
    expect(near(at(second + 75, row + 75), [255, 255, 255])).toBe(true)
  })

  it('leaves a tile white with its label when its picture can’t be decoded, and draws no sheet without layouts', async () => {
    const sheet = await drawSheet('Studio', [{ name: 'Hero', designs: [{ label: 'D1', picture: new Uint8Array() }] }])
    if (!sheet) throw new Error('no sheet')
    const { at } = await pixelsOf(sheet)
    expect(near(at(8 + 100, 8 + 22 + 100), [255, 255, 255])).toBe(true)
    expect(near(at(8 + 40, 8 + 22 + 17), [0, 0, 0])).toBe(true)
    expect(await drawSheet('Studio', [])).toBeNull()
  })

  it('frees the memory each sheet is drawn in', async () => {
    const picture = await pngOf(400, 500, [30, 180, 60, 255])
    const rows = [{ name: 'Hero', designs: [1, 2, 3, 4].map((n) => ({ label: `D${n}`, picture })) }]
    expect(await canvasKitGrowth(() => drawSheet('Studio', rows), 150)).toBeLessThan(16_000_000)
  })
})

describe('designLabels', () => {
  it('numbers every design D1, D2, … across the looks and their layouts, a design placed twice keeping its later label', () => {
    const labels = designLabels([
      { layouts: [{ pastAds: ['a', 'b'] }, { pastAds: ['c'] }] },
      { layouts: [{ pastAds: ['d', 'a'] }] },
    ])
    expect(Object.fromEntries(labels)).toEqual({ a: 'D5', b: 'D2', c: 'D3', d: 'D4' })
  })
})
