// Pure core layout, bounding boxes, connector routing, comment pins and hit-testing for the Board
// canvas (ADR-0026). Zero browser/DOM globals so it compiles under `tsconfig.core.json`.
import { intersects } from '@dazbee/doc'
import {
  type BoardComment,
  type BoardConnector,
  type BoardContent,
  type BoardNote,
  type BoardPageId,
  type BoardPicture,
  type BoardSection,
  byCodeUnits,
  defaultBoardPageId,
  type Point,
  type Rect,
} from '@dazbee/schema'

import { type Camera, toScreen, toWorld } from '../canvas/camera.ts'
import { connectorAt, type ConnectorCurve, connectorCurve, type ShownConnector } from '../canvas/connectors.ts'
import { boundsOf, type Box, holdsPoint } from '../layers/transform.ts'

/** What the Sticky note, Text and Colour swatch tools make: a note record of that kind. */
export type NoteKind = 'note' | 'text' | 'swatch'

export type BoardTool = 'select' | 'hand' | 'note' | 'text' | 'swatch' | 'section' | 'connector' | 'picture' | 'comment'
export type BoardItemKind = 'picture' | 'note' | 'section' | 'comment' | 'connector'

export interface BoardHit {
  kind: BoardItemKind
  id: string
}

export interface BoardSectionBox {
  id: string
  section: BoardSection
  rect: Rect
  childIds: string[]
}

/** A name's size: its size in world units, and the smallest and largest it is drawn on screen, in pixels. */
export interface NameSize {
  world: number
  min: number
  max: number
}

export interface PageItems {
  pageId: BoardPageId
  sections: [string, BoardSection][]
  pictures: [string, BoardPicture][]
  notes: [string, BoardNote][]
  connectors: [string, BoardConnector][]
  comments: [string, BoardComment][]
}

export const DEFAULT_NOTE_SIZE = { width: 220, height: 124 }
/** A new empty section's size on screen at the zoom it is made at, in pixels. */
export const DEFAULT_SECTION_SIZE = { width: 640, height: 440 }
/** A new text item's size on screen: compact starting width, one line of body text. */
export const TEXT_ITEM_SIZE = { width: 180, height: 22 }
/** A new colour swatch's side on screen, and the room between swatches in a row. */
export const SWATCH_SIDE = 72
export const SWATCH_GAP = 10
/** A section's name, above it. */
export const SECTION_NAME_SIZE: NameSize = { world: 16, min: 11, max: 20 }
/** The picked item's name, above it in the accent colour. */
export const PICKED_NAME_SIZE: NameSize = { world: 12, min: 10, max: 16 }
/** The room between a name and the top of its item, in screen pixels. */
export const NAME_GAP = 6
const COMMENT_PIN_RADIUS = 16
/** A name's line height, in multiples of its size. */
const NAME_LINE = 1.3
/** The largest a note may be stored, in world units (the schema's limit). */
export const MAX_NOTE_SIDE = 2048
/** The dot grid's spacing in world units, and the closest its dots are drawn on screen, in pixels. */
const GRID_STEP = 28
const GRID_CLOSEST = 10

/**
 * A new note's size in world units: it shows at `DEFAULT_NOTE_SIZE` on screen at the zoom it is made at,
 * so a note made beside full-size takes is as readable as they are, and from then on it scales with the
 * board like everything else.
 */
export function noteSizeAt(zoom: number): { width: number; height: number } {
  const scale = 1 / Math.max(zoom, DEFAULT_NOTE_SIZE.width / MAX_NOTE_SIDE)
  return {
    width: Math.round(DEFAULT_NOTE_SIZE.width * scale),
    height: Math.round(DEFAULT_NOTE_SIZE.height * scale),
  }
}

/** A new text item's size in world units: one body line `TEXT_ITEM_SIZE` wide on screen at the zoom it is made at. */
export function textSizeAt(zoom: number): { width: number; height: number } {
  const scale = 1 / Math.max(zoom, TEXT_ITEM_SIZE.width / MAX_NOTE_SIDE)
  return {
    width: Math.round(TEXT_ITEM_SIZE.width * scale),
    height: Math.round(TEXT_ITEM_SIZE.height * scale),
  }
}

/** A new colour swatch's size in world units: `SWATCH_SIDE` square on screen at the zoom it is made at. */
export function swatchSizeAt(zoom: number): { width: number; height: number } {
  const side = Math.round(SWATCH_SIDE / Math.max(zoom, SWATCH_SIDE / MAX_NOTE_SIDE))
  return { width: side, height: side }
}

