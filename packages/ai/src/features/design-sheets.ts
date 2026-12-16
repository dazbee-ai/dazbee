// A look's design sheet, drawn once when the scan writes the look's card and kept with the kit for the planner, as
// the brand kit lab's planner drew them: a row a layout, headed by the look's and the layout's names, each design a
// tile of its lead's picture fitted into 150 × 150 px, with its label (D1, D2, …) in white on a black box at the tile's
// top-left corner. It is drawn with our CanvasKit build on its CPU surface, from the stored bytes, in the bundled Noto
// Sans, never a system font.
import { loadFontFiles } from '@dazbee/fonts/node'
import { loadCanvasKit } from '@dazbee/renderer/node'

import { drawFitted } from './look-grids.ts'

/** The side of a design's tile, in pixels. */
export const SHEET_TILE = 150

/** The gap around the tiles and rows, in pixels. */
const GAP = 8

/** How tall a row's heading is, above its tiles, and the space below them, in pixels. */
const HEADING = 22
const BELOW = 30

/** The size of the headings and labels, in pixels. */
const TEXT_SIZE = 16

/** The JPEG quality a sheet is stored at. */
const QUALITY = 70

/** The bundled face the headings and labels are drawn in. */
const SHEET_FONT = 'NotoSans-Regular.ttf'

/** One row of a sheet: a layout's name, and its designs, each with its label and its lead's picture. */
export interface SheetRow {
  name: string
  designs: readonly { label: string; picture: Uint8Array }[]
}

/**
 * The label of every design that `looks` place in a layout, by its lead's past ad id: D1, D2, … in the order of the
 * looks, their layouts and each layout's designs; a design placed twice keeps its later label.
 */
export function designLabels(
  looks: readonly { layouts: readonly { pastAds: readonly string[] }[] }[],
): Map<string, string> {
  const order = looks.flatMap((look) => look.layouts.flatMap((layout) => layout.pastAds))
  return new Map(order.map((id, n) => [id, `D${n + 1}`]))
}

/**
 * The design sheet of the look `look` with the layouts `rows`, as a JPEG: a row a layout, as wide as its widest; none
 * for a look with no layouts. A picture that can't be decoded leaves its tile white, with its label.
 */
export async function drawSheet(look: string, rows: readonly SheetRow[]): Promise<Uint8Array | null> {
  if (rows.length === 0) return null
  const ck = await loadCanvasKit()
  const bytes = loadFontFiles().find((face) => face.file === SHEET_FONT)?.bytes
  const typeface = bytes ? ck.Typeface.MakeTypefaceFromData(bytes.slice().buffer) : null
  if (!typeface) throw new Error(`the sheets' font ${SHEET_FONT} could not be read`)
  const font = new ck.Font(typeface, TEXT_SIZE)
  const ascent = -font.getMetrics().ascent
  const white = new ck.Paint()
  white.setColor(ck.WHITE)
  const black = new ck.Paint()
  black.setColor(ck.BLACK)
  const columns = Math.max(1, ...rows.map((row) => row.designs.length))
  const rowHeight = HEADING + SHEET_TILE + BELOW
  const surface = ck.MakeSurface(columns * (SHEET_TILE + GAP) + GAP, rows.length * rowHeight + GAP)
  if (!surface) throw new Error('no surface for a sheet')
  try {
    const canvas = surface.getCanvas()
    canvas.clear(ck.WHITE)
    rows.forEach((row, r) => {
      const y = r * rowHeight + GAP
      canvas.drawText(`${look} / ${row.name}`, GAP, y + ascent, black, font)
      row.designs.forEach((design, c) => {
        const x = GAP + c * (SHEET_TILE + GAP)
        drawFitted(ck, canvas, design.picture, x, y + HEADING, SHEET_TILE, SHEET_TILE)
        canvas.drawRect(ck.LTRBRect(x, y + HEADING, x + 44, y + HEADING + 20), black)
        canvas.drawText(design.label, x + 4, y + HEADING + 1 + ascent, white, font)
      })
    })
    const snapshot = surface.makeImageSnapshot()
    const jpeg = snapshot.encodeToBytes(ck.ImageFormat.JPEG, QUALITY)
    snapshot.delete()
    if (!jpeg) throw new Error('a sheet could not be encoded')
    return jpeg
  } finally {
    surface.dispose()
    white.delete()
    black.delete()
    font.delete()
    typeface.delete()
  }
}
