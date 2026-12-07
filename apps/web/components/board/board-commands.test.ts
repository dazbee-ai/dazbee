import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import type { BoardEngine } from '@dazbee/editor/board'
import { blankBoardContent, BOARD_CLIPBOARD_TYPE, type BoardChange, type BoardContent } from '@dazbee/schema'

import type { BoardLink } from '@/lib/board/board-link.ts'

import { createBoardCommands, notTheBoards } from './board-commands.ts'

/** Section s1 holding note m, and note n, on page p1. */
function board(): BoardContent {
  return {
    ...blankBoardContent(),
    sections: { s1: { title: 'Picnic', x: 0, y: 0, width: 600, height: 400, order: 'a0', pageId: 'p1' } },
    notes: {
      m: { x: 40, y: 80, width: 200, height: 160, order: 'a1', text: '', pageId: 'p1', sectionId: 's1' },
      n: { x: 1100, y: 80, width: 200, height: 160, order: 'a2', text: 'Hi', pageId: 'p1' },
    },
  }
}

/** The brand's asset library: it owns asset `mine` alone. */
beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => ({ ok: url.includes('/assets/mine/') }))
  vi.stubGlobal('HTMLElement', function HTMLElement() {})
  vi.stubGlobal('navigator', { clipboard: { writeText: async () => undefined } })
})
afterEach(() => vi.unstubAllGlobals())

/** Lets a paste's check of its assets finish. */
const settled = () => new Promise((resolve) => setTimeout(resolve))

