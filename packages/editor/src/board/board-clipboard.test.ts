import { describe, expect, it } from 'vitest'

import { BoardState, validateBoardChangeSet } from '@dazbee/doc/board-sync'
import {
  blankBoardContent,
  BOARD_SYNC_LIMITS,
  type BoardChange,
  BoardClipboard,
  type BoardContent,
} from '@dazbee/schema'

import {
  boardClipboardOf,
  boardClipboardText,
  buildCutChanges,
  buildPasteChanges,
  PASTE_OFFSET,
} from './board-clipboard.ts'

const FROM = { brandId: 'brand', boardId: 'board', pageId: 'p1' }
const HERE = { boardId: 'board', pageId: 'p1', assets: new Set(['x']), author: 'Ravi' }
const ids = () => {
  let n = 0
  return () => `n${++n}`
}
const mustCopy = (content: BoardContent, pick: string[]) => {
  const clip = boardClipboardOf(content, pick, FROM)
  if (!clip) throw new Error('nothing copied')
  return clip
}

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

function applied(content: BoardContent, changes: BoardChange[]): BoardContent {
  const state = BoardState.fromRecords(content)
  const overlay = state.overlay()
  const issue = validateBoardChangeSet(overlay, overlay.apply(changes, 'strict'), BOARD_SYNC_LIMITS)
  if (issue) throw new Error(issue.words)
  overlay.commit()
  return state.toContent()
}

describe('boardClipboardOf & boardClipboardText', () => {
  it('copies sections/children/internal connectors as plain pictures and skips waiting pictures and dangling connectors', () => {
    const clip = mustCopy(board(), ['s1', 'n', 'w'])
    expect(BoardClipboard.parse(clip)).toEqual(clip)
    expect([
      Object.keys(clip.sections),
      Object.keys(clip.pictures),
      Object.keys(clip.notes).sort(),
      Object.keys(clip.connectors),
    ]).toEqual([['s1'], ['a'], ['m', 'n'], ['c']])
    expect(clip.pictures.a?.ai).toBeUndefined()
    expect(boardClipboardText(clip)).toBe('Inside\n\nHi')
    expect(boardClipboardOf(board(), ['n'], FROM)?.connectors).toEqual({})
    expect(boardClipboardOf(board(), ['w'], FROM)).toBeNull()
  })
})

