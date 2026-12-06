// Pure core layout, bounding boxes, connector routing, and hit-testing for the Board canvas
// (ADR-0026). Zero browser/DOM globals so it compiles under `tsconfig.core.json`.
import { intersects } from '@dazbee/doc'
import {
  type BoardComment,
  type BoardConnector,
  type BoardContent,
  type BoardNote,
  type BoardPageId,
  type BoardRef,
  type BoardSection,
  type BoardTake,
  byCodeUnits,
  defaultBoardPageId,
  type Point,
  type Rect,
} from '@dazbee/schema'

import { type Camera, toScreen } from '../canvas/camera.ts'
import { connectorAt, connectorCurve, type ShownConnector } from '../canvas/connectors.ts'

export type BoardTool = 'select' | 'hand' | 'note' | 'section' | 'connector' | 'ref' | 'comment'
export type BoardItemKind = 'take' | 'ref' | 'note' | 'section' | 'comment' | 'connector'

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
  takes: [string, BoardTake][]
  refs: [string, BoardRef][]
  notes: [string, BoardNote][]
  connectors: [string, BoardConnector][]
  comments: [string, BoardComment][]
}

export const BOARD_SECTION_PAD = 32
export const BOARD_SECTION_TOP_PAD = 64
export const DEFAULT_NOTE_SIZE = { width: 220, height: 180 }
/** A section's name, above it. */
export const SECTION_NAME_SIZE: NameSize = { world: 16, min: 11, max: 20 }
/** The picked item's name, above it in the accent colour. */
export const PICKED_NAME_SIZE: NameSize = { world: 12, min: 10, max: 16 }
/** The room between a name and the top of its item, in screen pixels. */
export const NAME_GAP = 6
const BOARD_SECTION_BOTTOM_PAD = 56
const COMMENT_PIN_RADIUS = 16
const DEFAULT_EMPTY_SECTION = { width: 420, height: 320 }
/** A name's line height, in multiples of its size. */
const NAME_LINE = 1.3
/** The largest a note may be stored, in world units (the schema's limit). */
const MAX_NOTE_SIDE = 2048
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
  const takes = byOrder(Object.entries(content.takes).filter(([, t]) => onPage(t)))
  const refs = byOrder(Object.entries(content.refs).filter(([, r]) => onPage(r)))
  const notes = byOrder(Object.entries(content.notes).filter(([, n]) => onPage(n)))
  const connectors = byOrder(Object.entries(content.connectors).filter(([, c]) => onPage(c)))
  const comments = Object.entries(content.comments)
    .filter(([, c]) => onPage(c))
    .sort(([idA, a], [idB, b]) => byCodeUnits(a.createdAt, b.createdAt) || byCodeUnits(idA, idB))

  return { pageId, sections, takes, refs, notes, connectors, comments }
}

/** Computes padded bounding rectangles for every section on `pageId`. */
/** One picture or note of a page, with its kind. */
export type StackedItem =
  | { kind: 'take'; id: string; value: BoardTake }
  | { kind: 'ref'; id: string; value: BoardRef }
  | { kind: 'note'; id: string; value: BoardNote }

/**
 * A page's pictures and notes in their stacking order, bottom first: by their order across kinds,
 * so an item added later sits over the ones before it; hit-testing walks it from the top.
 */
export function stackOf(page: PageItems): StackedItem[] {
  const items: StackedItem[] = [
    ...page.takes.map(([id, value]) => ({ kind: 'take' as const, id, value })),
    ...page.refs.map(([id, value]) => ({ kind: 'ref' as const, id, value })),
    ...page.notes.map(([id, value]) => ({ kind: 'note' as const, id, value })),
  ]
  return items.sort((a, b) => byCodeUnits(a.value.order, b.value.order) || byCodeUnits(a.id, b.id))
}