/** A new empty section's size in world units: it shows at `DEFAULT_SECTION_SIZE` on screen at the zoom it is made at. */
export function sectionSizeAt(zoom: number): { width: number; height: number } {
  const scale = 1 / Math.max(zoom, 0.01)
  return {
    width: Math.round(DEFAULT_SECTION_SIZE.width * scale),
    height: Math.round(DEFAULT_SECTION_SIZE.height * scale),
  }
}

/**
 * The dot grid on screen: a dot every `GRID_STEP` world units, `step` pixels apart, the first at
 * `x`, `y`; null when the dots would sit closer than `GRID_CLOSEST` pixels.
 */
export function dotGrid(camera: Camera): { step: number; x: number; y: number } | null {
  const step = GRID_STEP * camera.zoom
  if (step < GRID_CLOSEST) return null
  return { step, x: ((camera.x % step) + step) % step, y: ((camera.y % step) + step) % step }
}

/** A name's size on screen at `zoom`: its world size times the zoom, kept between its smallest and largest, so it never hides. */
export function nameScreenSize(size: NameSize, zoom: number): number {
  return Math.min(size.max, Math.max(size.min, size.world * zoom))
}

/** Where a section's name sits on screen: one line at its screen size above the section, as wide as the section. */
export function sectionNameBox(rect: Rect, camera: Camera): Rect {
  const height = nameScreenSize(SECTION_NAME_SIZE, camera.zoom) * NAME_LINE
  const tl = toScreen(camera, { x: rect.x, y: rect.y })
  return { x: tl.x, y: tl.y - NAME_GAP - height, width: rect.width * camera.zoom, height }
}

/** The section whose name is under a point on screen, the topmost first; null when none. */
export function sectionNameAt(sections: readonly BoardSectionBox[], camera: Camera, screen: Point): string | null {
  for (let i = sections.length - 1; i >= 0; i -= 1) {
    const sec = sections[i]
    if (!sec) continue
    const box = sectionNameBox(sec.rect, camera)
    if (screen.x >= box.x && screen.x <= box.x + box.width && screen.y >= box.y && screen.y <= box.y + box.height)
      return sec.id
  }
  return null
}

/** The ids among `ids` of items still on the board: a picked item undone or deleted elsewhere drops out. */
export function idsOnBoard(content: BoardContent, ids: readonly string[]): string[] {
  return ids.filter(
    (id) =>
      id in content.pictures ||
      id in content.notes ||
      id in content.sections ||
      id in content.connectors ||
      id in content.comments,
  )
}

/** Resolves an item's effective page id, falling back to the Board's first page for legacy records. */
export function pageOfItem(itemPageId: BoardPageId | undefined, fallbackPageId: BoardPageId): BoardPageId {
  return itemPageId ?? fallbackPageId
}

/** Filters all records of `content` belonging to `pageId` in stable fractional-index order. */
export function itemsOnPage(content: BoardContent, pageId: BoardPageId): PageItems {
  const fallback = defaultBoardPageId(content)
  const onPage = (item: { pageId?: BoardPageId | undefined }) => pageOfItem(item.pageId, fallback) === pageId

  const byOrder = <T extends { order: string }>(entries: [string, T][]) =>
    entries.sort(([idA, a], [idB, b]) => byCodeUnits(a.order, b.order) || byCodeUnits(idA, idB))

  const sections = byOrder(Object.entries(content.sections).filter(([, s]) => onPage(s)))
  const pictures = byOrder(Object.entries(content.pictures).filter(([, p]) => onPage(p)))
  const notes = byOrder(Object.entries(content.notes).filter(([, n]) => onPage(n)))
  const connectors = byOrder(Object.entries(content.connectors).filter(([, c]) => onPage(c)))
  const comments = Object.entries(content.comments)
    .filter(([, c]) => onPage(c))
    .sort(([idA, a], [idB, b]) => byCodeUnits(a.createdAt, b.createdAt) || byCodeUnits(idA, idB))

  return { pageId, sections, pictures, notes, connectors, comments }
}

/** One picture or note of a page, with its kind. */
export type StackedItem =
  { kind: 'picture'; id: string; value: BoardPicture } | { kind: 'note'; id: string; value: BoardNote }

/**
 * A page's pictures and notes in their stacking order, bottom first: by their order across kinds,
 * so an item added later sits over the ones before it; hit-testing walks it from the top.
 */
export function stackOf(page: PageItems): StackedItem[] {
  const items: StackedItem[] = [
    ...page.pictures.map(([id, value]) => ({ kind: 'picture' as const, id, value })),
    ...page.notes.map(([id, value]) => ({ kind: 'note' as const, id, value })),
  ]
  return items.sort((a, b) => byCodeUnits(a.value.order, b.value.order) || byCodeUnits(a.id, b.id))
}

