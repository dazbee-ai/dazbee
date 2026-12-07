import { afterEach, describe, expect, it, vi } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import type { BoardEngine } from '@dazbee/editor/board'
import { blankBoardContent, type BoardChange, type BoardContent } from '@dazbee/schema'

import type { BoardLink } from '@/lib/board/board-link.ts'
import { en } from '@/lib/i18n/en.ts'

import { createBoardActions } from './board-actions.ts'

vi.mock('@/lib/upload-asset.ts', () => ({
  sendAsset: async (_w: string, _b: string, file: File) => ({
    id: file.name,
    width: 200,
    height: 100,
    name: file.name,
  }),
}))

afterEach(() => vi.unstubAllGlobals())

function setUp(content: BoardContent = blankBoardContent(), readingLinks = new Set<string>()) {
  const state = { content, edits: 0 }
  const link = {
    state: () => ({ content: state.content, access: 'edit' }),
    edit: (changes: BoardChange[]) => {
      const next = BoardState.fromRecords(state.content)
      next.apply(changes, 'strict')
      state.content = next.toContent()
      state.edits += 1
      return 1
    },
  } as unknown as BoardLink
  const actions = createBoardActions({
    readingLinks,
    workspaceId: 'w',
    brandId: 'brand',
    userName: 'Ravi',
    t: en,
    linkRef: { current: link },
    engineRef: {
      current: {
        noteFit: () => 90,
        snapshot: () => ({ camera: { zoom: 1 } }),
        setSelected: () => undefined,
      } as unknown as BoardEngine,
    },
    pageIdRef: { current: 'p1' },
    canEdit: true,
    setOpenCommentId: () => undefined,
    setPendingCommentAt: () => undefined,
    setToastError: () => undefined,
  })
  return { state, actions }
}

function answerWith(card: object, wait: Promise<void> = Promise.resolve()) {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    calls.push(init.body)
    await wait
    return { ok: true, status: 200, json: async () => card }
  })
  return calls
}

describe('createBoardActions', () => {
  it('centres uploaded and library pictures on the drop point, stepping multi-file uploads down and right', async () => {
    const { state, actions } = setUp()
    await actions.uploadPicturesAt([new File(['a'], 'a.png'), new File(['b'], 'b.png')], { x: 500, y: 300 })
    expect(Object.values(state.content.pictures).map(({ x, y, width, height }) => ({ x, y, width, height }))).toEqual([
      { x: 400, y: 250, width: 200, height: 100 },
      { x: 432, y: 282, width: 200, height: 100 },
    ])

    const lib = setUp()
    lib.actions.addAssetAt({ id: 'mine', width: 200, height: 100, name: 'Shoe' }, { x: 500, y: 300 })
    expect(Object.values(lib.state.content.pictures)[0]).toMatchObject({ x: 400, y: 250 })
  })

  it('refreshes a link card in one undo step and deduplicates concurrent addLinkAt fetches across renders', async () => {
    const card = {
      x: 0,
      y: 0,
      width: 250,
      height: 200,
      order: 'a1',
      text: 'Old title',
      pageId: 'p1',
      kind: 'link' as const,
      url: 'https://example.com/',
      site: 'old.example',
      assetId: 'old-picture',
    }
    const { state, actions } = setUp({ ...blankBoardContent(), notes: { c: card } })
    answerWith({ url: 'https://example.com/', title: 'New title', site: 'example.com', assetId: null })
    await actions.rereadLink('c')
    expect(state.content.notes.c).toMatchObject({ text: 'New title', site: 'example.com', height: 90 })
    expect(state.content.notes.c?.assetId).toBeUndefined()
    expect(state.edits).toBe(1)

    const readingLinks = new Set<string>()
    const first = setUp(blankBoardContent(), readingLinks)
    const second = setUp(blankBoardContent(), readingLinks)
    let done = () => {}
    const calls = answerWith(
      { url: 'https://example.com/', title: 'Example', site: 'example.com', assetId: null },
      new Promise<void>((resolve) => (done = resolve)),
    )
    const p1 = first.actions.addLinkAt('https://example.com/', { x: 0, y: 0 })
    const p2 = second.actions.addLinkAt('https://example.com/', { x: 0, y: 0 })
    done()
    await Promise.all([p1, p2])
    expect(calls).toHaveLength(1)
    expect(Object.keys(first.state.content.notes)).toHaveLength(1)
  })
})
