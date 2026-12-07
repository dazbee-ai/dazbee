import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import type { BoardEngine } from '@dazbee/editor/board'
import { blankBoardContent, BOARD_CLIPBOARD_TYPE, type BoardChange, type BoardContent } from '@dazbee/schema'

import type { BoardLink } from '@/lib/board/board-link.ts'

import { createBoardCommands, notTheBoards } from './board-commands.ts'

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

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => ({ ok: url.includes('/assets/mine/') }))
  vi.stubGlobal('HTMLElement', function HTMLElement() {})
  vi.stubGlobal('navigator', { clipboard: { writeText: async () => undefined } })
})
afterEach(() => vi.unstubAllGlobals())

const settled = () => new Promise((resolve) => setTimeout(resolve))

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
  it('handles copy, cut, same-board/cross-board paste, and prefers newer in-app copy over stale clipboard data', async () => {
    const { state, commands } = setUp()
    const c1 = clipboard()
    expect(commands.copyTo(c1.transfer, false)).toBe(true)
    expect(c1.data.get('text/plain')).toBe('Hi')
    expect(commands.pasteFrom(c1.transfer)).toBe(true)
    await settled()
    expect(state.content.notes[state.selected[0] ?? '']).toMatchObject({ x: 1124, y: 104, text: 'Hi' })

    // Cut removes original and pastes onto another board stamped with pasting user
    state.selected = ['n']
    const c2 = clipboard()
    commands.copyTo(c2.transfer, true)
    expect(state.content.notes.n).toBeUndefined()
    expect(c2.data.has(BOARD_CLIPBOARD_TYPE)).toBe(true)
    const other = setUp({ boardId: 'other' })
    expect(other.commands.pasteFrom(c2.transfer)).toBe(true)
    await settled()
    const pasted = Object.entries(other.state.content.notes).filter(([id]) => id !== 'm' && id !== 'n')
    expect(pasted.map(([, note]) => [note.text, note.author])).toEqual([['Hi', 'Ravi']])

    // Newer menu Copy beats older clipboard payload and works on empty clipboard
    await new Promise((resolve) => setTimeout(resolve, 2))
    state.selected = ['s1']
    commands.run('copy')
    commands.pasteFrom(c1.transfer)
    await settled()
    expect(Object.keys(state.content.sections)).toHaveLength(2)
    commands.pasteFrom(clipboard().transfer)
    await settled()
    expect(Object.keys(state.content.sections)).toHaveLength(3)
  })

  it('filters pasted pictures by brand asset ownership and notifies when any are left out', async () => {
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

  it('blocks mutations and paste on view-only tabs, and supports rename, lock, and tidyUp for editors', async () => {
    const { transfer } = clipboard()
    setUp().commands.copyTo(transfer, false)
    const viewing = setUp({ access: 'view' })
    expect(viewing.commands.pasteFrom(transfer)).toBe(false)
    for (const action of ['delete', 'lock', 'nudgeLeft', 'alignLeft', 'cut', 'duplicate', 'undo'] as const)
      expect([action, viewing.commands.run(action)]).toEqual([action, false])
    await settled()
    expect(Object.keys(viewing.state.content.notes)).toEqual(['m', 'n'])

    const { state, commands } = setUp()
    state.selected = ['s1']
    expect(commands.run('rename')).toBe(true)
    expect(state.renaming).toBe('s1')
    expect(commands.run('lock')).toBe(true)
    expect(state.content.sections.s1?.locked).toBe(true)

    const tidy = setUp()
    tidy.state.selected = ['s1', 'n']
    expect(tidy.commands.run('tidyUp')).toBe(true)
    expect([tidy.state.content.notes.n?.x, tidy.state.content.notes.n?.y]).toEqual([624, 0])
    expect(tidy.state.content.notes.m).toMatchObject({ x: 40, y: 80 })
  })
})

describe('notTheBoards', () => {
  it('yields keys when defaultPrevented, overlay open, inside note field, or clipboard-copying highlighted text', () => {
    const page = (open: boolean, highlighted = '') => ({
      querySelector: () => (open ? ({} as Element) : null),
      getSelection: () => ({ toString: () => highlighted }) as Selection,
    })
    const key = { defaultPrevented: false, target: null }
    const noteField = { hasAttribute: (name: string) => name === 'data-stage-keys' } as unknown as EventTarget

    expect(notTheBoards(key, page(false))).toBe(false)
    expect(notTheBoards({ ...key, defaultPrevented: true }, page(false))).toBe(true)
    expect(notTheBoards(key, page(true))).toBe(true)
    expect(notTheBoards({ ...key, target: noteField }, page(false))).toBe(true)
    expect(notTheBoards(key, page(false, 'a reply'), { clipboard: true })).toBe(true)
    expect(notTheBoards(key, page(false, 'a reply'))).toBe(false)
  })
})