/** Each section of a page as its stored box, with the pictures and notes it holds. */
export function sectionBoxes(page: PageItems): BoardSectionBox[] {
  const held = new Map<string, string[]>()
  const hold = (itemId: string, sectionId: string | undefined) => {
    if (sectionId === undefined) return
    const ids = held.get(sectionId)
    if (ids) ids.push(itemId)
    else held.set(sectionId, [itemId])
  }
  for (const [id, picture] of page.pictures) hold(id, picture.sectionId)
  for (const [id, note] of page.notes) hold(id, note.sectionId)
  return page.sections.map(([id, section]) => ({
    id,
    section,
    rect: { x: section.x, y: section.y, width: section.width, height: section.height },
    childIds: held.get(id) ?? [],
  }))
}

/**
 * The section a dropped item belongs to: the topmost whose box holds the item's centre, skipping
 * `skip` (the sections moving with it); null when none does.
 */
export function sectionAt(
  sections: readonly BoardSectionBox[],
  item: Rect,
  skip: ReadonlySet<string> = new Set(),
): string | null {
  const cx = item.x + item.width / 2
  const cy = item.y + item.height / 2
  for (let i = sections.length - 1; i >= 0; i -= 1) {
    const sec = sections[i]
    if (!sec || skip.has(sec.id)) continue
    const r = sec.rect
    if (cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height) return sec.id
  }
  return null
}

/**
 * Where a comment's pin is on the board: its place measured from its item's top-left corner when it
 * is on an item the page holds (`boxes`, from `connectableWorldBoxes`), its own place otherwise.
 */
export function commentPlace(
  comment: Pick<BoardComment, 'x' | 'y' | 'targetId'>,
  boxes: ReadonlyMap<string, Rect>,
): Point {
  const on = comment.targetId === undefined ? undefined : boxes.get(comment.targetId)
  return on ? { x: on.x + comment.x, y: on.y + comment.y } : { x: comment.x, y: comment.y }
}

/** A board item's rect and rotation (0 when upright) as a transform `Box`. */
export function boardItemBox(item: Rect & { rotation?: number | undefined }): Box {
  return { x: item.x, y: item.y, width: item.width, height: item.height, rotation: item.rotation ?? 0 }
}

/** The axis-aligned world bounding box of a board item, accounting for rotation when present. */
export function boardItemBounds(item: Rect & { rotation?: number | undefined }): Rect {
  if (!item.rotation) return { x: item.x, y: item.y, width: item.width, height: item.height }
  return boundsOf([boardItemBox(item)]) ?? { x: item.x, y: item.y, width: item.width, height: item.height }
}

/** Bounding box of all visible items on `page`, or a default starting canvas rect when empty. */
export function boardWorldBounds(page: PageItems, sections = sectionBoxes(page)): Rect {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  const add = (rect: Rect) => {
    minX = Math.min(minX, rect.x)
    minY = Math.min(minY, rect.y)
    maxX = Math.max(maxX, rect.x + rect.width)
    maxY = Math.max(maxY, rect.y + rect.height)
  }

  for (const s of sections) add(s.rect)
  for (const [, p] of page.pictures) add(boardItemBounds(p))
  for (const [, n] of page.notes) add(boardItemBounds(n))
  const boxes = connectableWorldBoxes(page, sections)
  for (const [, c] of page.comments) {
    if (!c.parentId && !c.resolved) {
      const at = commentPlace(c, boxes)
      add({
        x: at.x - COMMENT_PIN_RADIUS,
        y: at.y - COMMENT_PIN_RADIUS,
        width: COMMENT_PIN_RADIUS * 2,
        height: COMMENT_PIN_RADIUS * 2,
      })
    }
  }

  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 1200, height: 800 }
  return { x: minX, y: minY, width: Math.max(200, maxX - minX), height: Math.max(200, maxY - minY) }
}

/** Maps each connectable item id (picture, note, section) on `page` to its world rect. */
export function connectableWorldBoxes(
  page: PageItems,
  sections: readonly BoardSectionBox[] = sectionBoxes(page),
): Map<string, Rect> {
  const map = new Map<string, Rect>()
  for (const s of sections) map.set(s.id, s.rect)
  for (const [id, p] of page.pictures) map.set(id, boardItemBounds(p))
  for (const [id, note] of page.notes) map.set(id, boardItemBounds(note))
  return map
}

/** Computes screen-space connector curves for all connectors on `page` whose endpoints exist. */
export function boardConnectorsShown(
  page: PageItems,
  camera: Camera,
  sections: readonly BoardSectionBox[] = sectionBoxes(page),
): ShownConnector[] {
  if (page.connectors.length === 0) return []
  const world = connectableWorldBoxes(page, sections)
  const screenBox = (rect: Rect): Rect => {
    const tl = toScreen(camera, { x: rect.x, y: rect.y })
    return { x: tl.x, y: tl.y, width: rect.width * camera.zoom, height: rect.height * camera.zoom }
  }
  const shown: ShownConnector[] = []
  for (const [id, conn] of page.connectors) {
    const a = world.get(conn.from)
    const b = world.get(conn.to)
    if (!a || !b) continue
    shown.push({ id, from: conn.from, to: conn.to, curve: connectorCurve(screenBox(a), screenBox(b)) })
  }
  return shown
}

