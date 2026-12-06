// Pure atomic `BoardChange[]` and `BoardPreviewChange[]` builders for Board edits and Board Pages
// (ADR-0026). Zero browser globals; compiles cleanly under `tsconfig.core.json`.
import { boardOrderBetween } from '@dazbee/doc/board-sync'
import {
  type BoardChange,
  type BoardContent,
  type BoardPageId,
  type BoardPart,
  type BoardPreviewChange,
  byCodeUnits,
  defaultBoardPageId,
  orderedBoardPages,
  type Point,
  type Rect,
  sectionBoxAround,
} from '@dazbee/schema'

import {
  commentPlace,
  connectableWorldBoxes,
  itemsOnPage,
  pageOfItem,
  sectionAt,
  sectionBoxes,
} from './board-layout.ts'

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
 * dropped inside a section belongs to it.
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
  for (const item of targets) {
    if (item.part === 'section' || item.carriedBy) continue
    const record = item.part === 'picture' ? content.pictures[item.id] : content.notes[item.id]
    if (!record) continue
    const page = itemsOnPage(content, pageOfItem(record.pageId, fallback))
    const boxes = sectionBoxes(page).map((sec) =>
      movedSections.has(sec.id) ? { ...sec, rect: { ...sec.rect, x: sec.rect.x + dx, y: sec.rect.y + dy } } : sec,
    )
    const into = sectionAt(boxes, { ...item, x: item.x + dx, y: item.y + dy })
    if ((into ?? undefined) !== record.sectionId) {
      changes.push({ op: 'set', value: { part: item.part, id: item.id, key: 'sectionId' }, to: into ?? undefined })
      if (into) {
        top = top === null ? nextStackOrder(content) : boardOrderBetween(top, null)
        changes.push({ op: 'set', value: { part: item.part, id: item.id, key: 'order' }, to: top })
      }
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

/**
 * Deletes the picked items plus their dangling connectors and replies. What a deleted section held
 * stays, out of it; a comment on a deleted item stays where its pin was, on the board.
 */
export function buildDeleteChanges(content: BoardContent, selectedIds: readonly string[]): BoardChange[] {
  const removing = new Set(selectedIds)
  const changes: BoardChange[] = []

  for (const id of selectedIds) {
    if (content.pictures[id]) changes.push({ op: 'delete', part: 'picture', id })
    else if (content.notes[id]) changes.push({ op: 'delete', part: 'note', id })
    else if (content.connectors[id]) changes.push({ op: 'delete', part: 'connector', id })
    else if (content.comments[id]) {
      changes.push({ op: 'delete', part: 'comment', id })
      for (const [replyId, reply] of Object.entries(content.comments)) {
        if (reply.parentId === id && !removing.has(replyId)) {
          removing.add(replyId)
          changes.push({ op: 'delete', part: 'comment', id: replyId })
        }
      }
    } else if (content.sections[id]) {
      changes.push({ op: 'delete', part: 'section', id })
      for (const [pid, picture] of Object.entries(content.pictures)) {
        if (picture.sectionId === id && !removing.has(pid)) {
          changes.push({ op: 'set', value: { part: 'picture', id: pid, key: 'sectionId' }, to: undefined })
        }
      }
      for (const [nid, note] of Object.entries(content.notes)) {
        if (note.sectionId === id && !removing.has(nid)) {
          changes.push({ op: 'set', value: { part: 'note', id: nid, key: 'sectionId' }, to: undefined })
        }
      }
    }
  }

  for (const [cid, conn] of Object.entries(content.connectors)) {
    if (!removing.has(cid) && (removing.has(conn.from) || removing.has(conn.to))) {
      changes.push({ op: 'delete', part: 'connector', id: cid })
    }
  }

  const fallback = defaultBoardPageId(content)
  for (const [cid, comment] of Object.entries(content.comments)) {
    if (removing.has(cid) || comment.targetId === undefined || !removing.has(comment.targetId)) continue
    const page = itemsOnPage(content, pageOfItem(comment.pageId, fallback))
    const at = commentPlace(comment, connectableWorldBoxes(page))
    changes.push(
      { op: 'set', value: { part: 'comment', id: cid, key: 'targetId' }, to: undefined },
      { op: 'set', value: { part: 'comment', id: cid, key: 'x' }, to: at.x },
      { op: 'set', value: { part: 'comment', id: cid, key: 'y' }, to: at.y },
    )
  }

  return changes
}

/** Next fractional order string strictly after the largest existing order in `record`. */
export function nextBoardOrder(record: Readonly<Record<string, { order: string }>>): string {
  const last = Object.values(record)
    .map((item) => item.order)
    .sort(byCodeUnits)
    .at(-1)
  return boardOrderBetween(last ?? null, null)
}

/**
 * Next order for a new picture or note: after every picture and note in `content`, since they stack
 * together, so the new item sits on top of all of them.
 */
export function nextStackOrder(content: Pick<BoardContent, 'pictures' | 'notes'>): string {
  const orders = [content.pictures, content.notes].flatMap((kind) => Object.values(kind))
  return nextBoardOrder(Object.fromEntries(orders.map((item, i) => [String(i), item])))
}

/** Computes a fractional order string placing `movingId` directly before `beforeId` (or at the end when null). */
export function orderForMove(
  ordered: readonly { id: string; order: string }[],
  movingId: string,
  beforeId: string | null,
): string | null {
  const rest = ordered.filter((item) => item.id !== movingId)
  const index = beforeId === null ? rest.length : rest.findIndex((item) => item.id === beforeId)
  if (index < 0) return null
  const prev = rest[index - 1]?.order ?? null
  const next = rest[index]?.order ?? null
  if (prev !== null && next !== null && prev >= next) {
    // Concurrent tabs may have created identical keys; place after `prev` rather than throwing.
    return boardOrderBetween(prev, null)
  }
  return boardOrderBetween(prev, next)
}

/**
 * Builds atomic changes to create a section: a box padded round the picked pictures and notes on
 * `pageId`, which it then holds, or a box of `size` centred at `at` when none is picked.
 */
export function buildCreateSectionChanges(
  content: BoardContent,
  pageId: BoardPageId,
  sectionId: string,
  title: string,
  selectedIds: readonly string[],
  at: Point,
  size: { width: number; height: number },
): BoardChange[] {
  const trimmed = title.trim()
  if (!trimmed) return []
  const fallback = defaultBoardPageId(content)
  const held: { part: 'picture' | 'note'; id: string; rect: Rect }[] = []
  for (const id of selectedIds) {
    const picture = content.pictures[id]
    if (picture && pageOfItem(picture.pageId, fallback) === pageId) held.push({ part: 'picture', id, rect: picture })
    const note = content.notes[id]
    if (note && pageOfItem(note.pageId, fallback) === pageId) held.push({ part: 'note', id, rect: note })
  }
  const box = sectionBoxAround(held.map((item) => item.rect)) ?? {
    x: at.x - size.width / 2,
    y: at.y - size.height / 2,
    width: size.width,
    height: size.height,
  }
  const changes: BoardChange[] = [
    {
      op: 'create',
      part: 'section',
      id: sectionId,
      record: {
        title: trimmed,
        x: Math.round(box.x),
        y: Math.round(box.y),
        width: Math.round(box.width),
        height: Math.round(box.height),
        order: nextBoardOrder(content.sections),
        pageId,
      },
    },
  ]
  for (const item of held) {
    changes.push({ op: 'set', value: { part: item.part, id: item.id, key: 'sectionId' }, to: sectionId })
  }
  return changes
}

/**
 * Ensures legacy Boards with an empty `pages` map materialize their synthetic Page 1 AND stamp
 * `pageId: first.id` onto all existing legacy records that omitted `pageId`, so reordering or
 * deleting newly created pages can never hijack or delete Page 1's legacy items.
 */
export function materializePagesChanges(content: BoardContent): BoardChange[] {
  if (Object.keys(content.pages ?? {}).length > 0) return []
  const first = orderedBoardPages(content)[0]
  if (!first) return []
  const changes: BoardChange[] = [{ op: 'create', part: 'page', id: first.id, record: first.page }]
  const stamp = (
    part: Exclude<BoardPart, 'page'>,
    map: Readonly<Record<string, { pageId?: BoardPageId | undefined }>>,
  ) => {
    for (const [id, rec] of Object.entries(map)) {
      if (rec.pageId === undefined) {
        changes.push({ op: 'set', value: { part, id, key: 'pageId' }, to: first.id })
      }
    }
  }
  stamp('section', content.sections)
  stamp('picture', content.pictures)
  stamp('note', content.notes)
  stamp('connector', content.connectors)
  stamp('comment', content.comments)
  return changes
}

/**
 * Builds atomic changes to duplicate a page and every item living on it with fresh ids. A copy of
 * an AI picture is a plain picture of its current version, with no AI part.
 */
export function buildDuplicatePageChanges(
  content: BoardContent,
  sourcePageId: BoardPageId,
  newPageId: BoardPageId,
  newName: string,
  newOrder: string,
  nextId: () => string,
): BoardChange[] {
  const page = itemsOnPage(content, sourcePageId)
  const changes: BoardChange[] = [
    ...materializePagesChanges(content),
    { op: 'create', part: 'page', id: newPageId, record: { name: newName.trim(), order: newOrder } },
  ]
  const idMap = new Map<string, string>()
  const inSection = (sectionId: string | undefined) => {
    const copied = sectionId ? idMap.get(sectionId) : undefined
    return copied ? { sectionId: copied } : { sectionId: undefined }
  }

  for (const [id, sec] of page.sections) {
    const copyId = nextId()
    idMap.set(id, copyId)
    changes.push({ op: 'create', part: 'section', id: copyId, record: { ...sec, pageId: newPageId } })
  }
  for (const [id, picture] of page.pictures) {
    const plain = { ...picture }
    delete plain.ai
    if (!plain.assetId) continue
    const copyId = nextId()
    idMap.set(id, copyId)
    changes.push({
      op: 'create',
      part: 'picture',
      id: copyId,
      record: { ...plain, pageId: newPageId, ...inSection(picture.sectionId) },
    })
  }
  for (const [id, note] of page.notes) {
    const copyId = nextId()
    idMap.set(id, copyId)
    changes.push({
      op: 'create',
      part: 'note',
      id: copyId,
      record: { ...note, pageId: newPageId, ...inSection(note.sectionId) },
    })
  }
  for (const [, conn] of page.connectors) {
    const from = idMap.get(conn.from)
    const to = idMap.get(conn.to)
    if (!from || !to) continue
    changes.push({
      op: 'create',
      part: 'connector',
      id: nextId(),
      record: { ...conn, from, to, pageId: newPageId },
    })
  }
  const boxes = connectableWorldBoxes(page)
  for (const [id, comment] of page.comments) {
    if (comment.parentId) continue
    const copyId = nextId()
    idMap.set(id, copyId)
    const target = comment.targetId === undefined ? undefined : idMap.get(comment.targetId)
    const rest = { ...comment }
    delete rest.targetId
    changes.push({
      op: 'create',
      part: 'comment',
      id: copyId,
      record: target
        ? { ...rest, pageId: newPageId, targetId: target }
        : { ...rest, ...commentPlace(comment, boxes), pageId: newPageId },
    })
  }
  for (const [, comment] of page.comments) {
    if (!comment.parentId) continue
    const parentId = idMap.get(comment.parentId)
    if (!parentId) continue
    changes.push({
      op: 'create',
      part: 'comment',
      id: nextId(),
      record: { ...comment, parentId, pageId: newPageId },
    })
  }

  return changes
}

/**
 * Deletes a Board page AND every item on it in one atomic change set (returns empty if it's the
 * Board's last page, matching server `validateBoardChangeSet`).
 */
export function buildDeletePageChanges(content: BoardContent, pageId: BoardPageId): BoardChange[] {
  const pages = orderedBoardPages(content)
  if (pages.length <= 1) return []
  const page = itemsOnPage(content, pageId)
  const changes: BoardChange[] = []
  for (const [id] of page.comments) changes.push({ op: 'delete', part: 'comment', id })
  for (const [id] of page.connectors) changes.push({ op: 'delete', part: 'connector', id })
  for (const [id] of page.notes) changes.push({ op: 'delete', part: 'note', id })
  for (const [id] of page.pictures) changes.push({ op: 'delete', part: 'picture', id })
  for (const [id] of page.sections) changes.push({ op: 'delete', part: 'section', id })
  if (content.pages?.[pageId]) changes.push({ op: 'delete', part: 'page', id: pageId })
  return changes
}

/** Moves selected items (or a selected section and its children) to `targetPageId`, removing cross-page connectors. */
export function buildMoveToPageChanges(
  content: BoardContent,
  selectedIds: readonly string[],
  targetPageId: BoardPageId,
): BoardChange[] {
  const moving = new Set<string>(selectedIds)
  const movedSections = new Set<string>()
  const changes: BoardChange[] = [...materializePagesChanges(content)]

  for (const id of selectedIds) {
    if (content.sections[id]) {
      movedSections.add(id)
      changes.push({ op: 'set', value: { part: 'section', id, key: 'pageId' }, to: targetPageId })
      for (const [pid, p] of Object.entries(content.pictures)) if (p.sectionId === id) moving.add(pid)
      for (const [nid, n] of Object.entries(content.notes)) if (n.sectionId === id) moving.add(nid)
    }
  }

  const moveItem = (part: Extract<BoardPart, 'picture' | 'note'>, id: string, sectionId?: string) => {
    changes.push({ op: 'set', value: { part, id, key: 'pageId' }, to: targetPageId })
    if (sectionId && !movedSections.has(sectionId)) {
      changes.push({ op: 'set', value: { part, id, key: 'sectionId' }, to: undefined })
    }
  }

  for (const id of moving) {
    const picture = content.pictures[id]
    if (picture) moveItem('picture', id, picture.sectionId)
    const note = content.notes[id]
    if (note) moveItem('note', id, note.sectionId)
  }

  for (const [cid, conn] of Object.entries(content.connectors)) {
    const fromMoved = moving.has(conn.from)
    const toMoved = moving.has(conn.to)
    if (fromMoved && toMoved) {
      changes.push({ op: 'set', value: { part: 'connector', id: cid, key: 'pageId' }, to: targetPageId })
    } else if (fromMoved || toMoved) {
      changes.push({ op: 'delete', part: 'connector', id: cid })
    }
  }

  // A comment on a moved item, and its replies, go with it.
  const threads = new Set<string>()
  for (const [cid, comment] of Object.entries(content.comments)) {
    if (comment.targetId !== undefined && moving.has(comment.targetId)) threads.add(cid)
  }
  for (const [cid, comment] of Object.entries(content.comments)) {
    if (threads.has(cid) || (comment.parentId !== undefined && threads.has(comment.parentId))) {
      changes.push({ op: 'set', value: { part: 'comment', id: cid, key: 'pageId' }, to: targetPageId })
    }
  }

  return changes
}
