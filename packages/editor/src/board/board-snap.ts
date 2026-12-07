// Snapping, resize handles, and rotate hit zones on the Board canvas (ADR-0026): reuses the design
// editor's `zoneAt` hit zones and `resize` math so board items support corner scaling, side width
// resizing, outside-corner rotation, and snapping to edges and centres of nearby items.
import { intersects } from '@dazbee/doc'
import type { BoardNote, Point, Rect } from '@dazbee/schema'

import type { Camera } from '../canvas/camera.ts'
import { type Grab, screenCorners, zoneAt } from '../gestures/hit-zones.ts'
import { SNAP_DISTANCE, type SnapLine, snapMove, snapResize, snapTargets, type Targets } from '../layers/snap.ts'
import { type Box, centreOf, CORNERS, type Handle, HANDLES, resize, turn } from '../layers/transform.ts'
import { boardItemBounds, type BoardSectionBox, type PageItems } from './board-layout.ts'

export type { SnapLine } from '../layers/snap.ts'

/** The smallest side an item is resized to, in world units. */
export const MIN_SIDE = 24
/** Handles for text boxes, sticky notes, and link cards: four corners plus east/west width edges. */
export const WIDTH_HANDLES: readonly Handle[] = [...CORNERS, 'e', 'w']

/** How close a line has to come to snap, in world units at `zoom`. */
const reachAt = (zoom: number) => SNAP_DISTANCE / Math.max(zoom, 0.01)

/** Which handles and whether outside-corner rotation apply to a picked board item. */
export function handlesForBoardItem(
  part: 'picture' | 'note' | 'section',
  noteKind?: BoardNote['kind'],
): { handles: readonly Handle[]; rotate: boolean } {
  if (part === 'section') return { handles: HANDLES, rotate: false }
  if (part === 'picture' || noteKind === 'swatch') return { handles: CORNERS, rotate: true }
  return { handles: WIDTH_HANDLES, rotate: true }
}

/** What a press or hover at `screen` grabs on a picked item's `box` (corner, edge, or rotate ring); null when none. */
export function boardGrabAt(
  box: Box,
  handles: readonly Handle[],
  rotate: boolean,
  camera: Camera,
  screen: Point,
): Grab | null {
  const corners = screenCorners(box, { x: 0, y: 0 }, camera)
  return zoneAt(corners, screen, { handles, rotate, zoom: camera.zoom })
}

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
  for (const [id, picture] of page.pictures) add(id, boardItemBounds(picture))
  for (const [id, note] of page.notes) add(id, boardItemBounds(note))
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
 * The box an item resizes to as its `handle` is dragged to `to`: the opposite corner or edge stays,
 * `keepRatio` preserves proportions, no resized side goes under `MIN_SIDE`, and upright boxes snap
 * their dragged edges to nearby targets.
 */
export function resizeBoardBox(
  start: Box,
  handle: Handle,
  to: Point,
  keepRatio: boolean,
  targets: Targets,
  zoom: number,
): { rect: Rect; snapLines: SnapLine[] } {
  const sized = (at: Point) => atLeast(resize(start, handle, at, { keepRatio }), start, handle, keepRatio)
  const first = sized(to)
  if (start.rotation !== 0) return { rect: first, snapLines: [] }
  const snapped = snapResize(first, handle, targets, reachAt(zoom), keepRatio)
  if (snapped.dx === 0 && snapped.dy === 0) return { rect: first, snapLines: [] }
  return { rect: sized({ x: to.x + snapped.dx, y: to.y + snapped.dy }), snapLines: snapped.snapLines }
}

/** `box` grown to at least `MIN_SIDE` along dragged axes while keeping the opposite side/corner anchored. */
function atLeast(box: Box, start: Box, handle: Handle, keepRatio: boolean): Rect {
  const minW = handle.includes('e') || handle.includes('w') ? MIN_SIDE : start.width
  const minH = handle.includes('n') || handle.includes('s') ? MIN_SIDE : start.height
  if (box.width >= minW && box.height >= minH) {
    return { x: box.x, y: box.y, width: box.width, height: box.height }
  }
  const scale = Math.max(
    box.width / Math.max(1, start.width),
    MIN_SIDE / Math.max(1, Math.min(start.width, start.height)),
  )
  const width = keepRatio ? start.width * scale : Math.max(minW, box.width)
  const height = keepRatio ? start.height * scale : Math.max(minH, box.height)
  const sideX = handle.includes('w') ? -1 : handle.includes('e') ? 1 : 0
  const sideY = handle.includes('n') ? -1 : handle.includes('s') ? 1 : 0
  const c = centreOf(start)
  const dx = sideX === 0 ? 0 : sideX * ((width - start.width) / 2)
  const dy = sideY === 0 ? 0 : sideY * ((height - start.height) / 2)
  const nextCentre = turn({ x: c.x + dx, y: c.y + dy }, c, start.rotation)
  return { x: nextCentre.x - width / 2, y: nextCentre.y - height / 2, width, height }
}
