// Where things land on a Board page (ADR-0026): a section's box padded round the items it holds,
// grown to fit new ones, the row new pictures are laid in inside a section, and a spot in empty
// space right of everything on the page, so a new section never covers other items.
import { type BoardContent, type BoardPageId, type BoardSection, defaultBoardPageId } from './board.ts'
import type { Rect } from './primitives.ts'

/** The room a section's box keeps round what it holds, in world units: its name sits above the box. */
export const SECTION_PAD = { side: 32, top: 64, bottom: 56 } as const
/** The room between pictures laid in a row inside a section, in world units. */
export const BOARD_ITEM_GAP = 48
/** The room between a new section and the items left of it, in world units. */
export const BOARD_SECTION_GAP = 160

/** The smallest box holding every rect; null for none. */
export function boxAround(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const r of rects) {
    minX = Math.min(minX, r.x)
    minY = Math.min(minY, r.y)
    maxX = Math.max(maxX, r.x + r.width)
    maxY = Math.max(maxY, r.y + r.height)
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/** A section's box padded round `rects`; null for none. */
export function sectionBoxAround(rects: readonly Rect[]): Rect | null {
  const box = boxAround(rects)
  if (!box) return null
  return {
    x: box.x - SECTION_PAD.side,
    y: box.y - SECTION_PAD.top,
    width: box.width + SECTION_PAD.side * 2,
    height: box.height + SECTION_PAD.top + SECTION_PAD.bottom,
  }
}

/** `box` grown, never shrunk, so it holds `rects` with a section's padding round them. */
export function grownToFit(box: Rect, rects: readonly Rect[]): Rect {
  const around = sectionBoxAround(rects)
  return around ? (boxAround([box, around]) ?? box) : box
}

/**
 * Where items of `sizes` go in one row inside section `sectionId`, so that the section, grown to fit
 * them, covers no item outside it on its page: right of `beside` at its top when given (past every
 * item the section holds, so none is covered); otherwise in a new row below what the section holds,
 * or at its top-left inside its padding when it holds nothing. When growing that way would cover
 * an outside item, the row goes right of, left of or above what the section holds instead, the
 * first that covers none; when every way would, the first.
 */
export function rowInSection(
  content: Pick<BoardContent, 'pages' | 'sections' | 'pictures' | 'notes'>,
  section: Pick<BoardSection, 'x' | 'y' | 'width' | 'height' | 'pageId'>,
  sectionId: string,
  sizes: readonly { width: number; height: number }[],
  beside?: Rect,
): Rect[] {
  const held = [...Object.values(content.pictures), ...Object.values(content.notes)].filter(
    (item) => item.sectionId === sectionId,
  )
  const heldBox = boxAround(held)
  const rowWidth = sizes.reduce((sum, size) => sum + size.width, 0) + BOARD_ITEM_GAP * Math.max(0, sizes.length - 1)
  const rowHeight = Math.max(0, ...sizes.map((size) => size.height))
  const rows: Rect[][] = []
  if (beside) {
    const x = Math.max(beside.x + beside.width, heldBox ? heldBox.x + heldBox.width : -Infinity) + BOARD_ITEM_GAP
    rows.push(laidInRow(x, beside.y, sizes))
  }
  if (heldBox) {
    rows.push(
      laidInRow(heldBox.x, heldBox.y + heldBox.height + BOARD_ITEM_GAP, sizes),
      laidInRow(heldBox.x + heldBox.width + BOARD_ITEM_GAP, heldBox.y, sizes),
      laidInRow(heldBox.x - BOARD_ITEM_GAP - rowWidth, heldBox.y, sizes),
      laidInRow(heldBox.x, heldBox.y - BOARD_ITEM_GAP - rowHeight, sizes),
    )
  } else {
    rows.push(laidInRow(section.x + SECTION_PAD.side, section.y + SECTION_PAD.top, sizes))
  }
  const box: Rect = { x: section.x, y: section.y, width: section.width, height: section.height }
  const fallback = defaultBoardPageId(content)
  const onPage = (item: { pageId?: BoardPageId | undefined }) =>
    (item.pageId ?? fallback) === (section.pageId ?? fallback)
  const outside: Rect[] = [
    ...Object.entries(content.sections)
      .filter(([id, other]) => id !== sectionId && onPage(other))
      .map(([, other]) => other),
    ...[...Object.values(content.pictures), ...Object.values(content.notes)].filter(
      (item) => item.sectionId !== sectionId && onPage(item),
    ),
  ].filter((item) => !overlaps(item, box))
  const free = rows.find((row) => {
    const grown = grownToFit(box, row)
    return !outside.some((item) => overlaps(item, grown))
  })
  return free ?? rows[0] ?? []
}

/**
 * Where a new section holding items of `sizes` in one row goes on page `pageId`: right of every
 * section, picture and note on the page, level with the topmost of them, so it covers none; at the
 * origin on an empty page. Gives the section's box and each item's rect.
 */
export function rowInEmptySpace(
  content: Pick<BoardContent, 'pages' | 'pictures' | 'notes' | 'sections'>,
  pageId: BoardPageId,
  sizes: readonly { width: number; height: number }[],
): { section: Rect; items: Rect[] } {
  const fallback = defaultBoardPageId(content)
  const onPage = (item: { pageId?: BoardPageId | undefined }) => (item.pageId ?? fallback) === pageId
  const occupied = boxAround(
    [...Object.values(content.sections), ...Object.values(content.pictures), ...Object.values(content.notes)].filter(
      onPage,
    ),
  )
  const left = occupied ? occupied.x + occupied.width + BOARD_SECTION_GAP : 0
  const top = occupied ? occupied.y : 0
  const items = laidInRow(left + SECTION_PAD.side, top + SECTION_PAD.top, sizes)
  const section = sectionBoxAround(items) ?? { x: left, y: top, width: 1, height: 1 }
  return { section, items }
}

/** A box with its place and size rounded to whole board units, as a section stores them. */
export function wholeBox(box: Rect): Rect {
  return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) }
}

/** Whether two boxes share any area. */
function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

function laidInRow(x: number, y: number, sizes: readonly { width: number; height: number }[]): Rect[] {
  const rects: Rect[] = []
  let cursor = x
  for (const size of sizes) {
    rects.push({ x: cursor, y, width: size.width, height: size.height })
    cursor += size.width + BOARD_ITEM_GAP
  }
  return rects
}
