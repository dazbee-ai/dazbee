import { describe, expect, it } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import { blankBoardContent, type BoardChange, type BoardContent, type BoardNote } from '@dazbee/schema'

import { buildConnectorChanges, buildNoteChanges, NEW_SWATCH_INK, newLinkRecord, newNoteRecord } from './board-notes.ts'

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

describe('newNoteRecord', () => {
  it('makes a sticky note by its author, an empty text item, or a square swatch, centred where it is made', () => {
    expect(newNoteRecord('note', { x: 0, y: 0 }, 1, 'Ravi')).toEqual({
      x: -110,
      y: -62,
      width: 220,
      height: 124,
      text: '',
      author: 'Ravi',
    })
    expect(newNoteRecord('text', { x: 0, y: 0 }, 1, 'Ravi')).toMatchObject({ kind: 'text', width: 180, scale: 1 })
    expect(newNoteRecord('text', { x: 0, y: 0 }, 1, 'Ravi')).not.toHaveProperty('author')
    expect(newNoteRecord('swatch', { x: 100, y: 100 }, 0.5, 'Ravi')).toEqual({
      x: 28,
      y: 28,
      width: 144,
      height: 144,
      text: '',
      kind: 'swatch',
      ink: NEW_SWATCH_INK,
    })
  })
})

describe('newLinkRecord', () => {
  const card = { url: 'https://a.test/', title: 'A page', site: 'A site', assetId: 'asset-1' }

  it('makes a link card 250 wide on screen at its top-left, its height fitted, and keeps its page', () => {
    expect(newLinkRecord(card, { x: 10.4, y: 20.6 }, 0.5, () => 230)).toEqual({
      x: 10,
      y: 21,
      width: 500,
      height: 230,
      text: 'A page',
      kind: 'link',
      url: 'https://a.test/',
      site: 'A site',
      assetId: 'asset-1',
    })
  })

  it('leaves out a picture it has none of, and starts at a card shape until its fonts are here', () => {
    const record = newLinkRecord({ ...card, assetId: null }, { x: 0, y: 0 }, 1, () => null)
    expect(record).not.toHaveProperty('assetId')
    expect(record.height).toBe(188)
  })
})

describe('buildConnectorChanges', () => {
  const withConnector = (locked = false): BoardContent => ({
    ...board(),
    connectors: { c: { from: 'n', to: 'm', order: 'a0', label: 'old', ...(locked ? { locked: true as const } : {}) } },
  })

  it('sets what changed, clearing a value left undefined, and nothing for a locked connector', () => {
    expect(buildConnectorChanges(withConnector(), 'c', { colour: 'blue', startArrow: true, label: undefined })).toEqual(
      [
        { op: 'set', value: { part: 'connector', id: 'c', key: 'colour' }, to: 'blue' },
        { op: 'set', value: { part: 'connector', id: 'c', key: 'startArrow' }, to: true },
        { op: 'set', value: { part: 'connector', id: 'c', key: 'label' }, to: undefined },
      ],
    )
    expect(buildConnectorChanges(withConnector(), 'c', { label: 'old' })).toEqual([])
    expect(buildConnectorChanges(withConnector(true), 'c', { colour: 'blue' })).toEqual([])
  })
})
