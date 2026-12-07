// Copy, cut and paste of Board items: what a copy puts on the clipboard, and the changes a paste
// makes from it, on the same Board or another.
import { boardOrderBetween } from '@dazbee/doc/board-sync'
import {
  type BoardChange,
  type BoardClipboard,
  type BoardContent,
  type BoardNote,
  type BoardPageId,
  boxAround,
  byCodeUnits,
  type Point,
  type Rect,
} from '@dazbee/schema'

import { buildDeleteChanges, nextBoardOrder, nextStackOrder } from './board-changes.ts'
import { itemsOnPage, sectionAt, sectionBoxes } from './board-layout.ts'
import { growSections } from './board-moves.ts'
import { linkPictureHeight } from './board-text.ts'

/** Where a paste goes, and who pastes it. */
export interface PasteTarget {
  boardId: string
  pageId: BoardPageId
  /** The assets the Board's brand owns that the paste may show: a picture of any other is left out. */
  assets: ReadonlySet<string>
  /** The person pasting, whom pasted notes name as their author. */
  author: string
  /** Where a paste from elsewhere centres what it pastes, in board pixels: the middle of the view. */
  centre: Point
  nextId: () => string
}

/** How far a paste onto the page it was copied from puts the copies from what they copy, in board pixels, right and down. */
export const PASTE_OFFSET = 24

/**
 * What copying the picked items puts on the clipboard: each picked section, picture and note, what
 * a picked section holds, and the connectors with both ends among them. A copied AI picture is a
 * plain picture of its current version; one still waiting is left out. Null with nothing to copy.
 */
export function boardClipboardOf(
  content: BoardContent,
  selectedIds: readonly string[],
  from: { brandId: string; boardId: string; pageId: BoardPageId },
): BoardClipboard | null {
  const picked = new Set(selectedIds)
  const sections = Object.fromEntries(Object.entries(content.sections).filter(([id]) => picked.has(id)))
  const taken = (id: string, sectionId: string | undefined) =>
    picked.has(id) || (sectionId !== undefined && sections[sectionId] !== undefined)
  const pictures: BoardClipboard['pictures'] = {}
  for (const [id, picture] of Object.entries(content.pictures)) {
    if (!taken(id, picture.sectionId) || !picture.assetId) continue
    const plain = { ...picture }
    delete plain.ai
    pictures[id] = plain
  }
  const notes = Object.fromEntries(Object.entries(content.notes).filter(([id, note]) => taken(id, note.sectionId)))
  const copied = new Set([...Object.keys(sections), ...Object.keys(pictures), ...Object.keys(notes)])
  if (copied.size === 0) return null
  const connectors = Object.fromEntries(
    Object.entries(content.connectors).filter(([, c]) => copied.has(c.from) && copied.has(c.to)),
  )
  return { kind: 'dazbee.board', ...from, sections, pictures, notes, connectors }
}

/** The plain text a copy also puts on the clipboard: its notes' texts, a blank line apart. */
export function boardClipboardText(clip: BoardClipboard): string {
  return Object.values(clip.notes)
    .sort((a, b) => byCodeUnits(a.order, b.order))
    .map((note) => note.text)
    .filter((text) => text.trim() !== '')
    .join('\n\n')
}

/**
 * Builds the changes pasting `clip` onto a page, with fresh ids, on top of what is there: onto the
 * page it was copied from, `PASTE_OFFSET` right and down of the copied items; elsewhere, centred on
 * `target.centre`. Pasted items keep their stacking and the sections they were copied in; another
 * lands in the section its centre falls in. A picture is pasted only when its asset is one of
 * `target.assets`, as a plain picture, and a note names the person pasting; the connectors to a
 * picture left out are left out too. Gives the changes, the pasted items' ids, connectors aside, and
 * how many pictures were left out.
 */
/** A link card whose page picture is one of `assets`, else without its picture, its height kept fitting. */
function withOwnedPicture(note: BoardNote, assets: ReadonlySet<string>): BoardNote {
  if (!note.assetId || assets.has(note.assetId)) return note
  const plain = { ...note, height: Math.max(1, note.height - linkPictureHeight(note)) }
  delete plain.assetId
  return plain
}