/** The middle of a connector's curve, where its label sits. */
export function connectorMiddle({ from, c1, c2, to }: ConnectorCurve): Point {
  return {
    x: (from.x + 3 * c1.x + 3 * c2.x + to.x) / 8,
    y: (from.y + 3 * c1.y + 3 * c2.y + to.y) / 8,
  }
}

/**
 * Where a connector's settings bar stands, in world units: its middle, as `boardConnectorsShown` draws it
 * with `camera`; null when either end is gone.
 */
export function connectorWorldMiddle(page: PageItems, id: string, camera: Camera): Point | null {
  const shown = boardConnectorsShown(page, camera).find((conn) => conn.id === id)
  return shown ? toWorld(camera, connectorMiddle(shown.curve)) : null
}

/** Hit-tests the Board in top-to-bottom paint order: comment pins → section names → pictures and notes → connectors → sections. */
export function hitTestBoard(
  page: PageItems,
  worldPoint: Point,
  screenPoint: Point,
  camera: Camera,
  sections = sectionBoxes(page),
  openCommentId: string | null = null,
): BoardHit | null {
  const hitRect = (r: Rect) =>
    worldPoint.x >= r.x && worldPoint.x <= r.x + r.width && worldPoint.y >= r.y && worldPoint.y <= r.y + r.height

  const boxes = page.comments.length > 0 ? connectableWorldBoxes(page, sections) : new Map<string, Rect>()
  for (let i = page.comments.length - 1; i >= 0; i -= 1) {
    const entry = page.comments[i]
    if (!entry) continue
    const [id, comment] = entry
    if (comment.parentId || (comment.resolved && id !== openCommentId)) continue
    const sp = toScreen(camera, commentPlace(comment, boxes))
    if (Math.hypot(screenPoint.x - sp.x, screenPoint.y - sp.y) <= COMMENT_PIN_RADIUS + 4) {
      return { kind: 'comment', id }
    }
  }

  const named = sectionNameAt(sections, camera, screenPoint)
  if (named) return { kind: 'section', id: named }

  const stack = stackOf(page)
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    const item = stack[i]
    if (item && holdsPoint(boardItemBox(item.value), worldPoint)) return { kind: item.kind, id: item.id }
  }

  const conn = connectorAt(boardConnectorsShown(page, camera, sections), screenPoint)
  if (conn) return { kind: 'connector', id: conn.id }

  for (let i = sections.length - 1; i >= 0; i -= 1) {
    const sec = sections[i]
    if (sec && hitRect(sec.rect)) return { kind: 'section', id: sec.id }
  }

  return null
}

/** Returns all movable item ids (pictures, notes) intersecting `marquee` on `page`. */
export function itemsInMarquee(page: PageItems, marquee: Rect): string[] {
  const out: string[] = []
  for (const [id, picture] of page.pictures) {
    if (intersects(boardItemBounds(picture), marquee)) out.push(id)
  }
  for (const [id, note] of page.notes) {
    if (intersects(boardItemBounds(note), marquee)) out.push(id)
  }
  return out
}

/** The section on `pageId` an item placed at `item` belongs to, by the drop rule; null when none. */
export function sectionHolding(content: BoardContent, pageId: BoardPageId, item: Rect): string | null {
  return sectionAt(sectionBoxes(itemsOnPage(content, pageId)), item)
}

/**
 * What a comment made at board point `world` on `pageId` is pinned on: the topmost picture or note
 * there, else the topmost section, with its place measured from that item's top-left corner; on
 * empty space, the point itself.
 */
export function commentAnchor(
  content: BoardContent,
  pageId: BoardPageId,
  world: Point,
): { x: number; y: number; targetId?: string } {
  const page = itemsOnPage(content, pageId)
  const inside = (r: Rect) => world.x >= r.x && world.x <= r.x + r.width && world.y >= r.y && world.y <= r.y + r.height
  const stack = stackOf(page)
  const sections = sectionBoxes(page)
  const on =
    stack.findLast((item) => holdsPoint(boardItemBox(item.value), world))?.id ??
    sections.findLast((sec) => inside(sec.rect))?.id ??
    null
  const box = on === null ? undefined : connectableWorldBoxes(page, sections).get(on)
  if (on === null || !box) return { x: Math.round(world.x), y: Math.round(world.y) }
  return { x: Math.round(world.x - box.x), y: Math.round(world.y - box.y), targetId: on }
}
