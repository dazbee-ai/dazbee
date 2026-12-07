// Pure atomic `BoardChange[]` and `BoardPreviewChange[]` builders for moving, copying and resizing
// Board items (ADR-0026): what a drag carries, where it lands, the sections it lands in grown to hold
// it. Zero browser globals; compiles cleanly under `tsconfig.core.json`.
import { boardOrderBetween } from '@dazbee/doc/board-sync'
import {
  type BoardChange,
  type BoardContent,
  type BoardPageId,
  type BoardPreviewChange,
  byCodeUnits,
  defaultBoardPageId,
  grownToFit,
  type Rect,
  wholeBox,
} from '@dazbee/schema'

import { nextBoardOrder, nextStackOrder } from './board-changes.ts'
import { type BoardSectionBox, itemsOnPage, pageOfItem, sectionAt, sectionBoxes } from './board-layout.ts'

/** The largest side each kind stores, as the board schema allows. */
const MAX_SIDE = { picture: 8192, note: 2048, section: 10_000_000 } as const

/** A picture, note or section a drag moves, where it was before the drag. */
export interface MovableTarget extends Rect {
  part: 'picture' | 'note' | 'section'
  id: string
  /** The section a section being dragged carries it with. */
  carriedBy?: string
}

/**
 * The items dragging the picked ones moves: each picked picture, note and section, and every
 * picture and note a picked section holds; a locked item stays put, and so does what a locked
 * section holds unless it is picked itself.
 */
export function movableTargets(content: BoardContent, selectedIds: readonly string[]): MovableTarget[] {
  const targets = new Map<string, MovableTarget>()
  const add = (part: MovableTarget['part'], id: string, item: Rect & { locked?: true | undefined }, by?: string) => {
    if (item.locked || targets.has(id)) return
    const { x, y, width, height } = item
    targets.set(id, { part, id, x, y, width, height, ...(by ? { carriedBy: by } : {}) })
  }
  for (const id of selectedIds) {
    const section = content.sections[id]
    if (!section || section.locked) continue
    add('section', id, section)
    for (const [pid, picture] of Object.entries(content.pictures))
      if (picture.sectionId === id) add('picture', pid, picture, id)
    for (const [nid, note] of Object.entries(content.notes)) if (note.sectionId === id) add('note', nid, note, id)
  }
  for (const id of selectedIds) {
    const picture = content.pictures[id]
    if (picture) add('picture', id, picture)
    const note = content.notes[id]
    if (note) add('note', id, note)
  }
  return [...targets.values()]
}

/**
 * Builds atomic changes moving the picked items by `(dx, dy)`: each one's place, and for a picture
 * or note no picked section carries, the section its centre lands in (or none), since what is
 * dropped inside a section belongs to it; that section grows to hold it whole.
 */
export function buildMoveChanges(
  content: BoardContent,
  selectedIds: readonly string[],
  dx: number,
  dy: number,
): BoardChange[] {
  if (dx === 0 && dy === 0) return []
  const targets = movableTargets(content, selectedIds)
  const changes: BoardChange[] = []
  for (const item of targets) {
    changes.push(
      { op: 'set', value: { part: item.part, id: item.id, key: 'x' }, to: Math.round(item.x + dx) },
      { op: 'set', value: { part: item.part, id: item.id, key: 'y' }, to: Math.round(item.y + dy) },
    )
  }
  const fallback = defaultBoardPageId(content)
  const movedSections = new Set(targets.filter((t) => t.part === 'section').map((t) => t.id))
  // An item dropped into a section goes on top of the stack, so it shows over what the section holds.
  let top: string | null = null
  const landed = new Map<string, Rect[]>()
  // Items keep their stacking among themselves.
  const stacked = targets
    .filter((item) => item.part !== 'section')
    .sort((a, b) => byCodeUnits(orderOf(content, a), orderOf(content, b)))
  const boxesByPage = new Map<BoardPageId, BoardSectionBox[]>()
  const pageSectionBoxes = (pageId: BoardPageId) => {
    let boxes = boxesByPage.get(pageId)
    if (!boxes) {
      boxes = sectionBoxes(itemsOnPage(content, pageId)).map((sec) =>
        movedSections.has(sec.id) ? { ...sec, rect: { ...sec.rect, x: sec.rect.x + dx, y: sec.rect.y + dy } } : sec,
      )
      boxesByPage.set(pageId, boxes)
    }
    return boxes
  }
  for (const item of stacked) {
    if (item.part === 'section' || item.carriedBy) continue
    const record = item.part === 'picture' ? content.pictures[item.id] : content.notes[item.id]
    if (!record) continue
    const boxes = pageSectionBoxes(pageOfItem(record.pageId, fallback))
    const at = { x: item.x + dx, y: item.y + dy, width: item.width, height: item.height }
    const into = sectionAt(boxes, at)
    if (into && !movedSections.has(into)) landed.set(into, [...(landed.get(into) ?? []), at])
    if ((into ?? undefined) !== record.sectionId) {
      changes.push({ op: 'set', value: { part: item.part, id: item.id, key: 'sectionId' }, to: into ?? undefined })
      if (into) {
        top = top === null ? nextStackOrder(content) : boardOrderBetween(top, null)
        changes.push({ op: 'set', value: { part: item.part, id: item.id, key: 'order' }, to: top })
      }
    }
  }
  changes.push(...growSections(content, landed))
  return changes
}