export function buildPasteChanges(
  content: BoardContent,
  clip: BoardClipboard,
  target: PasteTarget,
): { changes: BoardChange[]; ids: string[]; left: number } {
  const pictures = Object.entries(clip.pictures).flatMap(([id, picture]) => {
    if (!picture.assetId || !target.assets.has(picture.assetId)) return []
    const plain = { ...picture }
    delete plain.ai
    return [[id, plain] as const]
  })
  const left = Object.keys(clip.pictures).length - pictures.length
  const sections = Object.entries(clip.sections).sort(([, a], [, b]) => byCodeUnits(a.order, b.order))
  const items = [
    ...pictures.map(([id, record]) => ({ part: 'picture' as const, id, record })),
    ...Object.entries(clip.notes).map(([id, note]) => ({
      part: 'note' as const,
      id,
      record: note.kind ? withOwnedPicture(note, target.assets) : { ...note, author: target.author.slice(0, 120) },
    })),
  ].sort((a, b) => byCodeUnits(a.record.order, b.record.order))
  const all: Rect[] = [...sections.map(([, s]) => s), ...items.map((item) => item.record)]
  const box = boxAround(all)
  if (!box) return { changes: [], ids: [], left }
  const here = clip.boardId === target.boardId && clip.pageId === target.pageId
  const dx = here ? PASTE_OFFSET : Math.round(target.centre.x - (box.x + box.width / 2))
  const dy = here ? PASTE_OFFSET : Math.round(target.centre.y - (box.y + box.height / 2))
  const fresh = new Map<string, string>()
  const changes: BoardChange[] = []
  const pageId = target.pageId

  // Pasted sections are on the page already as the items land, so an item may land in one.
  const boxes = sectionBoxes(itemsOnPage(content, pageId))
  const pastedSections = new Set<string>()
  let sectionOrder: string | null = null
  for (const [oldId, section] of sections) {
    const id = target.nextId()
    fresh.set(oldId, id)
    pastedSections.add(id)
    sectionOrder = sectionOrder === null ? nextBoardOrder(content.sections) : boardOrderBetween(sectionOrder, null)
    const record = { ...section, x: section.x + dx, y: section.y + dy, order: sectionOrder, pageId }
    boxes.push({
      id,
      section: record,
      rect: { x: record.x, y: record.y, width: record.width, height: record.height },
      childIds: [],
    })
    changes.push({ op: 'create', part: 'section', id, record })
  }

  let top: string | null = null
  const landed = new Map<string, Rect[]>()
  for (const item of items) {
    const id = target.nextId()
    fresh.set(item.id, id)
    top = top === null ? nextStackOrder(content) : boardOrderBetween(top, null)
    const at = { x: item.record.x + dx, y: item.record.y + dy, width: item.record.width, height: item.record.height }
    const kept = item.record.sectionId !== undefined ? fresh.get(item.record.sectionId) : undefined
    const landedInto = kept === undefined ? (sectionAt(boxes, at) ?? undefined) : undefined
    const sectionId = kept ?? landedInto
    if (landedInto && !pastedSections.has(landedInto)) {
      landed.set(landedInto, [...(landed.get(landedInto) ?? []), at])
    }
    const record = { ...item.record, ...at, order: top, pageId }
    if (sectionId) record.sectionId = sectionId
    else delete record.sectionId
    changes.push(
      item.part === 'picture'
        ? { op: 'create', part: 'picture', id, record: record as BoardContent['pictures'][string] }
        : { op: 'create', part: 'note', id, record: record as BoardContent['notes'][string] },
    )
  }
  changes.push(...growSections(content, landed))

  const ids = [...fresh.values()]
  let joinOrder: string | null = null
  for (const connector of Object.values(clip.connectors)) {
    const from = fresh.get(connector.from)
    const to = fresh.get(connector.to)
    if (!from || !to) continue
    joinOrder = joinOrder === null ? nextBoardOrder(content.connectors) : boardOrderBetween(joinOrder, null)
    changes.push({
      op: 'create',
      part: 'connector',
      id: target.nextId(),
      record: { ...connector, from, to, order: joinOrder, pageId },
    })
  }
  return { changes, ids, left }
}

/**
 * Builds the changes a cut makes once its items are on the clipboard: it deletes exactly what the copy
 * carried, a section with what it holds, as Delete deletes them; a comment pinned on one stays where
 * its pin was.
 */
export function buildCutChanges(content: BoardContent, clip: BoardClipboard): BoardChange[] {
  const ids = [clip.sections, clip.pictures, clip.notes, clip.connectors].flatMap((part) => Object.keys(part))
  return buildDeleteChanges(content, ids)
}
