// How picked Board items sit: lined up along an edge or a middle, spread with equal gaps, and
// locked or unlocked.
import { BoardState } from '@dazbee/doc/board-sync'
import { type BoardChange, type BoardContent, boxAround, type Rect } from '@dazbee/schema'

import { buildMoveChanges } from './board-moves.ts'

/** Where Align lines the picked items up: an edge, or the middle, of the box around them. */
export type BoardAlign = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom'

/** A picked item as Align and Distribute move it. */
interface Arranged {
  id: string
  rect: Rect
  locked: boolean
}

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
  const moves = items.map(({ id, rect }) => {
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
    return { id, dx, dy }
  })
  return movedInTurn(content, moves)
}

/**
 * Builds the changes spreading the picked items along `axis` with equal gaps between them, the
 * first and the last staying put; three or more unlocked ones are needed. They move as Align's do;
 * a locked item is left out of the spacing.
 */
export function buildDistributeChanges(
  content: BoardContent,
  selectedIds: readonly string[],
  axis: 'horizontal' | 'vertical',
): BoardChange[] {
  const along = axis === 'horizontal' ? ({ at: 'x', size: 'width' } as const) : ({ at: 'y', size: 'height' } as const)
  const items = arranged(content, selectedIds)
    .filter((item) => !item.locked)
    .sort((a, b) => a.rect[along.at] - b.rect[along.at])
  const first = items[0]
  const last = items.at(-1)
  if (items.length < 3 || !first || !last) return []
  const span = last.rect[along.at] + last.rect[along.size] - first.rect[along.at]
  const gap = (span - items.reduce((sum, item) => sum + item.rect[along.size], 0)) / (items.length - 1)
  let next = first.rect[along.at]
  const moves = items.map(({ id, rect }) => {
    const by = Math.round(next) - rect[along.at]
    next += rect[along.size] + gap
    return { id, dx: axis === 'horizontal' ? by : 0, dy: axis === 'vertical' ? by : 0 }
  })
  return movedInTurn(content, moves)
}

/**
 * One change set making each move in turn, sections first, each worked out over the board as the
 * moves before it left it: an item lands in a section where that section now is, items joining
 * sections get orders of their own, and a section grows to hold every item that lands in it.
 */
export function movedInTurn(
  content: BoardContent,
  moves: readonly { id: string; dx: number; dy: number }[],
): BoardChange[] {
  const ordered = [...moves].sort((a, b) => Number(!content.sections[a.id]) - Number(!content.sections[b.id]))
  const state = BoardState.fromRecords(content)
  const changes: BoardChange[] = []
  for (const { id, dx, dy } of ordered) {
    const made = buildMoveChanges(state.toContent(), [id], dx, dy)
    if (made.length === 0) continue
    state.apply(made, 'lenient')
    changes.push(...made)
  }
  return changes
}

/**
 * The picked pictures, notes and sections that move on their own, each with its box and whether it
 * is locked: not one inside a picked section.
 */
function arranged(content: BoardContent, selectedIds: readonly string[]): Arranged[] {
  const picked = new Set(selectedIds)
  return selectedIds.flatMap((id): Arranged[] => {
    const section = content.sections[id]
    if (section) return [{ id, rect: section, locked: section.locked === true }]
    const item = content.pictures[id] ?? content.notes[id]
    if (!item || (item.sectionId !== undefined && picked.has(item.sectionId))) return []
    return [{ id, rect: item, locked: item.locked === true }]
  })
}
