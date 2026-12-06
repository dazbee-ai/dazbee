// Copy, cut and paste of Board items: what a copy puts on the clipboard, and the changes a paste
// makes from it, on the same Board or another.
import { boardOrderBetween } from '@dazbee/doc/board-sync'
import {
  type BoardChange,
  type BoardClipboard,
  type BoardContent,
  type BoardPageId,
  boxAround,
  byCodeUnits,
  type Point,
  type Rect,
} from '@dazbee/schema'

import { nextBoardOrder, nextStackOrder } from './board-changes.ts'
import { sectionHolding } from './board-layout.ts'

/** Where a paste goes, and where its items came from. */
export interface PasteTarget {
  brandId: string
  boardId: string
  pageId: BoardPageId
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
 * lands in the section its centre falls in. Pictures pasted into another brand's Board are left out,
 * since its pictures are that brand's, and so are the connectors to them. Gives the changes and the
 * pasted items' ids, connectors aside.
 */
export function buildPasteChanges(
  content: BoardContent,
  clip: BoardClipboard,
  target: PasteTarget,
): { changes: BoardChange[]; ids: string[] } {
  const pictures = clip.brandId === target.brandId ? Object.entries(clip.pictures) : []
  const sections = Object.entries(clip.sections).sort(([, a], [, b]) => byCodeUnits(a.order, b.order))
  const items = [
    ...pictures.map(([id, record]) => ({ part: 'picture' as const, id, record })),
    ...Object.entries(clip.notes).map(([id, record]) => ({ part: 'note' as const, id, record })),
  ].sort((a, b) => byCodeUnits(a.record.order, b.record.order))
  const all: Rect[] = [...sections.map(([, s]) => s), ...items.map((item) => item.record)]
  const box = boxAround(all)
  if (!box) return { changes: [], ids: [] }
  const here = clip.boardId === target.boardId && clip.pageId === target.pageId
  const dx = here ? PASTE_OFFSET : Math.round(target.centre.x - (box.x + box.width / 2))
  const dy = here ? PASTE_OFFSET : Math.round(target.centre.y - (box.y + box.height / 2))
  const fresh = new Map<string, string>()
  const changes: BoardChange[] = []
  const pageId = target.pageId

  // Pasted sections are on the page already as the items land, so an item may land in one.
  const landing = { ...content, sections: { ...content.sections } }
  let sectionOrder: string | null = null
  for (const [oldId, section] of sections) {
    const id = target.nextId()
    fresh.set(oldId, id)
    sectionOrder = sectionOrder === null ? nextBoardOrder(content.sections) : boardOrderBetween(sectionOrder, null)
    const record = { ...section, x: section.x + dx, y: section.y + dy, order: sectionOrder, pageId }
    landing.sections[id] = record
    changes.push({ op: 'create', part: 'section', id, record })
  }

  let top: string | null = null
  for (const item of items) {
    const id = target.nextId()
    fresh.set(item.id, id)
    top = top === null ? nextStackOrder(content) : boardOrderBetween(top, null)
    const at = { x: item.record.x + dx, y: item.record.y + dy, width: item.record.width, height: item.record.height }
    const kept = item.record.sectionId !== undefined ? fresh.get(item.record.sectionId) : undefined
    const sectionId = kept ?? sectionHolding(landing, pageId, at) ?? undefined
    const record = { ...item.record, ...at, order: top, pageId }
    if (sectionId) record.sectionId = sectionId
    else delete record.sectionId
    changes.push(
      item.part === 'picture'
        ? { op: 'create', part: 'picture', id, record: record as BoardContent['pictures'][string] }
        : { op: 'create', part: 'note', id, record: record as BoardContent['notes'][string] },
    )
  }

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
  return { changes, ids }
}
