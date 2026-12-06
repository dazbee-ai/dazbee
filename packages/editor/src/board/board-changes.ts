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
} from '@dazbee/schema'

import { itemsOnPage, pageOfItem } from './board-layout.ts'

/** Expands selected ids (expanding any selected section into its child takes/refs/notes) for dragging. */
export function movableTargets(
  content: BoardContent,
  selectedIds: readonly string[],
): { part: 'take' | 'ref' | 'note'; id: string; x: number; y: number }[] {
  const ids = new Set<string>(selectedIds)
  for (const id of selectedIds) {
    if (content.sections[id]) {
      for (const [tid, take] of Object.entries(content.takes)) {
        if (take.sectionId === id) ids.add(tid)
      }
      for (const [rid, ref] of Object.entries(content.refs)) {
        if (ref.sectionId === id) ids.add(rid)
      }
      for (const [nid, note] of Object.entries(content.notes)) {
        if (note.sectionId === id) ids.add(nid)
      }
    }
  }
  const result: { part: 'take' | 'ref' | 'note'; id: string; x: number; y: number }[] = []
  for (const id of ids) {
    const take = content.takes[id]
    if (take) {
      result.push({ part: 'take', id, x: take.x, y: take.y })
      continue
    }
    const ref = content.refs[id]
    if (ref) {
      result.push({ part: 'ref', id, x: ref.x, y: ref.y })
      continue
    }
    const note = content.notes[id]
    if (note) {
      result.push({ part: 'note', id, x: note.x, y: note.y })
    }
  }
  return result
}

