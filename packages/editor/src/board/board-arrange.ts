// How picked Board items sit: lined up along an edge or a middle, spread with equal gaps, and
// locked or unlocked.
import { type BoardChange, type BoardContent, boxAround, type Rect } from '@dazbee/schema'

import { buildMoveChanges } from './board-moves.ts'

/** Where Align lines the picked items up: an edge, or the middle, of the box around them. */
export type BoardAlign = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom'

/**
 * Builds the changes locking the picked pictures, notes, sections and connectors, or unlocking them
 * when every one is locked already.
 */
export function buildLockChanges(content: BoardContent, selectedIds: readonly string[]): BoardChange[] {
  const picked = selectedIds.flatMap((id) => {
    for (const part of ['picture', 'note', 'section', 'connector'] as const) {
      const record = content[`${part}s`][id]
      if (record) return [{ part, id, locked: record.locked === true }]
    }
    return []
  })
  const to = picked.every((item) => item.locked) ? undefined : true
  return picked
    .filter((item) => (to === true) !== item.locked)
    .map(({ part, id }) => ({ op: 'set', value: { part, id, key: 'locked' }, to }))
}

/**
 * Builds the changes lining the picked items up along `edge` of the box around them; two or more
 * are needed. A section carries what it holds; a locked item stays put, and an item inside a picked
 * section moves with it.
 */
export function buildAlignChanges(
  content: BoardContent,
  selectedIds: readonly string[],
  edge: BoardAlign,
): BoardChange[] {
  const items = arranged(content, selectedIds)
  const box = boxAround(items.map((item) => item.rect))
  if (items.length < 2 || !box) return []
  return items.flatMap(({ id, rect }) => {
    const dx =
      edge === 'left'
        ? box.x - rect.x
        : edge === 'right'
          ? box.x + box.width - (rect.x + rect.width)
          : edge === 'centre'
            ? Math.round(box.x + box.width / 2 - (rect.x + rect.width / 2))
            : 0
    const dy =
      edge === 'top'
        ? box.y - rect.y
        : edge === 'bottom'
          ? box.y + box.height - (rect.y + rect.height)
          : edge === 'middle'
            ? Math.round(box.y + box.height / 2 - (rect.y + rect.height / 2))
            : 0
    return dx === 0 && dy === 0 ? [] : buildMoveChanges(content, [id], dx, dy)
  })
}

/**
 * Builds the changes spreading the picked items along `axis` with equal gaps between them, the
 * first and the last staying put; three or more are needed. They move as Align's do.
 */
export function buildDistributeChanges(
  content: BoardContent,
  selectedIds: readonly string[],
  axis: 'horizontal' | 'vertical',
): BoardChange[] {
  const along = axis === 'horizontal' ? ({ at: 'x', size: 'width' } as const) : ({ at: 'y', size: 'height' } as const)
  const items = arranged(content, selectedIds).sort((a, b) => a.rect[along.at] - b.rect[along.at])
  const first = items[0]
  const last = items.at(-1)
  if (items.length < 3 || !first || !last) return []
  const span = last.rect[along.at] + last.rect[along.size] - first.rect[along.at]
  const gap = (span - items.reduce((sum, item) => sum + item.rect[along.size], 0)) / (items.length - 1)
  let next = first.rect[along.at]
  return items.flatMap(({ id, rect }) => {
    const by = Math.round(next) - rect[along.at]
    next += rect[along.size] + gap
    if (by === 0) return []
    return buildMoveChanges(content, [id], axis === 'horizontal' ? by : 0, axis === 'vertical' ? by : 0)
  })
}

/** The picked pictures, notes and sections that move on their own, each with its box: not one inside a picked section. */
function arranged(content: BoardContent, selectedIds: readonly string[]): { id: string; rect: Rect }[] {
  const picked = new Set(selectedIds)
  return selectedIds.flatMap((id): { id: string; rect: Rect }[] => {
    const section = content.sections[id]
    if (section) return [{ id, rect: section }]
    const item = content.pictures[id] ?? content.notes[id]
    if (!item || (item.sectionId !== undefined && picked.has(item.sectionId))) return []
    return [{ id, rect: item }]
  })
}
