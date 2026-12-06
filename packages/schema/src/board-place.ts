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
 * Where items of `sizes` go in one row inside section `sectionId`: right of `beside` at its top
 * when given (past every item the section holds, so none is covered), otherwise in a new row below
 * what the section holds, or at its top-left inside its padding when it holds nothing.
 */
export function rowInSection(
  content: Pick<BoardContent, 'pictures' | 'notes'>,
  section: Pick<BoardSection, 'x' | 'y'>,
  sectionId: string,
  sizes: readonly { width: number; height: number }[],
  beside?: Rect,
): Rect[] {
  const held = [...Object.values(content.pictures), ...Object.values(content.notes)].filter(
    (item) => item.sectionId === sectionId,
  )
  const heldBox = boxAround(held)
  let x: number
  let y: number
  if (beside) {
    x = Math.max(beside.x + beside.width, heldBox ? heldBox.x + heldBox.width : -Infinity) + BOARD_ITEM_GAP
    y = beside.y
  } else if (heldBox) {
    x = heldBox.x
    y = heldBox.y + heldBox.height + BOARD_ITEM_GAP
  } else {
    x = section.x + SECTION_PAD.side
    y = section.y + SECTION_PAD.top
  }
  return laidInRow(x, y, sizes)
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

function laidInRow(x: number, y: number, sizes: readonly { width: number; height: number }[]): Rect[] {
  const rects: Rect[] = []
  let cursor = x
  for (const size of sizes) {
    rects.push({ x: cursor, y, width: size.width, height: size.height })
    cursor += size.width + BOARD_ITEM_GAP
  }
  return rects
}
