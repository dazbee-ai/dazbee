import { describe, expect, it } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import type { BoardEngine } from '@dazbee/editor/board'
import { blankBoardContent, BOARD_CLIPBOARD_TYPE, type BoardChange, type BoardContent } from '@dazbee/schema'

import type { BoardLink } from '@/lib/board/board-link.ts'

import { createBoardCommands } from './board-commands.ts'

/** Section s1 and note n on page p1. */
function board(): BoardContent {
  return {
    ...blankBoardContent(),
    sections: { s1: { title: 'Picnic', x: 0, y: 0, width: 600, height: 400, order: 'a0', pageId: 'p1' } },
    notes: { n: { x: 1100, y: 80, width: 200, height: 160, order: 'a2', text: 'Hi', pageId: 'p1' } },
  }
}

/** Commands over a Board in memory, with what is picked and renamed, on a board of a brand. */
function setUp({ access = 'edit', boardId = 'board' }: { access?: 'edit' | 'view'; boardId?: string } = {}) {
  const state = { content: board(), selected: ['n'] as readonly string[], renaming: null as string | null }
  const engine = {
    snapshot: () => ({
      selectedIds: state.selected,
      camera: { x: 0, y: 0, zoom: 1 },
      viewport: { width: 1000, height: 800 },
    }),
    setSelected: (ids: readonly string[]) => (state.selected = ids),
    editNote: () => undefined,
  } as unknown as BoardEngine
  const link = {
    state: () => ({ content: state.content, access }),
    edit: (changes: BoardChange[]) => {
      const next = BoardState.fromRecords(state.content)
      next.apply(changes, 'strict')
      state.content = next.toContent()
      return 1
    },
  } as unknown as BoardLink
  const commands = createBoardCommands({
    workspaceId: 'w',
    brandId: 'brand',
    boardId,
    engineRef: { current: engine },
    linkRef: { current: link },
    pageIdRef: { current: 'p1' },
    setOpenCommentId: () => undefined,
    setPendingCommentAt: () => undefined,
    setRenamingSectionId: (id) => (state.renaming = id),
    openShortcuts: () => undefined,
    pasteFiles: () => undefined,
    pngNotCopied: () => undefined,
  })
  return { state, commands }
}

/** A clipboard event's data, as far as the commands use it. */
function clipboard() {
  const data = new Map<string, string>()
  return {
    data,
    transfer: {
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      files: [] as unknown as FileList,
    } as unknown as DataTransfer,
  }
}

describe('createBoardCommands', () => {
  it('puts the picked items on a copy event, and a paste event pastes them below and right, picked', () => {
    const { state, commands } = setUp()
    const { data, transfer } = clipboard()
    expect(commands.copyTo(transfer, false)).toBe(true)
    expect(data.get('text/plain')).toBe('Hi')
    expect(commands.pasteFrom(transfer)).toBe(true)
    const pasted = state.selected[0] ?? ''
    expect(state.content.notes[pasted]).toMatchObject({ x: 1124, y: 104, text: 'Hi' })
  })

  it('removes what a cut takes, which a paste on another board brings back', () => {
    const { state, commands } = setUp()
    const { data, transfer } = clipboard()
    commands.copyTo(transfer, true)
    expect(state.content.notes.n).toBeUndefined()
    const other = setUp({ boardId: 'other' })
    expect(other.commands.pasteFrom(transfer)).toBe(true)
    expect(Object.values(other.state.content.notes).map((note) => note.text)).toEqual(['Hi', 'Hi'])
    expect(data.has(BOARD_CLIPBOARD_TYPE)).toBe(true)
  })

  it('pastes nothing into a tab with view access', () => {
    const { transfer } = clipboard()
    setUp().commands.copyTo(transfer, false)
    const viewing = setUp({ access: 'view' })
    expect(viewing.commands.pasteFrom(transfer)).toBe(false)
    expect(Object.keys(viewing.state.content.notes)).toEqual(['n'])
  })

  it('renames the one picked section, and locks the picked items', () => {
    const { state, commands } = setUp()
    state.selected = ['s1']
    expect(commands.run('rename')).toBe(true)
    expect(state.renaming).toBe('s1')
    expect(commands.run('lock')).toBe(true)
    expect(state.content.sections.s1?.locked).toBe(true)
  })
})