export function sectionBoxes(page: PageItems): BoardSectionBox[] {
  const boxes: BoardSectionBox[] = []
  let emptyIndex = 0

  for (const [id, section] of page.sections) {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    const childIds: string[] = []

    const include = (itemId: string, rect: Rect) => {
      childIds.push(itemId)
      minX = Math.min(minX, rect.x)
      minY = Math.min(minY, rect.y)
      maxX = Math.max(maxX, rect.x + rect.width)
      maxY = Math.max(maxY, rect.y + rect.height)
    }

    for (const [tid, take] of page.takes) {
      if (take.sectionId === id) include(tid, take)
    }
    for (const [rid, ref] of page.refs) {
      if (ref.sectionId === id) include(rid, ref)
    }
    for (const [nid, note] of page.notes) {
      if (note.sectionId === id) include(nid, note)
    }

    const rect: Rect =
      childIds.length > 0
        ? {
            x: minX - BOARD_SECTION_PAD,
            y: minY - BOARD_SECTION_TOP_PAD,
            width: maxX - minX + BOARD_SECTION_PAD * 2,
            height: maxY - minY + BOARD_SECTION_TOP_PAD + BOARD_SECTION_BOTTOM_PAD,
          }
        : {
            x: emptyIndex * (DEFAULT_EMPTY_SECTION.width + 64),
            y: 0,
            width: DEFAULT_EMPTY_SECTION.width,
            height: DEFAULT_EMPTY_SECTION.height,
          }
    if (childIds.length === 0) emptyIndex += 1
    boxes.push({ id, section, rect, childIds })
  }

  return boxes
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
  for (const [, t] of page.takes) add(t)
  for (const [, r] of page.refs) add(r)
  for (const [, n] of page.notes) add(n)
  for (const [, c] of page.comments) {
    if (!c.parentId) {
      add({
        x: c.x - COMMENT_PIN_RADIUS,
        y: c.y - COMMENT_PIN_RADIUS,
        width: COMMENT_PIN_RADIUS * 2,
        height: COMMENT_PIN_RADIUS * 2,
      })
    }
  }

  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 1200, height: 800 }
  return { x: minX, y: minY, width: Math.max(200, maxX - minX), height: Math.max(200, maxY - minY) }
}

/** Maps each connectable item id (take, ref, note, section) on `page` to its world rect. */
export function connectableWorldBoxes(
  page: PageItems,
  sections: readonly BoardSectionBox[] = sectionBoxes(page),
): Map<string, Rect> {
  const map = new Map<string, Rect>()
  for (const s of sections) map.set(s.id, s.rect)
  for (const [id, take] of page.takes) map.set(id, { x: take.x, y: take.y, width: take.width, height: take.height })
  for (const [id, ref] of page.refs) map.set(id, { x: ref.x, y: ref.y, width: ref.width, height: ref.height })
  for (const [id, note] of page.notes) map.set(id, { x: note.x, y: note.y, width: note.width, height: note.height })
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

/** Hit-tests the Board in top-to-bottom paint order: comment pins → section names → notes → takes/refs → connectors → sections. */
export function hitTestBoard(
  page: PageItems,
  worldPoint: Point,
  screenPoint: Point,
  camera: Camera,
  sections = sectionBoxes(page),
): BoardHit | null {
  const hitRect = (r: Rect) =>
    worldPoint.x >= r.x && worldPoint.x <= r.x + r.width && worldPoint.y >= r.y && worldPoint.y <= r.y + r.height

  for (let i = page.comments.length - 1; i >= 0; i -= 1) {
    const entry = page.comments[i]
    if (!entry) continue
    const [id, comment] = entry
    if (comment.parentId) continue
    const sp = toScreen(camera, { x: comment.x, y: comment.y })
    if (Math.hypot(screenPoint.x - sp.x, screenPoint.y - sp.y) <= COMMENT_PIN_RADIUS + 4) {
      return { kind: 'comment', id }
    }
  }

  const named = sectionNameAt(sections, camera, screenPoint)
  if (named) return { kind: 'section', id: named }

  const stack = stackOf(page)
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    const item = stack[i]
    if (item && hitRect(item.value)) return { kind: item.kind, id: item.id }
  }

  const conn = connectorAt(boardConnectorsShown(page, camera, sections), screenPoint)
  if (conn) return { kind: 'connector', id: conn.id }

  for (let i = sections.length - 1; i >= 0; i -= 1) {
    const sec = sections[i]
    if (sec && hitRect(sec.rect)) return { kind: 'section', id: sec.id }
  }

  return null
}

/** Returns all movable item ids (takes, refs, notes) intersecting `marquee` on `page`. */
export function itemsInMarquee(page: PageItems, marquee: Rect): string[] {
  const out: string[] = []
  for (const [id, take] of page.takes) {
    if (intersects(take, marquee)) out.push(id)
  }
  for (const [id, ref] of page.refs) {
    if (intersects(ref, marquee)) out.push(id)
  }
  for (const [id, note] of page.notes) {
    if (intersects(note, marquee)) out.push(id)
  }
  return out
}
