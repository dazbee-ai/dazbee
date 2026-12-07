import { describe, expect, it } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import { blankBoardContent, type BoardChange, type BoardContent } from '@dazbee/schema'

import { buildAlignChanges, buildDistributeChanges, buildLockChanges } from './board-arrange.ts'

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

function applied(content: BoardContent, changes: BoardChange[]): BoardContent {
  const state = BoardState.fromRecords(content)
  state.apply(changes, 'strict')
  return state.toContent()
}

describe('buildLockChanges', () => {
  it('locks unlocked items first and unlocks only when every picked item is locked', () => {
    const content = board()
    const partial = applied(content, buildLockChanges(content, ['b']))
    expect(buildLockChanges(partial, ['b', 'n'])).toEqual([
      { op: 'set', value: { part: 'note', id: 'n', key: 'locked' }, to: true },
    ])
    const allLocked = applied(content, buildLockChanges(content, ['b', 'n', 'gone']))
    expect([allLocked.pictures.b?.locked, allLocked.notes.n?.locked]).toEqual([true, true])
    const unlocked = applied(allLocked, buildLockChanges(allLocked, ['b', 'n']))
    expect([unlocked.pictures.b?.locked, unlocked.notes.n?.locked]).toEqual([undefined, undefined])
  })
})

describe('buildAlignChanges & buildDistributeChanges', () => {
  it('aligns and distributes unlocked items (carrying section children), skips single or locked items', () => {
    const content = board()
    const top = applied(content, buildAlignChanges(content, ['s1', 'b', 'n'], 'top'))
    expect([top.sections.s1?.y, top.pictures.b?.y, top.notes.n?.y, top.pictures.a?.y]).toEqual([0, 0, 0, 80])
    expect(buildAlignChanges(content, ['b'], 'left')).toEqual([])

    content.notes.k = { x: 400, y: 600, width: 100, height: 100, order: 'a3', text: '', pageId: 'p1', locked: true }
    const dist = applied(content, buildDistributeChanges(content, ['n', 's1', 'b', 'k'], 'horizontal'))
    expect([dist.sections.s1?.x, dist.pictures.b?.x, dist.notes.n?.x, dist.notes.k?.x]).toEqual([0, 950, 1500, 400])

    if (content.notes.n) content.notes.n.locked = true
    const right = applied(content, buildAlignChanges(content, ['b', 'n'], 'right'))
    expect([right.pictures.b?.x, right.notes.n?.x]).toEqual([1400, 1500])
  })

  it('re-parents items aligned into a section with distinct orders and grows the section to fit all', () => {
    const content: BoardContent = {
      ...blankBoardContent(),
      sections: { s: { title: 'S', x: 0, y: 0, width: 300, height: 300, order: 'a0', pageId: 'p1' } },
      notes: {
        n1: { x: 100, y: 500, width: 100, height: 100, order: 'a1', text: '', pageId: 'p1' },
        n2: { x: 250, y: 600, width: 100, height: 100, order: 'a2', text: '', pageId: 'p1' },
      },
    }
    const after = applied(content, buildAlignChanges(content, ['s', 'n1', 'n2'], 'top'))
    expect([after.notes.n1?.sectionId, after.notes.n2?.sectionId]).toEqual(['s', 's'])
    expect(after.notes.n1?.order).not.toBe(after.notes.n2?.order)
    expect((after.sections.s?.x ?? 0) + (after.sections.s?.width ?? 0)).toBeGreaterThanOrEqual(350)
  })
})
