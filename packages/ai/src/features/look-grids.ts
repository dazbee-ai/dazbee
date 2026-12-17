// The numbered grids a brand scan's families call looks at, as the brand kit lab drew them: 4 × 5 tiles of 300 ×
// 375 px a sheet, each creative's picture fitted into its tile at the top left, with its number in white on a black
// box over the tile's top-left corner. They are drawn with our CanvasKit build on its CPU surface, from the stored
// bytes, and the numbers in the bundled Noto Sans Bold, never a system font.
import { loadFontFiles } from '@dazbee/fonts/node'
import { loadCanvasKit } from '@dazbee/renderer/node'

/** Our CanvasKit build, and the canvas of one of its surfaces. */
export type CanvasKit = Awaited<ReturnType<typeof loadCanvasKit>>
export type Canvas = ReturnType<NonNullable<ReturnType<CanvasKit['MakeSurface']>>['getCanvas']>

/** How many tiles a grid has across and down. */
export const GRID_COLUMNS = 4
export const GRID_ROWS = 5

/** The size of one tile, in pixels. */
export const TILE_WIDTH = 300
export const TILE_HEIGHT = 375

/** How far a picture and its number's box sit in from the tile's edges. */
const INSET = 4

/** The size of the numbers, in pixels. */
const NUMBER_SIZE = 34

/** The JPEG quality a grid is stored at. */
const QUALITY = 90

/** The bundled face the numbers are drawn in. */
const NUMBER_FONT = 'NotoSans-Bold.ttf'

/**
 * Grids of `pictures`, each a picture's encoded bytes, numbered from 1 in their order, `GRID_COLUMNS` ×
 * `GRID_ROWS` a grid, as JPEGs; a picture that can't be decoded leaves its tile white, with its number.
 */
export async function drawGrids(pictures: readonly Uint8Array[]): Promise<Uint8Array[]> {
  const ck = await loadCanvasKit()
  const bytes = loadFontFiles().find((face) => face.file === NUMBER_FONT)?.bytes
  const typeface = bytes ? ck.Typeface.MakeTypefaceFromData(bytes.slice().buffer) : null
  if (!typeface) throw new Error(`the grids' font ${NUMBER_FONT} could not be read`)
  const font = new ck.Font(typeface, NUMBER_SIZE)
  const ascent = -font.getMetrics().ascent
  const white = new ck.Paint()
  white.setColor(ck.WHITE)
  const black = new ck.Paint()
  black.setColor(ck.BLACK)
  const perGrid = GRID_COLUMNS * GRID_ROWS
  const grids: Uint8Array[] = []
  try {
    for (let first = 0; first < pictures.length; first += perGrid) {
      const surface = ck.MakeSurface(GRID_COLUMNS * TILE_WIDTH, GRID_ROWS * TILE_HEIGHT)
      if (!surface) throw new Error('no surface for a grid')
      try {
        const canvas = surface.getCanvas()
        canvas.clear(ck.WHITE)
        pictures.slice(first, first + perGrid).forEach((picture, k) => {
          const x = (k % GRID_COLUMNS) * TILE_WIDTH
          const y = Math.floor(k / GRID_COLUMNS) * TILE_HEIGHT
          drawFitted(ck, canvas, picture, x + INSET, y + INSET, TILE_WIDTH - 2 * INSET, TILE_HEIGHT - 2 * INSET)
          const number = String(first + k + 1)
          canvas.drawRect(ck.LTRBRect(x + 4, y + 4, x + 18 + 22 * number.length, y + 48), black)
          canvas.drawText(number, x + 10, y + 7 + ascent, white, font)
        })
        const snapshot = surface.makeImageSnapshot()
        const jpeg = snapshot.encodeToBytes(ck.ImageFormat.JPEG, QUALITY)
        snapshot.delete()
        if (!jpeg) throw new Error('a grid could not be encoded')
        grids.push(jpeg)
      } finally {
        surface.dispose()
      }
    }
  } finally {
    white.delete()
    black.delete()
    font.delete()
    typeface.delete()
  }
  return grids
}

/**
 * Draws `picture` on `canvas` with its top-left corner at `x`, `y`, scaled down to fit inside `width` × `height` and
 * never up; nothing for bytes that aren't a picture.
 */
export function drawFitted(
  ck: CanvasKit,
  canvas: Canvas,
  picture: Uint8Array,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const decoded = ck.MakeImageFromEncoded(picture)
  if (!decoded) return
  // Mipmaps, so a picture drawn at a fraction of its size is averaged, not sampled.
  const image = decoded.makeCopyWithDefaultMipmaps()
  try {
    const scale = Math.min(1, width / image.width(), height / image.height())
    canvas.drawImageRectOptions(
      image,
      ck.XYWHRect(0, 0, image.width(), image.height()),
      ck.XYWHRect(x, y, Math.round(image.width() * scale), Math.round(image.height() * scale)),
      ck.FilterMode.Linear,
      ck.MipmapMode.Linear,
    )
  } finally {
    image.delete()
    decoded.delete()
  }
}
