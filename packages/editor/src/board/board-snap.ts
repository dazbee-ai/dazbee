// Snapping on the Board canvas (ADR-0026): while items move or resize, their edges and centres
// snap to the edges and centres of the other items in view, with the snap lines that show why. It
// uses the design editor's snapping rule, with no equal gaps, and the corner handles items resize by.
import { intersects } from '@dazbee/doc'
import type { Point, Rect } from '@dazbee/schema'

import { type Camera, toScreen } from '../canvas/camera.ts'
import { SNAP_DISTANCE, type SnapLine, snapMove, snapResize, snapTargets, type Targets } from '../layers/snap.ts'
import { CORNERS, type Handle, resize } from '../layers/transform.ts'
import type { BoardSectionBox, PageItems } from './board-layout.ts'

export type { SnapLine } from '../layers/snap.ts'

/** How far from a corner handle's centre a press still takes it, in screen pixels. */
export const HANDLE_REACH = 8
/** The smallest side an item is resized to, in world units. */
export const MIN_SIDE = 24

/** How close a line has to come to snap, in world units at `zoom`. */
const reachAt = (zoom: number) => SNAP_DISTANCE / Math.max(zoom, 0.01)

/**
 * What items moving or resizing on a page snap to: the pictures, notes and sections in `view` that
 * aren't in `skip` (those moving with them).
 */
export function boardSnapTargets(
  page: PageItems,
  sections: readonly BoardSectionBox[],
  skip: ReadonlySet<string>,
  view: Rect,
): Targets {
  const boxes: Rect[] = []
  const add = (id: string, rect: Rect) => {
    if (!skip.has(id) && intersects(rect, view)) boxes.push(rect)
  }
  for (const sec of sections) add(sec.id, sec.rect)
  for (const [id, picture] of page.pictures) add(id, picture)
  for (const [id, note] of page.notes) add(id, note)
  return snapTargets([], boxes, 'board')
}

/**
 * Snaps items moving as one box: the move `(dx, dy)` from where `moving` started, snapped on each
 * axis that moves, and the snap lines. With `straight`, the move keeps to the axis it went furthest
 * along.
 */
export function snapBoardMove(
  moving: Rect,
  dx: number,
  dy: number,
  targets: Targets,
  zoom: number,
  straight: boolean,
): { dx: number; dy: number; snapLines: SnapLine[] } {
  const still = straight ? (Math.abs(dx) >= Math.abs(dy) ? { y: true } : { x: true }) : {}
  const mx = still.x ? 0 : dx
  const my = still.y ? 0 : dy
  const snapped = snapMove({ ...moving, x: moving.x + mx, y: moving.y + my }, targets, reachAt(zoom), still)
  return { dx: mx + snapped.dx, dy: my + snapped.dy, snapLines: snapped.snapLines }
}

/**
 * The box an item resizes to as its corner `handle` is dragged to `to`: the opposite corner stays,
 * a picture (`keepRatio`) keeps its shape, no side goes under `MIN_SIDE`, and the dragged edges
 * snap; with the snap lines.
 */
export function resizeBoardBox(
  start: Rect,
  handle: Handle,
  to: Point,
  keepRatio: boolean,
  targets: Targets,
  zoom: number,
): { rect: Rect; snapLines: SnapLine[] } {
  const sized = (at: Point) =>
    atLeast(resize({ ...start, rotation: 0 }, handle, at, { keepRatio }), start, handle, keepRatio)
  const first = sized(to)
  const snapped = snapResize(first, handle, targets, reachAt(zoom), keepRatio)
  if (snapped.dx === 0 && snapped.dy === 0) return { rect: first, snapLines: [] }
  return { rect: sized({ x: to.x + snapped.dx, y: to.y + snapped.dy }), snapLines: snapped.snapLines }
}

/** The corner handle of `rect` (in world units) under a point on screen; null when none. */
export function cornerAt(rect: Rect, camera: Camera, screen: Point): Handle | null {
  for (const handle of CORNERS) {
    const corner = toScreen(camera, {
      x: rect.x + (handle.includes('e') ? rect.width : 0),
      y: rect.y + (handle.includes('s') ? rect.height : 0),
    })
    if (Math.abs(screen.x - corner.x) <= HANDLE_REACH && Math.abs(screen.y - corner.y) <= HANDLE_REACH) return handle
  }
  return null
}

/** `box` grown to `MIN_SIDE` on each side, by the shape it keeps, from the corner opposite `handle`. */
function atLeast(box: Rect, start: Rect, handle: Handle, keepRatio: boolean): Rect {
  if (box.width >= MIN_SIDE && box.height >= MIN_SIDE)
    return { x: box.x, y: box.y, width: box.width, height: box.height }
  const scale = Math.max(box.width / start.width, MIN_SIDE / Math.min(start.width, start.height))
  const width = keepRatio ? start.width * scale : Math.max(MIN_SIDE, box.width)
  const height = keepRatio ? start.height * scale : Math.max(MIN_SIDE, box.height)
  const right = start.x + start.width
  const bottom = start.y + start.height
  return {
    x: handle.includes('w') ? right - width : start.x,
    y: handle.includes('n') ? bottom - height : start.y,
    width,
    height,
  }
}
