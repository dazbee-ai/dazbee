// Board commands, actions, and paste safety: copy/cut/paste, brand asset ownership filtering, view-only blocking,
// javascript: URL rejection, single-undo link refresh, and concurrent addLinkAt deduplication.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import type { BoardEngine } from '@dazbee/editor/board'
import { blankBoardContent, BOARD_CLIPBOARD_TYPE, type BoardChange, type BoardContent } from '@dazbee/schema'

import type { BoardLink } from '@/lib/board/board-link.ts'
import { en } from '@/lib/i18n/en.ts'

import { createBoardActions } from './board-actions.ts'
import { createBoardCommands, notTheBoards } from './board-commands.ts'
import { pastedLink, pictureFiles } from './board-paste.ts'

vi.mock('@/lib/upload-asset.ts', async (original) => ({
  ...(await original<typeof import('@/lib/upload-asset.ts')>()),
  sendAsset: async (_w: string, _b: string, file: File) => ({
    id: file.name,
    width: 200,
    height: 100,
    name: file.name,
  }),
}))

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

function setUp({
  access = 'edit',
  boardId = 'board',
  content = board(),
  readingLinks = new Set<string>(),
}: { access?: 'edit' | 'view'; boardId?: string; content?: BoardContent; readingLinks?: Set<string> } = {}) {
  const state = { content, selected: ['n'] as readonly string[], renaming: null as string | null, told: 0, edits: 0 }
  const engine = {
    noteFit: () => 90,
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
      state.edits += 1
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
  const actions = createBoardActions({
    readingLinks,
    workspaceId: 'w',
    brandId: 'brand',
    userName: 'Ravi',
    t: en,
    linkRef: { current: link },
    engineRef: { current: engine },
    pageIdRef: { current: 'p1' },
    canEdit: access === 'edit',
    setOpenCommentId: () => undefined,
    setPendingCommentAt: () => undefined,
    setToastError: () => undefined,
  })
  return { state, commands, actions }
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

describe('board commands, actions, and paste safety', () => {
  it('handles copy/cut/cross-board paste, brand asset ownership filtering, and view-only mutation blocking', async () => {
    const { state, commands } = setUp()
    const c1 = clipboard()
    expect(commands.copyTo(c1.transfer, true)).toBe(true)
    expect(state.content.notes.n).toBeUndefined()

    const other = setUp({ boardId: 'other' })
    expect(other.commands.pasteFrom(c1.transfer)).toBe(true)
    await settled()
    const pasted = Object.entries(other.state.content.notes).filter(([id]) => id !== 'm' && id !== 'n')
    expect(pasted.map(([, note]) => [note.text, note.author])).toEqual([['Hi', 'Ravi']])

    // Filters cross-board pasted pictures by brand ownership
    const pic = (assetId: string) => ({ name: 'P', x: 0, y: 0, width: 10, height: 10, order: 'a5', assetId })
    const c2 = clipboard()
    c2.data.set(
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
        pictures: { a: pic('mine'), b: pic('theirs') },
      }),
    )
    commands.pasteFrom(c2.transfer)
    await settled()
    expect(Object.values(state.content.pictures).map((p) => p.assetId)).toEqual(['mine'])
    expect(state.told).toBe(1)

    // Blocks all mutations and paste on view-only tabs
    const viewing = setUp({ access: 'view' })
    expect(viewing.commands.pasteFrom(c1.transfer)).toBe(false)
    for (const action of ['delete', 'lock', 'nudgeLeft', 'cut', 'duplicate', 'undo'] as const)
      expect(viewing.commands.run(action)).toBe(false)
    expect(Object.keys(viewing.state.content.notes)).toEqual(['m', 'n'])
  })

  it('yields keyboard shortcuts inside overlays/note fields and rejects non-HTTP(S) pasted links', () => {
    const page = (open: boolean, highlighted = '') => ({
      querySelector: () => (open ? ({} as Element) : null),
      getSelection: () => ({ toString: () => highlighted }) as Selection,
    })
    const key = { defaultPrevented: false, target: null }
    const noteField = { hasAttribute: (name: string) => name === 'data-stage-keys' } as unknown as EventTarget
    expect([
      notTheBoards(key, page(false)),
      notTheBoards({ ...key, defaultPrevented: true }, page(false)),
      notTheBoards(key, page(true)),
      notTheBoards({ ...key, target: noteField }, page(false)),
      notTheBoards(key, page(false, 'reply'), { clipboard: true }),
    ]).toEqual([false, true, true, true, true])

    expect(pastedLink('  https://tablestories.test/summer?a=1 \n')).toBe('https://tablestories.test/summer?a=1')
    expect([pastedLink('javascript:alert(1)'), pastedLink('ftp://a.test/f'), pastedLink('see https://a.test')]).toEqual(
      [null, null, null],
    )
    const png = new File(['a'], 'a.png', { type: 'image/png' })
    const pdf = new File(['b'], 'b.pdf', { type: 'application/pdf' })
    expect(pictureFiles({ files: [png, pdf] as unknown as FileList })).toEqual([png])
  })

  it('steps multi-file uploads, refreshes link cards in 1 undo step, and deduplicates concurrent addLinkAt fetches', async () => {
    const up = setUp({ content: blankBoardContent() })
    await up.actions.uploadPicturesAt([new File(['a'], 'a.png'), new File(['b'], 'b.png')], { x: 500, y: 300 })
    expect(Object.values(up.state.content.pictures).map(({ x, y }) => [x, y])).toEqual([
      [400, 250],
      [432, 282],
    ])

    const calls: string[] = []
    let release = () => {}
    const gate = new Promise<void>((r) => (release = r))
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      calls.push(init.body)
      await gate
      return {
        ok: true,
        status: 200,
        json: async () => ({ url: 'https://example.com/', title: 'New', site: 'example.com', assetId: null }),
      }
    })

    const readingLinks = new Set<string>()
    const first = setUp({ content: blankBoardContent(), readingLinks })
    const second = setUp({ content: blankBoardContent(), readingLinks })
    const p1 = first.actions.addLinkAt('https://example.com/', { x: 0, y: 0 })
    const p2 = second.actions.addLinkAt('https://example.com/', { x: 0, y: 0 })
    release()
    await Promise.all([p1, p2])
    expect([calls.length, Object.keys(first.state.content.notes).length]).toEqual([1, 1])

    const card = {
      x: 0,
      y: 0,
      width: 250,
      height: 200,
      order: 'a1',
      text: 'Old',
      pageId: 'p1',
      kind: 'link' as const,
      url: 'https://example.com/',
      site: 'old.example',
      assetId: 'old',
    }
    const ref = setUp({ content: { ...blankBoardContent(), notes: { c: card } } })
    await ref.actions.rereadLink('c')
    expect([ref.state.edits, ref.state.content.notes.c?.text, ref.state.content.notes.c?.assetId]).toEqual([
      1,
      'New',
      undefined,
    ])
  })
})