/**
 * Builds atomic changes copying the picked items, moved by `(dx, dy)`, with fresh ids from `nextId`:
 * each picked picture, note and section, and what a picked section holds, inside its copy. A copy
 * no copied section carries belongs to the section its centre lands in, which grows to hold it.
 * A copy of an AI picture is a plain picture of its current version; one still waiting isn't copied.
 * Gives the changes and each copied item's id by the id it copies.
 */
export function buildCopyChanges(
  content: BoardContent,
  selectedIds: readonly string[],
  dx: number,
  dy: number,
  nextId: () => string,
): { changes: BoardChange[]; copies: Map<string, string> } {
  const targets = movableTargets(content, selectedIds)
  const copies = new Map<string, string>()
  const changes: BoardChange[] = []
  let sectionOrder: string | null = null
  for (const item of targets) {
    const section = item.part === 'section' ? content.sections[item.id] : undefined
    if (!section) continue
    const id = nextId()
    copies.set(item.id, id)
    sectionOrder = sectionOrder === null ? nextBoardOrder(content.sections) : boardOrderBetween(sectionOrder, null)
    changes.push({
      op: 'create',
      part: 'section',
      id,
      record: { ...section, x: Math.round(section.x + dx), y: Math.round(section.y + dy), order: sectionOrder },
    })
  }
  const fallback = defaultBoardPageId(content)
  const landed = new Map<string, Rect[]>()
  let top: string | null = null
  // Copies keep the stacking of what they copy.
  const stacked = targets
    .filter((item) => item.part !== 'section')
    .sort((a, b) => byCodeUnits(orderOf(content, a), orderOf(content, b)))
  const boxesByPage = new Map<BoardPageId, BoardSectionBox[]>()
  const pageSectionBoxes = (pageId: BoardPageId) => {
    let boxes = boxesByPage.get(pageId)
    if (!boxes) {
      boxes = sectionBoxes(itemsOnPage(content, pageId))
      boxesByPage.set(pageId, boxes)
    }
    return boxes
  }
  for (const item of stacked) {
    if (item.part === 'section') continue
    const record = item.part === 'picture' ? content.pictures[item.id] : content.notes[item.id]
    if (!record) continue
    const plain = { ...record }
    if ('ai' in plain) delete plain.ai
    if (item.part === 'picture' && !('assetId' in plain && plain.assetId)) continue
    const at = { x: Math.round(item.x + dx), y: Math.round(item.y + dy), width: item.width, height: item.height }
    let sectionId = item.carriedBy ? copies.get(item.carriedBy) : undefined
    if (!item.carriedBy) {
      const into = sectionAt(pageSectionBoxes(pageOfItem(record.pageId, fallback)), at) ?? undefined
      if (into) landed.set(into, [...(landed.get(into) ?? []), at])
      sectionId = into
    }
    const id = nextId()
    copies.set(item.id, id)
    top = top === null ? nextStackOrder(content) : boardOrderBetween(top, null)
    const copy = { ...plain, x: at.x, y: at.y, order: top, ...(sectionId ? { sectionId } : {}) }
    if (!sectionId) delete copy.sectionId
    changes.push(
      item.part === 'picture'
        ? { op: 'create', part: 'picture', id, record: copy as BoardContent['pictures'][string] }
        : { op: 'create', part: 'note', id, record: copy as BoardContent['notes'][string] },
    )
  }
  changes.push(...growSections(content, landed))
  return { changes, copies }
}

/**
 * Builds atomic changes resizing a picture, note or section to `rect`. A picture or note belongs to
 * the section its centre is in after, which grows to hold it whole; a resized section holds the
 * pictures and notes on its page whose centre it now covers, and lets go of those it no longer does.
 */
