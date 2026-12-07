import { describe, expect, it } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import { blankBoardContent, type BoardChange, type BoardContent, type BoardNote } from '@dazbee/schema'

import { buildConnectorChanges, buildNoteChanges, NEW_SWATCH_INK, newLinkRecord, newNoteRecord } from './board-notes.ts'

function board(): BoardContent {
  return {
    ...blankBoardContent(),
    notes: { n: { x: 0, y: 0, width: 220, height: 180, order: 'a0', text: 'Hi', author: 'Ravi', pageId: 'p1' } },
  }
}

function applied(content: BoardContent, changes: BoardChange[]): BoardContent {
  const state = BoardState.fromRecords(content)
  state.apply(changes, 'strict')
  return state.toContent()
}

describe('buildNoteChanges', () => {
  it('applies sticky and text-item patches with fitted height, clears undefined fields, and skips no-ops', () => {
    const content = board()
    const fit = (note: BoardNote) => (note.size === 'large' ? 260 : note.textStyle === 'heading' ? 44 : 180)
    const styled = applied(
      content,
      buildNoteChanges(content, 'n', { size: 'large', colour: 'pink', authorHidden: true }, fit),
    )
    expect(styled.notes.n).toMatchObject({ size: 'large', colour: 'pink', height: 260, authorHidden: true })

    const cleared = applied(
      styled,
      buildNoteChanges(styled, 'n', { authorHidden: undefined }, () => null),
    )
    expect(cleared.notes.n?.authorHidden).toBeUndefined()
    expect(cleared.notes.n?.height).toBe(260)

    if (content.notes.n) content.notes.n.kind = 'text'
    const patch = { textStyle: 'heading', ink: '#C8553D', bold: true, list: true, align: 'end' } as const
    const textAfter = applied(content, buildNoteChanges(content, 'n', patch, fit))
    expect(textAfter.notes.n).toMatchObject({ ...patch, kind: 'text', height: 44 })
    expect(applied(textAfter, buildNoteChanges(textAfter, 'n', { bold: undefined }, fit)).notes.n?.bold).toBeUndefined()

    expect(buildNoteChanges(board(), 'n', { text: 'Hi' }, () => 400)).toEqual([])
    expect(buildNoteChanges(board(), 'gone', { text: 'x' }, () => 400)).toEqual([])
    const locked = board()
    if (locked.notes.n) locked.notes.n.locked = true
    expect(buildNoteChanges(locked, 'n', { text: 'Changed' }, () => 400)).toEqual([])
  })
})

describe('newNoteRecord & newLinkRecord', () => {
  it('builds centred sticky, text, and swatch records, and top-left fitted link cards', () => {
    expect(newNoteRecord('note', { x: 0, y: 0 }, 1, 'Ravi')).toEqual({
      x: -110,
      y: -62,
      width: 220,
      height: 124,
      text: '',
      author: 'Ravi',
    })
    const textRec = newNoteRecord('text', { x: 0, y: 0 }, 1, 'Ravi')
    expect(textRec).toMatchObject({ kind: 'text', width: 180, scale: 1 })
    expect(textRec).not.toHaveProperty('author')
    expect(newNoteRecord('swatch', { x: 100, y: 100 }, 0.5, 'Ravi')).toEqual({
      x: 28,
      y: 28,
      width: 144,
      height: 144,
      text: '',
      kind: 'swatch',
      ink: NEW_SWATCH_INK,
    })

    const card = { url: 'https://a.test/', title: 'A page', site: 'A site', assetId: 'asset-1' }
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
    const bare = newLinkRecord({ ...card, assetId: null }, { x: 0, y: 0 }, 1, () => null)
    expect(bare).not.toHaveProperty('assetId')
    expect(bare.height).toBe(188)
  })
})

describe('buildConnectorChanges', () => {
  it('sets changed fields, clears undefined ones, and skips unchanged or locked connectors', () => {
    const withConn = (locked = false): BoardContent => ({
      ...board(),
      connectors: {
        c: { from: 'n', to: 'm', order: 'a0', label: 'old', ...(locked ? { locked: true as const } : {}) },
      },
    })
    expect(buildConnectorChanges(withConn(), 'c', { colour: 'blue', startArrow: true, label: undefined })).toEqual([
      { op: 'set', value: { part: 'connector', id: 'c', key: 'colour' }, to: 'blue' },
      { op: 'set', value: { part: 'connector', id: 'c', key: 'startArrow' }, to: true },
      { op: 'set', value: { part: 'connector', id: 'c', key: 'label' }, to: undefined },
    ])
    expect(buildConnectorChanges(withConn(), 'c', { label: 'old' })).toEqual([])
    expect(buildConnectorChanges(withConn(true), 'c', { colour: 'blue' })).toEqual([])
  })
})
