import { describe, expect, it } from 'vitest'

import { BoardState, validateBoardChangeSet } from '@dazbee/doc/board-sync'
import {
  blankBoardContent,
  BOARD_SYNC_LIMITS,
  type BoardChange,
  BoardClipboard,
  type BoardContent,
} from '@dazbee/schema'

import { boardClipboardOf, boardClipboardText, buildPasteChanges, PASTE_OFFSET } from './board-clipboard.ts'

/** Section s1 holding AI picture a and note m; picture w still waiting; note n outside, joined to s1. */
function board(): BoardContent {
  return {
    ...blankBoardContent(),
    sections: { s1: { title: 'Picnic', x: 0, y: 0, width: 600, height: 400, order: 'a0', pageId: 'p1' } },
    pictures: {
      a: {
        name: 'A',
        x: 50,
        y: 80,
        width: 200,
        height: 200,
        order: 'a0',
        pageId: 'p1',
        sectionId: 's1',
        assetId: 'x',
        ai: { state: 'ready', versions: [], prompt: 'cans' },
      },
      w: {
        name: 'W',
        x: 900,
        y: 0,
        width: 100,
        height: 100,
        order: 'a3',
        pageId: 'p1',
        ai: { state: 'waiting', versions: [] },
      },
    },
    notes: {
      m: { x: 300, y: 80, width: 200, height: 160, order: 'a1', text: 'Inside', pageId: 'p1', sectionId: 's1' },
      n: { x: 1100, y: 80, width: 200, height: 160, order: 'a2', text: 'Hi', pageId: 'p1' },
    },
    connectors: { c: { from: 's1', to: 'n', order: 'a0', pageId: 'p1' } },
  }
}

const FROM = { brandId: 'brand', boardId: 'board', pageId: 'p1' }

/** `changes` applied to `content` as the sync server applies them, refused when they leave it invalid. */
function applied(content: BoardContent, changes: BoardChange[]): BoardContent {
  const state = BoardState.fromRecords(content)
  const overlay = state.overlay()
  const issue = validateBoardChangeSet(overlay, overlay.apply(changes, 'strict'), BOARD_SYNC_LIMITS)
  if (issue) throw new Error(issue.words)
  overlay.commit()
  return state.toContent()
}

/** Ids n1, n2, … in turn. */
function ids() {
  let n = 0
  return () => `n${++n}`
}

describe('boardClipboardOf', () => {
  it('takes a picked section with what it holds and the connectors among them, AI pictures as plain ones', () => {
    const clip = boardClipboardOf(board(), ['s1', 'n', 'w'], FROM)
    expect(BoardClipboard.parse(clip)).toEqual(clip)
    expect(Object.keys(clip?.sections ?? {})).toEqual(['s1'])
    expect(Object.keys(clip?.pictures ?? {})).toEqual(['a'])
    expect(clip?.pictures.a?.ai).toBeUndefined()
    expect(Object.keys(clip?.notes ?? {}).sort()).toEqual(['m', 'n'])
    expect(Object.keys(clip?.connectors ?? {})).toEqual(['c'])
  })

  it('leaves out a connector with an end not copied, and gives null with nothing to copy', () => {
    expect(boardClipboardOf(board(), ['n'], FROM)?.connectors).toEqual({})
    expect(boardClipboardOf(board(), ['w'], FROM)).toBeNull()
  })
})

describe('boardClipboardText', () => {
  it('gives the notes’ texts in stacking order', () => {
    const clip = boardClipboardOf(board(), ['s1', 'n'], FROM)
    expect(clip && boardClipboardText(clip)).toBe('Inside\n\nHi')
  })
})

describe('buildPasteChanges', () => {
  it('pastes onto the page it came from a little below and right, with fresh ids, sections and connectors kept', () => {
    const content = board()
    const clip = boardClipboardOf(content, ['s1', 'n'], FROM)
    if (!clip) throw new Error('nothing copied')
    const made = buildPasteChanges(content, clip, { ...FROM, centre: { x: 0, y: 0 }, nextId: ids() })
    const after = applied(content, made.changes)
    expect(made.ids).toEqual(['n1', 'n2', 'n3', 'n4'])
    expect(after.sections.n1).toMatchObject({ x: PASTE_OFFSET, y: PASTE_OFFSET })
    expect(after.pictures.n2).toMatchObject({ x: 50 + PASTE_OFFSET, sectionId: 'n1', assetId: 'x' })
    expect(after.pictures.n2?.ai).toBeUndefined()
    expect(after.notes.n3).toMatchObject({ sectionId: 'n1', text: 'Inside' })
    expect(after.connectors.n5).toMatchObject({ from: 'n1', to: 'n4' })
    expect(after.pictures.n2?.order.localeCompare(after.notes.n4?.order ?? '')).toBeLessThan(0)
  })

  it('centres a paste from another board on the view, onto its page', () => {
    const content = board()
    const clip = boardClipboardOf(content, ['n'], FROM)
    if (!clip) throw new Error('nothing copied')
    const made = buildPasteChanges(blankBoardContent(), clip, {
      ...FROM,
      boardId: 'other',
      pageId: 'p2',
      centre: { x: 1000, y: 1000 },
      nextId: ids(),
    })
    expect(made.changes).toEqual([
      expect.objectContaining({
        op: 'create',
        part: 'note',
        id: 'n1',
        record: expect.objectContaining({ x: 900, y: 920, pageId: 'p2' }),
      }),
    ])
  })

  it('leaves out pictures pasted into another brand’s board, and the connectors to them', () => {
    const content = board()
    const clip = boardClipboardOf(
      { ...content, connectors: { c: { from: 'a', to: 'n', order: 'a0' } } },
      ['a', 'n'],
      FROM,
    )
    if (!clip) throw new Error('nothing copied')
    const made = buildPasteChanges(content, clip, {
      ...FROM,
      brandId: 'another',
      centre: { x: 0, y: 0 },
      nextId: ids(),
    })
    expect(made.changes.map((c) => (c.op === 'create' ? c.part : c.op))).toEqual(['note'])
  })
})
