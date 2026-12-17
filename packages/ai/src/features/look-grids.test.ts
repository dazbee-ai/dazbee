// The families call's grids, drawn from plain coloured pictures and read back pixel by pixel: each picture in its
// numbered tile, fitted to the tile, with its number's black box at the tile's top left.
import { describe, expect, it } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'

import { heapGrowth, pngOf } from '../test-ai.ts'
import { drawGrids, GRID_COLUMNS, GRID_ROWS, TILE_HEIGHT, TILE_WIDTH } from './look-grids.ts'

/** A colour of its own for the picture numbered `n`, far from white, black and its neighbours. */
function colourOf(n: number): [number, number, number, number] {
  return [40 + ((n * 53) % 180), 40 + ((n * 97) % 180), 40 + ((n * 31) % 180), 255]
}

/** The pixels of the JPEG `grid`, and their colour at `x`, `y`. */
async function pixelsOf(grid: Uint8Array) {
  const ck = await loadCanvasKit()
  const image = ck.MakeImageFromEncoded(grid)
  if (!image) throw new Error('the grid is not a picture')
  const info = {
    width: image.width(),
    height: image.height(),
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  }
  const pixels = image.readPixels(0, 0, info) as Uint8Array
  image.delete()
  const at = (px: number, py: number) => {
    const [x, y] = [Math.floor(px), Math.floor(py)]
    return [...pixels.slice((y * info.width + x) * 4, (y * info.width + x) * 4 + 3)]
  }
  /** How much of the box from `left`, `top` to `right`, `bottom` is dark. */
  const darkShare = (left: number, top: number, right: number, bottom: number) => {
    let darkPixels = 0
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) if (dark(at(x, y))) darkPixels++
    return darkPixels / ((right - left) * (bottom - top))
  }
  return { width: info.width, height: info.height, at, darkShare }
}

/** Whether `got` is dark, as the number's black box is beside its white figures, whatever a JPEG blurs. */
function dark(got: number[]): boolean {
  return got.every((value) => value < 70)
}

/** Whether `got` is `want` within what a JPEG changes. */
function near(got: number[], want: readonly number[]): boolean {
  return got.every((value, i) => Math.abs(value - (want[i] ?? 0)) <= 12)
}

describe('drawGrids', () => {
  it('frees the memory each grid is drawn in', async () => {
    const pictures = await Promise.all(Array.from({ length: 20 }, (_, i) => pngOf(400, 500, colourOf(i + 1))))
    // Fifteen grids that each kept their surface grow the memory by about 60 MB; slow machines get the time they need.
    expect(await heapGrowth(() => drawGrids(pictures), 15)).toBeLessThan(16_000_000)
  }, 300_000)

  it('draws 20 numbered pictures a grid, each in its own tile, and the rest on another grid', async () => {
    const pictures = await Promise.all(Array.from({ length: 21 }, (_, i) => pngOf(400, 500, colourOf(i + 1))))
    const grids = await drawGrids(pictures)
    expect(grids).toHaveLength(2)

    const first = await pixelsOf(grids[0] ?? new Uint8Array())
    expect([first.width, first.height]).toEqual([GRID_COLUMNS * TILE_WIDTH, GRID_ROWS * TILE_HEIGHT])
    for (let k = 0; k < GRID_COLUMNS * GRID_ROWS; k++) {
      const x = (k % GRID_COLUMNS) * TILE_WIDTH
      const y = Math.floor(k / GRID_COLUMNS) * TILE_HEIGHT
      // The picture fills its tile less the insets; the number's box is black at the top left.
      expect(near(first.at(x + TILE_WIDTH / 2, y + TILE_HEIGHT / 2), colourOf(k + 1))).toBe(true)
      expect(near(first.at(x + TILE_WIDTH - 10, y + TILE_HEIGHT - 10), colourOf(k + 1))).toBe(true)
      expect(first.darkShare(x + 4, y + 4, x + 40, y + 48)).toBeGreaterThan(0.5)
    }
    // A two-figure number's box is wider than a one-figure number's.
    expect(
      first.darkShare(TILE_WIDTH * 2 + 40, TILE_HEIGHT * 2 + 4, TILE_WIDTH * 2 + 62, TILE_HEIGHT * 2 + 48),
    ).toBeGreaterThan(0.3)
    expect(first.darkShare(40, 4, 62, 48)).toBeLessThan(0.1)

    const second = await pixelsOf(grids[1] ?? new Uint8Array())
    expect(near(second.at(TILE_WIDTH / 2, TILE_HEIGHT / 2), colourOf(21))).toBe(true)
    expect(near(second.at(TILE_WIDTH + TILE_WIDTH / 2, TILE_HEIGHT / 2), [255, 255, 255])).toBe(true)
  })

  it('fits a small picture without enlarging it, and leaves the tile of one that isn’t a picture white', async () => {
    const grids = await drawGrids([await pngOf(100, 100, colourOf(1)), new Uint8Array([1, 2, 3])])
    const grid = await pixelsOf(grids[0] ?? new Uint8Array())
    expect(near(grid.at(90, 90), colourOf(1))).toBe(true)
    expect(near(grid.at(150, 150), [255, 255, 255])).toBe(true)
    expect(near(grid.at(TILE_WIDTH + 150, 150), [255, 255, 255])).toBe(true)
    expect(grid.darkShare(TILE_WIDTH + 4, 4, TILE_WIDTH + 40, 48)).toBeGreaterThan(0.5)
  })
})
