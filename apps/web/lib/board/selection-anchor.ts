// Where the Board's take action bar and selection bar sit: under what is picked, from its start edge,
// as the mocks draw them, kept inside the canvas so a selection near an edge still shows its bar.
import type { Rect } from '@dazbee/schema'

/** How far a bar keeps from the canvas's edges, and from its top bar, in screen pixels. */
const EDGE = 16
const TOP_ROOM = 72
/** Room kept under a bar for its own height. */
const BAR_ROOM = 56
/** About how wide a bar is drawn; past this from the end edge it is lined up with the selection's end. */
const BAR_WIDTH_GUESS = 600

export interface BarPlace {
  top: number
  /** From the canvas's left edge; null when the bar is lined up from the right instead. */
  left: number | null
  /** From the canvas's right edge; null when the bar is lined up from the left. */
  right: number | null
}

/** The union of world rects, or null for none. */
export function unionRect(rects: readonly Rect[]): Rect | null {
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

/**
 * Where a bar goes for a selection drawn at `box` (screen pixels) in a canvas of `viewport`: `below`
 * pixels under it, from its start, held inside the canvas; lined up with its end when starting at
 * its start would run the bar off the canvas.
 */
export function barPlace(box: Rect, viewport: { width: number; height: number }, below: number): BarPlace {
  const top = Math.round(
    Math.min(Math.max(box.y + box.height + below, TOP_ROOM), Math.max(TOP_ROOM, viewport.height - BAR_ROOM)),
  )
  if (box.x + BAR_WIDTH_GUESS > viewport.width - EDGE) {
    return { top, left: null, right: Math.round(Math.max(EDGE, viewport.width - (box.x + box.width))) }
  }
  return { top, left: Math.round(Math.max(EDGE, box.x)), right: null }
}