export function buildResizeChanges(
  content: BoardContent,
  part: 'picture' | 'note' | 'section',
  id: string,
  rect: Rect,
  scale?: number,
): BoardChange[] {
  const record = part === 'picture' ? content.pictures[id] : part === 'note' ? content.notes[id] : content.sections[id]
  if (!record || record.locked) return []
  const box = wholeBox(withinLimit(rect, MAX_SIDE[part], part === 'picture'))
  const changes: BoardChange[] = (['x', 'y', 'width', 'height'] as const).map((key) => ({
    op: 'set',
    value: { part, id, key },
    to: box[key],
  }))
  if (part === 'note' && scale !== undefined && scale !== content.notes[id]?.scale) {
    changes.push({ op: 'set', value: { part: 'note', id, key: 'scale' }, to: scale })
  }
  const page = itemsOnPage(content, pageOfItem(record.pageId, defaultBoardPageId(content)))
  const sections = sectionBoxes(page).map((sec) => (sec.id === id ? { ...sec, rect: box } : sec))
  if (part === 'section') {
    for (const [kind, items] of [
      ['picture', page.pictures],
      ['note', page.notes],
    ] as const) {
      for (const [itemId, item] of items) {
        const covered = holdsCentre(box, item)
        // The section takes in items in no section, and lets go of its own it no longer covers;
        // another section's items stay with it.
        if (covered && item.sectionId === undefined)
          changes.push({ op: 'set', value: { part: kind, id: itemId, key: 'sectionId' }, to: id })
        else if (!covered && item.sectionId === id)
          changes.push({
            op: 'set',
            value: { part: kind, id: itemId, key: 'sectionId' },
            to: sectionAt(sections, item) ?? undefined,
          })
      }
    }
    return changes
  }
  const into = sectionAt(sections, box) ?? undefined
  if (into !== content[part === 'picture' ? 'pictures' : 'notes'][id]?.sectionId)
    changes.push({ op: 'set', value: { part, id, key: 'sectionId' }, to: into })
  if (into) changes.push(...growSections(content, new Map([[into, [box]]])))
  return changes
}

/** Builds lightweight live preview changes while resizing an item to `rect`. */
export function buildResizePreview(
  part: 'picture' | 'note' | 'section',
  id: string,
  rect: Rect,
  scale?: number,
): BoardPreviewChange[] {
  const box = wholeBox(rect)
  const preview: BoardPreviewChange[] = (['x', 'y', 'width', 'height'] as const).map((key) => [
    's',
    part,
    id,
    key,
    box[key],
  ])
  if (part === 'note' && scale !== undefined) preview.push(['s', 'note', id, 'scale', scale])
  return preview
}

/** Builds atomic changes setting rotation (in degrees; 0 clears the field) on a picture or note. */
export function buildRotateChanges(
  content: BoardContent,
  part: 'picture' | 'note',
  id: string,
  rotation: number,
): BoardChange[] {
  const record = part === 'picture' ? content.pictures[id] : content.notes[id]
  if (!record || record.locked) return []
  const normalized = Math.abs(rotation) < 0.05 ? undefined : Math.round(rotation * 10) / 10
  if (normalized === record.rotation) return []
  return [{ op: 'set', value: { part, id, key: 'rotation' }, to: normalized }]
}

/** Builds lightweight live preview changes while rotating a picture or note. */
export function buildRotatePreview(part: 'picture' | 'note', id: string, rotation: number): BoardPreviewChange[] {
  return [['s', part, id, 'rotation', Math.round(rotation * 10) / 10]]
}

/**
 * Changes growing each section in `landed`, never shrinking it, round the items that landed in it
 * poking out of its box, with a section's padding.
 */
export function growSections(content: BoardContent, landed: ReadonlyMap<string, Rect[]>): BoardChange[] {
  const changes: BoardChange[] = []
  for (const [sectionId, rects] of landed) {
    const section = content.sections[sectionId]
    if (!section) continue
    const out = rects.filter(
      (r) =>
        r.x < section.x ||
        r.y < section.y ||
        r.x + r.width > section.x + section.width ||
        r.y + r.height > section.y + section.height,
    )
    if (out.length === 0) continue
    const grown = wholeBox(grownToFit(section, out))
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      if (grown[key] !== section[key])
        changes.push({ op: 'set', value: { part: 'section', id: sectionId, key }, to: grown[key] })
    }
  }
  return changes
}

/** Builds lightweight live preview changes while dragging selected items. */
export function buildMovePreview(
  content: BoardContent,
  selectedIds: readonly string[],
  dx: number,
  dy: number,
): BoardPreviewChange[] {
  const preview: BoardPreviewChange[] = []
  for (const item of movableTargets(content, selectedIds)) {
    preview.push(
      ['s', item.part, item.id, 'x', Math.round(item.x + dx)],
      ['s', item.part, item.id, 'y', Math.round(item.y + dy)],
    )
  }
  return preview
}

/** `rect` shrunk from its top left so no side passes `max`, keeping its shape when `keepRatio`. */
function withinLimit(rect: Rect, max: number, keepRatio: boolean): Rect {
  if (rect.width <= max && rect.height <= max) return rect
  if (keepRatio) {
    const scale = max / Math.max(rect.width, rect.height)
    return { ...rect, width: rect.width * scale, height: rect.height * scale }
  }
  return { ...rect, width: Math.min(rect.width, max), height: Math.min(rect.height, max) }
}

/** A picture's or note's stacking order. */
function orderOf(content: BoardContent, item: MovableTarget): string {
  return (item.part === 'picture' ? content.pictures[item.id] : content.notes[item.id])?.order ?? ''
}

/** Whether `item`'s centre is inside `box`. */
function holdsCentre(box: Rect, item: Rect): boolean {
  const cx = item.x + item.width / 2
  const cy = item.y + item.height / 2
  return cx >= box.x && cx <= box.x + box.width && cy >= box.y && cy <= box.y + box.height
}
