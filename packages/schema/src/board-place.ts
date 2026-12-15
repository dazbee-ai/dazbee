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
/** Vertical gap below the lowest occupied item for a new root brief tree. */
export const TREE_ROW_GAP = 440
/** Horizontal gap to the right of a parent section for a child branch. */
export const TREE_COL_GAP = 260
/** Generous inner padding for AI tree sections holding full-resolution takes (1080px+). */
export const TREE_SECTION_PAD = { side: 88, top: 88, bottom: 88 } as const
/** Generous horizontal spacing between takes inside an AI tree section. */
export const TREE_ITEM_GAP = 72
/** Minimum clearance around existing items when placing a tree child branch. */
export const TREE_COLLISION_PAD = 80
/** Vertical step when sliding a colliding child branch downward. */
export const TREE_COLLISION_STEP = 24
/** Vertical room reserved above a section box for its title when checking overlaps. */
export const TREE_HEADER_ROOM = 120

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
 * Where a new root tree section holding items of `sizes` in one row goes on page `pageId`
 * (Spec B, #493): stacked downward below the lowest section, picture, or note on the page at
 * `x = 0` (`TREE_ROW_GAP`), or at the origin on an empty page. Never moves existing items.
 */
export function rowInEmptySpace(
  content: Pick<BoardContent, 'pages' | 'pictures' | 'notes' | 'sections'>,
  pageId: BoardPageId,
  sizes: readonly { width: number; height: number }[],
): { section: Rect; items: Rect[] } {
  const occupied = occupiedOnPage(content, pageId)
  const bottom = occupied.length > 0 ? Math.max(...occupied.map((r) => r.y + r.height)) : null
  const left = 0
  const top = bottom !== null ? bottom + TREE_ROW_GAP : 0
  const items = laidInRow(left + TREE_SECTION_PAD.side, top + TREE_SECTION_PAD.top, sizes, TREE_ITEM_GAP)
  const section = treeSectionBoxAround(items) ?? { x: left, y: top, width: 1, height: 1 }
  return { section, items }
}

/**
 * Where a child branch section (`More like this` or `Other sizes`) goes on page `pageId`
 * (Spec B, #493): placed to the right of `parentBox` (`TREE_COL_GAP`), sliding downward in
 * `TREE_COLLISION_STEP` increments until free of any overlap (`TREE_COLLISION_PAD`) with
 * existing sections, pictures, or notes on the page. Never moves existing items.
 */
export function rowAsTreeChild(
  content: Pick<BoardContent, 'pages' | 'pictures' | 'notes' | 'sections'>,
  pageId: BoardPageId,
  parentBox: Rect,
  sizes: readonly { width: number; height: number }[],
): { section: Rect; items: Rect[] } {
  const occupied = occupiedOnPage(content, pageId)
  const left = parentBox.x + parentBox.width + TREE_COL_GAP
  let top = parentBox.y
  let items = laidInRow(left + TREE_SECTION_PAD.side, top + TREE_SECTION_PAD.top, sizes, TREE_ITEM_GAP)
  let section = treeSectionBoxAround(items) ?? { x: left, y: top, width: 1, height: 1 }

  const collides = (candidate: Rect) =>
    occupied.some(
      (other) =>
        candidate.x < other.x + other.width + TREE_COLLISION_PAD &&
        candidate.x + candidate.width + TREE_COLLISION_PAD > other.x &&
        candidate.y - TREE_HEADER_ROOM < other.y + other.height + TREE_COLLISION_PAD &&
        candidate.y + candidate.height + TREE_COLLISION_PAD > other.y - TREE_HEADER_ROOM,
    )

  // Guard against infinite loops on pathological coordinates; 2000 steps covers 48,000 world units.
  for (let steps = 0; steps < 2000 && collides(section); steps += 1) {
    top += TREE_COLLISION_STEP
    items = laidInRow(left + TREE_SECTION_PAD.side, top + TREE_SECTION_PAD.top, sizes, TREE_ITEM_GAP)
    section = treeSectionBoxAround(items) ?? { x: left, y: top, width: 1, height: 1 }
  }
  return { section, items }
}

function treeSectionBoxAround(rects: readonly Rect[]): Rect | null {
  const box = boxAround(rects)
  if (!box) return null
  return {
    x: box.x - TREE_SECTION_PAD.side,
    y: box.y - TREE_SECTION_PAD.top,
    width: box.width + TREE_SECTION_PAD.side * 2,
    height: box.height + TREE_SECTION_PAD.top + TREE_SECTION_PAD.bottom,
  }
}

function occupiedOnPage(
  content: Pick<BoardContent, 'pages' | 'pictures' | 'notes' | 'sections'>,
  pageId: BoardPageId,
): Rect[] {
  const fallback = defaultBoardPageId(content)
  const onPage = (item: { pageId?: BoardPageId | undefined }) => (item.pageId ?? fallback) === pageId
  return [
    ...Object.values(content.sections),
    ...Object.values(content.pictures),
    ...Object.values(content.notes),
  ].filter(onPage)
}

/** A box with its place and size rounded to whole board units, as a section stores them. */
export function wholeBox(box: Rect): Rect {
  return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) }
}

/** Whether two boxes share any area. */
function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

function laidInRow(
  x: number,
  y: number,
  sizes: readonly { width: number; height: number }[],
  gap = BOARD_ITEM_GAP,
): Rect[] {
  const rects: Rect[] = []
  const maxHeight = sizes.reduce((best, s) => Math.max(best, s.height), 0)
  let cursor = x
  for (const size of sizes) {
    // Bottom-align mixed aspect ratios (e.g. Other sizes) onto one clean baseline inside the row.
    rects.push({ x: cursor, y: y + (maxHeight - size.height), width: size.width, height: size.height })
    cursor += size.width + gap
  }
  return rects
}