/** Commands over a Board in memory, with what is picked and renamed, on a board of a brand. */
function setUp({ access = 'edit', boardId = 'board' }: { access?: 'edit' | 'view'; boardId?: string } = {}) {
  const state = { content: board(), selected: ['n'] as readonly string[], renaming: null as string | null, told: 0 }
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
    userName: 'Ravi',
    engineRef: { current: engine },
    linkRef: { current: link },
    pageIdRef: { current: 'p1' },
    setOpenCommentId: () => undefined,
    setPendingCommentAt: () => undefined,
    setRenamingSectionId: (id) => (state.renaming = id),
    openShortcuts: () => undefined,
    pasteFiles: () => undefined,
    pasteLink: () => undefined,
    pngNotCopied: () => undefined,
    picturesLeftOut: () => (state.told += 1),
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
  it('puts the picked items on a copy event, and a paste event pastes them below and right, picked', async () => {
    const { state, commands } = setUp()
    const { data, transfer } = clipboard()
    expect(commands.copyTo(transfer, false)).toBe(true)
    expect(data.get('text/plain')).toBe('Hi')
    expect(commands.pasteFrom(transfer)).toBe(true)
    await settled()
    const pasted = state.selected[0] ?? ''
    expect(state.content.notes[pasted]).toMatchObject({ x: 1124, y: 104, text: 'Hi' })
  })

  it('removes what a cut takes, which a paste on another board brings back by the person pasting', async () => {
    const { state, commands } = setUp()
    const { data, transfer } = clipboard()
    commands.copyTo(transfer, true)
    expect(state.content.notes.n).toBeUndefined()
    const other = setUp({ boardId: 'other' })
    expect(other.commands.pasteFrom(transfer)).toBe(true)
    await settled()
    const pasted = Object.entries(other.state.content.notes).filter(([id]) => id !== 'm' && id !== 'n')
    expect(pasted.map(([, note]) => [note.text, note.author])).toEqual([['Hi', 'Ravi']])
    expect(data.has(BOARD_CLIPBOARD_TYPE)).toBe(true)
  })

  it('pastes nothing into a tab with view access', async () => {
    const { transfer } = clipboard()
    setUp().commands.copyTo(transfer, false)
    const viewing = setUp({ access: 'view' })
    expect(viewing.commands.pasteFrom(transfer)).toBe(false)
    await settled()
    expect(Object.keys(viewing.state.content.notes)).toEqual(['m', 'n'])
  })

  it('cuts a section with what it holds, and leaves none of it behind', () => {
    const { state, commands } = setUp()
    state.selected = ['s1']
    commands.copyTo(clipboard().transfer, true)
    expect(Object.keys(state.content.sections)).toEqual([])
    expect(Object.keys(state.content.notes)).toEqual(['n'])
  })

  it('pastes a picture only when the brand owns its asset, and says when one was left out', async () => {
    const { state, commands } = setUp()
    const picture = (assetId: string) => ({ name: 'P', x: 0, y: 0, width: 10, height: 10, order: 'a5', assetId })
    const { transfer, data } = clipboard()
    data.set(
      BOARD_CLIPBOARD_TYPE,
      JSON.stringify({
        kind: 'dazbee.board',
        brandId: 'brand',
        boardId: 'other',
        pageId: 'p1',
        at: Date.now() + 1000,
        sections: {},
        notes: {},
        connectors: {},
        pictures: { a: picture('mine'), b: picture('theirs') },
      }),
    )
    commands.pasteFrom(transfer)
    await settled()
    expect(Object.values(state.content.pictures).map((p) => p.assetId)).toEqual(['mine'])
    expect(state.told).toBe(1)
  })

  it('pastes the menu’s newer Copy, not an older copy still on the clipboard', async () => {
    const { state, commands } = setUp()
    const older = clipboard()
    commands.copyTo(older.transfer, false)
    await new Promise((resolve) => setTimeout(resolve, 2))
    state.selected = ['s1']
    commands.run('copy')
    commands.pasteFrom(older.transfer)
    await settled()
    expect(Object.keys(state.content.sections)).toHaveLength(2)
    const bare = clipboard()
    commands.pasteFrom(bare.transfer)
    await settled()
    expect(Object.keys(state.content.sections)).toHaveLength(3)
  })

  it('changes nothing for a tab with view access, by key or menu', () => {
    const { state, commands } = setUp({ access: 'view' })
    for (const action of ['delete', 'lock', 'nudgeLeft', 'alignLeft', 'cut', 'duplicate', 'undo'] as const)
      expect([action, commands.run(action)]).toEqual([action, false])
    expect(Object.keys(state.content.notes)).toEqual(['m', 'n'])
  })

  it('renames the one picked section, and locks the picked items', () => {
    const { state, commands } = setUp()
    state.selected = ['s1']
    expect(commands.run('rename')).toBe(true)
    expect(state.renaming).toBe('s1')
    expect(commands.run('lock')).toBe(true)
    expect(state.content.sections.s1?.locked).toBe(true)
  })

  it('tidies up the picked items in one change set', () => {
    const { state, commands } = setUp()
    state.selected = ['s1', 'n']
    expect(commands.run('tidyUp')).toBe(true)
    // Two items: two columns from the top-left of the box around them, 24 apart.
    expect([state.content.notes.n?.x, state.content.notes.n?.y]).toEqual([600 + 24, 0])
    expect(state.content.notes.m).toMatchObject({ x: 40, y: 80 })
  })
})

describe('notTheBoards', () => {
  /** A page with what the selector finds open, and the text highlighted on it. */
  const page = (open: boolean, highlighted = '') => ({
    querySelector: () => (open ? ({} as Element) : null),
    getSelection: () => ({ toString: () => highlighted }) as Selection,
  })
  const key = { defaultPrevented: false, target: null }

  it('leaves the Board a key that nothing kept, with no dialog or menu open', () => {
    expect(notTheBoards(key, page(false))).toBe(false)
  })

  it('takes no key a menu row already kept, nor any while a dialog, popover or menu is open', () => {
    expect(notTheBoards({ ...key, defaultPrevented: true }, page(false))).toBe(true)
    expect(notTheBoards(key, page(true))).toBe(true)
  })

  it('leaves the keys typed into a note to the note', () => {
    const noteField = { hasAttribute: (name: string) => name === 'data-stage-keys' }
    expect(notTheBoards({ ...key, target: noteField as unknown as EventTarget }, page(false))).toBe(true)
  })

  it('leaves a copy to the browser while text is highlighted on the page', () => {
    expect(notTheBoards(key, page(false, 'a reply'), { clipboard: true })).toBe(true)
    expect(notTheBoards(key, page(false, 'a reply'))).toBe(false)
  })
})
