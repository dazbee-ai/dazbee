// Tidy up and Resize to fit: picked Board items, or a section's items, put in a grid in reading
// order with even gaps, and a section's box fitted round what it holds.
import { type BoardChange, type BoardContent, type Point, type Rect, sectionBoxAround } from '@dazbee/schema'

import { movedInTurn } from './board-arrange.ts'
import { buildResizeChanges } from './board-moves.ts'

/** A box Tidy up places, by its id. */
export interface TidyBox extends Rect {
  id: string
}

/** The gap Tidy up leaves between items, in board pixels. */
export const TIDY_GAP = 24

/**
 * Where Tidy up puts each box: in a grid as many columns wide as the ceiling of the square root of
 * their count, in reading order (rows from the top, each row from the left), each column as wide as
 * its widest box and each row as tall as its tallest, with `TIDY_GAP` between them and the grid's
 * top-left at the top-left of the box around them. Sizes are kept.
 */
export function tidyGrid(boxes: readonly TidyBox[]): Map<string, Point> {
  const placed = new Map<string, Point>()
  if (boxes.length === 0) return placed
  const columns = Math.ceil(Math.sqrt(boxes.length))
  const byTop = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)
  const rows: TidyBox[][] = []
  for (let at = 0; at < byTop.length; at += columns)
    rows.push(byTop.slice(at, at + columns).sort((a, b) => a.x - b.x || a.y - b.y))
  const widths = Array.from({ length: columns }, (_, c) => Math.max(0, ...rows.map((row) => row[c]?.width ?? 0)))
  const left = Math.min(...boxes.map((box) => box.x))
  let top = Math.min(...boxes.map((box) => box.y))
  for (const row of rows) {
    let x = left
    row.forEach((box, c) => {
      placed.set(box.id, { x: Math.round(x), y: Math.round(top) })
      x += (widths[c] ?? 0) + TIDY_GAP
    })
    top += Math.max(...row.map((box) => box.height)) + TIDY_GAP
  }
  return placed
}

/**
 * Builds the changes tidying up: a section picked alone has the pictures and notes it holds put in
 * a grid, unless it is locked; otherwise the picked pictures, notes and sections are, each section carrying what it holds
 * and an item inside a picked section moving with it. A locked item stays put and out of the grid;
 * two or more items are needed. One change set, so one undo step.
 */
export function buildTidyChanges(content: BoardContent, selectedIds: readonly string[]): BoardChange[] {
  const boxes = tidied(content, selectedIds)
  if (boxes.length < 2) return []
  const placed = tidyGrid(boxes)
  const moves = boxes.flatMap(({ id, x, y }) => {
    const to = placed.get(id)
    return to && (to.x !== x || to.y !== y) ? [{ id, dx: to.x - x, dy: to.y - y }] : []
  })
  return movedInTurn(content, moves)
}

/**
 * Builds the changes fitting section `sectionId`'s box round the pictures and notes it holds, with a
 * section's padding; none when it holds nothing or is locked.
 */
export function buildFitSectionChanges(content: BoardContent, sectionId: string): BoardChange[] {
  const section = content.sections[sectionId]
  if (!section || section.locked) return []
  const box = sectionBoxAround(heldBy(content, sectionId))
  if (!box) return []
  const fitted = {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.width),
    height: Math.round(box.height),
  }
  if (
    fitted.x === section.x &&
    fitted.y === section.y &&
    fitted.width === section.width &&
    fitted.height === section.height
  )
    return []
  return buildResizeChanges(content, 'section', sectionId, fitted)
}

/** The unlocked boxes Tidy up places for `selectedIds`. */
function tidied(content: BoardContent, selectedIds: readonly string[]): TidyBox[] {
  const only = selectedIds.length === 1 ? selectedIds[0] : undefined
  const section = only === undefined ? undefined : content.sections[only]
  if (only !== undefined && section) return section.locked ? [] : heldBy(content, only).filter((box) => !box.locked)
  const picked = new Set(selectedIds)
  return selectedIds.flatMap((id): TidyBox[] => {
    const section = content.sections[id]
    if (section) return section.locked ? [] : [boxOf(id, section)]
    const item = content.pictures[id] ?? content.notes[id]
    if (!item || item.locked || (item.sectionId !== undefined && picked.has(item.sectionId))) return []
    return [boxOf(id, item)]
  })
}

/** The pictures and notes section `sectionId` holds, with whether each is locked. */
function heldBy(content: BoardContent, sectionId: string): (TidyBox & { locked: boolean })[] {
  return [...Object.entries(content.pictures), ...Object.entries(content.notes)].flatMap(([id, item]) =>
    item.sectionId === sectionId ? [{ ...boxOf(id, item), locked: item.locked === true }] : [],
  )
}

/** An item's box with its id. */
function boxOf(id: string, rect: Rect): TidyBox {
  return { id, x: rect.x, y: rect.y, width: rect.width, height: rect.height }
}