describe('buildPasteChanges & buildCutChanges', () => {
  it('offsets same-page pastes with remapped ids/connectors and centres cross-board pastes on view', () => {
    const content = board()
    const same = buildPasteChanges(content, mustCopy(content, ['s1', 'n']), {
      ...HERE,
      centre: { x: 0, y: 0 },
      nextId: ids(),
    })
    const after = applied(content, same.changes)
    expect(same.ids).toEqual(['n1', 'n2', 'n3', 'n4'])
    expect(after.sections.n1).toMatchObject({ x: PASTE_OFFSET, y: PASTE_OFFSET })
    expect(after.pictures.n2).toMatchObject({ x: 50 + PASTE_OFFSET, sectionId: 'n1', assetId: 'x' })
    expect(after.notes.n3).toMatchObject({ sectionId: 'n1', text: 'Inside' })
    expect(after.connectors.n5).toMatchObject({ from: 'n1', to: 'n4' })
    expect(after.pictures.n2?.order.localeCompare(after.notes.n4?.order ?? '')).toBeLessThan(0)

    const other = buildPasteChanges(blankBoardContent(), mustCopy(content, ['n']), {
      ...HERE,
      boardId: 'other',
      pageId: 'p2',
      centre: { x: 1000, y: 1000 },
      nextId: ids(),
    })
    expect(other.changes).toEqual([
      expect.objectContaining({
        op: 'create',
        part: 'note',
        id: 'n1',
        record: expect.objectContaining({ x: 900, y: 920, pageId: 'p2' }),
      }),
    ])
  })

  it('drops unowned pictures/connectors, strips unowned link-card images adjusting height, and normalizes AI/author fields', () => {
    const content = board()
    const unowned = buildPasteChanges(
      content,
      mustCopy({ ...content, connectors: { c: { from: 'a', to: 'n', order: 'a0' } } }, ['a', 'n']),
      { ...HERE, assets: new Set(), centre: { x: 0, y: 0 }, nextId: ids() },
    )
    expect([unowned.changes.map((c) => (c.op === 'create' ? c.part : c.op)), unowned.left]).toEqual([['note'], 1])

    const linkClip = mustCopy(
      {
        ...board(),
        notes: {
          k: {
            x: 0,
            y: 0,
            width: 250,
            height: 210,
            order: 'a0',
            text: 'A',
            kind: 'link',
            url: 'https://a.test/',
            assetId: 'theirs',
          },
        },
      },
      ['k'],
    )
    const pasteLink = (assets: Set<string>) => {
      const c = buildPasteChanges(blankBoardContent(), linkClip, {
        ...HERE,
        boardId: 'other',
        assets,
        centre: { x: 0, y: 0 },
        nextId: ids(),
      }).changes[0]
      return c?.op === 'create' && c.part === 'note' ? c.record : null
    }
    expect(pasteLink(new Set())).toMatchObject({ height: 210 - 131, kind: 'link' })
    expect(pasteLink(new Set())).not.toHaveProperty('assetId')
    expect(pasteLink(new Set(['theirs']))).toMatchObject({ height: 210, assetId: 'theirs' })

    const raw = {
      ...FROM,
      kind: 'dazbee.board' as const,
      sections: {},
      connectors: {},
      pictures: {
        p: {
          name: 'P',
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          order: 'a0',
          assetId: 'x',
          ai: { state: 'ready' as const, versions: [], designId: 'd1' },
        },
      },
      notes: {
        m: { x: 0, y: 0, width: 10, height: 10, order: 'a1', text: 'Hi', author: 'Someone else' },
        t: { x: 0, y: 0, width: 320, height: 20, order: 'a2', text: 'Text', kind: 'text' as const },
      },
    }
    const pasted = applied(
      board(),
      buildPasteChanges(board(), raw, { ...HERE, centre: { x: 0, y: 0 }, nextId: ids() }).changes,
    )
    expect(pasted.pictures.n1?.ai).toBeUndefined()
    expect(pasted.notes.n2?.author).toBe('Ravi')
    expect(pasted.notes.n3).not.toHaveProperty('author')
  })

  it('cuts copied sections/children skipping waiting pictures and unpins comments onto the board', () => {
    const content: BoardContent = {
      ...board(),
      comments: {
        k: {
          x: 5,
          y: 5,
          pageId: 'p1',
          targetId: 'n',
          author: 'R',
          text: 'Nice',
          createdAt: '2026-12-07T00:00:00.000Z',
        },
      },
    }
    const after = applied(content, buildCutChanges(content, mustCopy(content, ['s1', 'n', 'w'])))
    expect([Object.keys(after.sections), Object.keys(after.pictures), Object.keys(after.notes)]).toEqual([
      [],
      ['w'],
      [],
    ])
    expect(after.comments.k).toMatchObject({ x: 1105, y: 85 })
    expect(after.comments.k?.targetId).toBeUndefined()
  })

  it('grows an existing section when an item pasted into it pokes past its edge', () => {
    const content = board()
    const clip = mustCopy(content, ['n'])
    // Centre of pasted note lands at (550, 200) inside s1 (0..600, 0..400), poking right to x=650
    const pasted = buildPasteChanges(content, clip, {
      ...HERE,
      boardId: 'other',
      pageId: 'p1',
      centre: { x: 550, y: 200 },
      nextId: ids(),
    })
    const after = applied(content, pasted.changes)
    expect(after.notes.n1?.sectionId).toBe('s1')
    expect(after.sections.s1?.width).toBe(650 + 32)
  })
})
