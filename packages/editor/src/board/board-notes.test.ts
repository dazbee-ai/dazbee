import { describe, expect, it } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import { blankBoardContent, type BoardChange, type BoardContent, type BoardNote } from '@dazbee/schema'

import { buildNoteChanges } from './board-notes.ts'

/** Note n on page p1. */
function board(): BoardContent {
  return {
    ...blankBoardContent(),
    notes: { n: { x: 0, y: 0, width: 220, height: 180, order: 'a0', text: 'Hi', author: 'Ravi', pageId: 'p1' } },
  }
}

/** `changes` applied to `content`. */
function applied(content: BoardContent, changes: BoardChange[]): BoardContent {
  const state = BoardState.fromRecords(content)
  state.apply(changes, 'strict')
  return state.toContent()
}

describe('buildNoteChanges', () => {
  it('sets the note’s settings with the height that fits them, in one change set', () => {
    const content = board()
    const fit = (note: BoardNote) => (note.size === 'large' ? 260 : 180)
    const after = applied(content, buildNoteChanges(content, 'n', { size: 'large', colour: 'pink' }, fit))
    expect(after.notes.n).toMatchObject({ size: 'large', colour: 'pink', height: 260 })
  })

  it('clears a field set to undefined, and keeps the height while the fonts load', () => {
    const content = board()
    if (content.notes.n) content.notes.n.authorHidden = true
    const after = applied(
      content,
      buildNoteChanges(content, 'n', { authorHidden: undefined }, () => null),
    )
    expect(after.notes.n?.authorHidden).toBeUndefined()
    expect(after.notes.n?.height).toBe(180)
  })

  it("sets a text item's marks, style and colour with the height that fits them", () => {
    const content = board()
    if (content.notes.n) content.notes.n.kind = 'text'
    const fit = (note: BoardNote) => (note.textStyle === 'heading' ? 44 : 18)
    const patch = { textStyle: 'heading', ink: '#C8553D', bold: true, list: true, align: 'end' } as const
    const after = applied(content, buildNoteChanges(content, 'n', patch, fit))
    expect(after.notes.n).toMatchObject({ ...patch, kind: 'text', height: 44 })
    const cleared = applied(after, buildNoteChanges(after, 'n', { bold: undefined, align: undefined }, fit))
    expect(cleared.notes.n?.bold).toBeUndefined()
    expect(cleared.notes.n?.align).toBeUndefined()
  })

  it('changes nothing when nothing differs', () => {
    expect(buildNoteChanges(board(), 'n', { text: 'Hi' }, () => 400)).toEqual([])
    expect(buildNoteChanges(board(), 'gone', { text: 'x' }, () => 400)).toEqual([])
  })
})
