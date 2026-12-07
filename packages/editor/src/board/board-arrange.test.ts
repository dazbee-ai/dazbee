import { describe, expect, it } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import { blankBoardContent, type BoardChange, type BoardContent } from '@dazbee/schema'

import { buildAlignChanges, buildDistributeChanges, buildLockChanges } from './board-arrange.ts'

/** Section s1 at (0, 0) holding picture a; picture b and note n to its right at different heights. */
function board(): BoardContent {
  return {
    ...blankBoardContent(),
    sections: { s1: { title: 'Picnic', x: 0, y: 0, width: 600, height: 400, order: 'a0', pageId: 'p1' } },
    pictures: {
      a: { name: 'A', x: 50, y: 80, width: 200, height: 200, order: 'a0', pageId: 'p1', sectionId: 's1', assetId: 'x' },
      b: { name: 'B', x: 800, y: 50, width: 200, height: 200, order: 'a1', pageId: 'p1', assetId: 'y' },
    },
    notes: { n: { x: 1500, y: 300, width: 100, height: 100, order: 'a2', text: 'Hi', pageId: 'p1' } },
  }
}

/** `changes` applied to `content`. */
function applied(content: BoardContent, changes: BoardChange[]): BoardContent {
  const state = BoardState.fromRecords(content)
  state.apply(changes, 'strict')
  return state.toContent()
}

describe('buildLockChanges', () => {
  it('locks the picked items, and unlocks them once every one is locked', () => {
    const content = board()
    const locked = applied(content, buildLockChanges(content, ['b', 'n', 'gone']))
    expect([locked.pictures.b?.locked, locked.notes.n?.locked]).toEqual([true, true])
    const unlocked = applied(locked, buildLockChanges(locked, ['b', 'n']))
    expect([unlocked.pictures.b?.locked, unlocked.notes.n?.locked]).toEqual([undefined, undefined])
  })

  it('locks the rest when only some are locked', () => {
    const content = board()
    if (content.pictures.b) content.pictures.b.locked = true
    expect(buildLockChanges(content, ['b', 'n'])).toEqual([
      { op: 'set', value: { part: 'note', id: 'n', key: 'locked' }, to: true },
    ])
  })
})

describe('buildAlignChanges', () => {
  it('lines items up along the top of the box around them, a section carrying what it holds', () => {
    const content = board()
    const after = applied(content, buildAlignChanges(content, ['s1', 'b', 'n'], 'top'))
    expect([after.sections.s1?.y, after.pictures.b?.y, after.notes.n?.y, after.pictures.a?.y]).toEqual([0, 0, 0, 80])
  })

  it('needs two items, and leaves a locked one where it is', () => {
    const content = board()
    expect(buildAlignChanges(content, ['b'], 'left')).toEqual([])
    if (content.notes.n) content.notes.n.locked = true
    const after = applied(content, buildAlignChanges(content, ['b', 'n'], 'right'))
    expect([after.pictures.b?.x, after.notes.n?.x]).toEqual([1400, 1500])
  })
})

describe('buildDistributeChanges', () => {
  it('spreads three items with equal gaps, the first and the last staying put', () => {
    const content = board()
    const after = applied(content, buildDistributeChanges(content, ['n', 's1', 'b'], 'horizontal'))
    // Span 0 to 1600 holds 900 of items, so the two gaps are 350 each.
    expect([after.sections.s1?.x, after.pictures.b?.x, after.notes.n?.x]).toEqual([0, 950, 1500])
  })

  it('leaves a locked item out of the spacing', () => {
    const content = board()
    content.notes.k = { x: 400, y: 600, width: 100, height: 100, order: 'a3', text: '', pageId: 'p1', locked: true }
    const after = applied(content, buildDistributeChanges(content, ['n', 's1', 'b', 'k'], 'horizontal'))
    expect([after.sections.s1?.x, after.pictures.b?.x, after.notes.n?.x, after.notes.k?.x]).toEqual([0, 950, 1500, 400])
  })
})

describe('moves made in turn', () => {
  it('puts items aligned into a section under it, each with an order of its own, the section grown for all of them', () => {
    const content: BoardContent = {
      ...blankBoardContent(),
      sections: { s: { title: 'S', x: 0, y: 0, width: 300, height: 300, order: 'a0', pageId: 'p1' } },
      notes: {
        n1: { x: 100, y: 500, width: 100, height: 100, order: 'a1', text: '', pageId: 'p1' },
        n2: { x: 250, y: 600, width: 100, height: 100, order: 'a2', text: '', pageId: 'p1' },
      },
    }
    // The bottom notes rise to the section's top, inside it, and the second sticks out past its right edge.
    const after = applied(content, buildAlignChanges(content, ['s', 'n1', 'n2'], 'top'))
    expect([after.notes.n1?.sectionId, after.notes.n2?.sectionId]).toEqual(['s', 's'])
    expect(after.notes.n1?.order).not.toBe(after.notes.n2?.order)
    const s = after.sections.s
    expect(s && s.x + s.width).toBeGreaterThanOrEqual(350)
  })
})