/** Builds atomic `set` changes moving all movable selected items by `(dx, dy)`. */
export function buildMoveChanges(
  content: BoardContent,
  selectedIds: readonly string[],
  dx: number,
  dy: number,
): BoardChange[] {
  if (dx === 0 && dy === 0) return []
  const changes: BoardChange[] = []
  for (const item of movableTargets(content, selectedIds)) {
    changes.push(
      { op: 'set', value: { part: item.part, id: item.id, key: 'x' }, to: Math.round(item.x + dx) },
      { op: 'set', value: { part: item.part, id: item.id, key: 'y' }, to: Math.round(item.y + dy) },
    )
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

/** Deletes selected items (takes, refs, notes, sections, comments, connectors) plus dangling connectors/replies. */
/**
 * Stars the picked takes, or takes the star off them all when every one already has it: one press
 * of Star leaves the picked takes alike. Picked items that are not takes are left as they are.
 */
export function buildStarChanges(content: BoardContent, selectedIds: readonly string[]): BoardChange[] {
  const takeIds = selectedIds.filter((id) => content.takes[id])
  const star = takeIds.some((id) => !content.takes[id]?.starred)
  return takeIds
    .filter((id) => Boolean(content.takes[id]?.starred) !== star)
    .map((id): BoardChange => ({ op: 'set', value: { part: 'take', id, key: 'starred' }, to: star ? true : undefined }))
}

export function buildDeleteChanges(content: BoardContent, selectedIds: readonly string[]): BoardChange[] {
  const removing = new Set(selectedIds)
  const changes: BoardChange[] = []

  for (const id of selectedIds) {
    if (content.takes[id]) changes.push({ op: 'delete', part: 'take', id })
    else if (content.refs[id]) changes.push({ op: 'delete', part: 'ref', id })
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
      for (const [tid, take] of Object.entries(content.takes)) {
        if (take.sectionId === id && !removing.has(tid)) {
          changes.push({ op: 'set', value: { part: 'take', id: tid, key: 'sectionId' }, to: undefined })
        }
      }
      for (const [rid, ref] of Object.entries(content.refs)) {
        if (ref.sectionId === id && !removing.has(rid)) {
          changes.push({ op: 'set', value: { part: 'ref', id: rid, key: 'sectionId' }, to: undefined })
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

/** Builds atomic changes to create a new Board section and optionally group selected takes/refs/notes into it. */
export function buildCreateSectionChanges(
  content: BoardContent,
  pageId: BoardPageId,
  sectionId: string,
  title: string,
  selectedIds: readonly string[],
): BoardChange[] {
  const trimmed = title.trim()
  if (!trimmed) return []
  const changes: BoardChange[] = [
    {
      op: 'create',
      part: 'section',
      id: sectionId,
      record: { title: trimmed, order: nextBoardOrder(content.sections), pageId },
    },
  ]
  const fallback = defaultBoardPageId(content)
  for (const id of selectedIds) {
    const take = content.takes[id]
    if (take && pageOfItem(take.pageId, fallback) === pageId) {
      changes.push({ op: 'set', value: { part: 'take', id, key: 'sectionId' }, to: sectionId })
      continue
    }
    const ref = content.refs[id]
    if (ref && pageOfItem(ref.pageId, fallback) === pageId) {
      changes.push({ op: 'set', value: { part: 'ref', id, key: 'sectionId' }, to: sectionId })
      continue
    }
    const note = content.notes[id]
    if (note && pageOfItem(note.pageId, fallback) === pageId) {
      changes.push({ op: 'set', value: { part: 'note', id, key: 'sectionId' }, to: sectionId })
    }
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
  stamp('take', content.takes)
  stamp('ref', content.refs)
  stamp('note', content.notes)
  stamp('connector', content.connectors)
  stamp('comment', content.comments)
  return changes
}

/** Builds atomic changes to duplicate a page and every item living on it with fresh ids. */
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

  for (const [id, sec] of page.sections) {
    const copyId = nextId()
    idMap.set(id, copyId)
    changes.push({ op: 'create', part: 'section', id: copyId, record: { ...sec, pageId: newPageId } })
  }
  for (const [id, take] of page.takes) {
    const copyId = nextId()
    idMap.set(id, copyId)
    const sectionId = take.sectionId ? idMap.get(take.sectionId) : undefined
    changes.push({
      op: 'create',
      part: 'take',
      id: copyId,
      record: { ...take, pageId: newPageId, ...(sectionId ? { sectionId } : { sectionId: undefined }) },
    })
  }
  for (const [id, ref] of page.refs) {
    const copyId = nextId()
    idMap.set(id, copyId)
    const sectionId = ref.sectionId ? idMap.get(ref.sectionId) : undefined
    changes.push({
      op: 'create',
      part: 'ref',
      id: copyId,
      record: { ...ref, pageId: newPageId, ...(sectionId ? { sectionId } : { sectionId: undefined }) },
    })
  }
  for (const [id, note] of page.notes) {
    const copyId = nextId()
    idMap.set(id, copyId)
    const sectionId = note.sectionId ? idMap.get(note.sectionId) : undefined
    changes.push({
      op: 'create',
      part: 'note',
      id: copyId,
      record: { ...note, pageId: newPageId, ...(sectionId ? { sectionId } : { sectionId: undefined }) },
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
  for (const [id, comment] of page.comments) {
    if (comment.parentId) continue
    const copyId = nextId()
    idMap.set(id, copyId)
    changes.push({
      op: 'create',
      part: 'comment',
      id: copyId,
      record: {
        ...comment,
        pageId: newPageId,
        ...(comment.targetId && idMap.has(comment.targetId) ? { targetId: idMap.get(comment.targetId) } : {}),
      },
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
  for (const [id] of page.refs) changes.push({ op: 'delete', part: 'ref', id })
  for (const [id] of page.takes) changes.push({ op: 'delete', part: 'take', id })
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
      for (const [tid, t] of Object.entries(content.takes)) if (t.sectionId === id) moving.add(tid)
      for (const [rid, r] of Object.entries(content.refs)) if (r.sectionId === id) moving.add(rid)
      for (const [nid, n] of Object.entries(content.notes)) if (n.sectionId === id) moving.add(nid)
    }
  }

  const moveItem = (part: Extract<BoardPart, 'take' | 'ref' | 'note'>, id: string, sectionId?: string) => {
    changes.push({ op: 'set', value: { part, id, key: 'pageId' }, to: targetPageId })
    if (sectionId && !movedSections.has(sectionId)) {
      changes.push({ op: 'set', value: { part, id, key: 'sectionId' }, to: undefined })
    }
  }

  for (const id of moving) {
    const take = content.takes[id]
    if (take) moveItem('take', id, take.sectionId)
    const ref = content.refs[id]
    if (ref) moveItem('ref', id, ref.sectionId)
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

  return changes
}
