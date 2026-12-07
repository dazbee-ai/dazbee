import { afterEach, describe, expect, it, vi } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import type { BoardEngine } from '@dazbee/editor/board'
import { blankBoardContent, type BoardChange, type BoardContent } from '@dazbee/schema'

import type { BoardLink } from '@/lib/board/board-link.ts'
import { en } from '@/lib/i18n/en.ts'

import { createBoardActions } from './board-actions.ts'

/** Every upload comes back as a 200 by 100 asset. */
vi.mock('@/lib/upload-asset.ts', () => ({
  sendAsset: async (_w: string, _b: string, file: File) => ({
    id: file.name,
    width: 200,
    height: 100,
    name: file.name,
  }),
}))

/** Actions over a Board in memory, on page p1, empty unless given `content`. */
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

describe('uploadPicturesAt', () => {
  it('centres an uploaded picture on the point, and steps each next one down and right', async () => {
    const { state, actions } = setUp()
    await actions.uploadPicturesAt([new File(['a'], 'a.png'), new File(['b'], 'b.png')], { x: 500, y: 300 })
    const placed = Object.values(state.content.pictures).map(({ x, y, width, height }) => ({ x, y, width, height }))
    expect(placed).toEqual([
      { x: 400, y: 250, width: 200, height: 100 },
      { x: 432, y: 282, width: 200, height: 100 },
    ])
  })
})

describe('addAssetAt', () => {
  it('centres a library picture on the point', () => {
    const { state, actions } = setUp()
    actions.addAssetAt({ id: 'mine', width: 200, height: 100, name: 'Shoe' }, { x: 500, y: 300 })
    expect(Object.values(state.content.pictures)[0]).toMatchObject({ x: 400, y: 250 })
  })
})

afterEach(() => vi.unstubAllGlobals())

/** The web app answers every page read with this card, after `wait` resolves. */
function answerWith(card: object, wait: Promise<void> = Promise.resolve()) {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    calls.push(init.body)
    await wait
    return { ok: true, status: 200, json: async () => card }
  })
  return calls
}

describe('rereadLink', () => {
  it("shows the page's title, site and picture as they are now, as one undo step", async () => {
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
  })
})

describe('addLinkAt', () => {
  it('reads a link pasted twice while its page is read only once', async () => {
    const readingLinks = new Set<string>()
    const { state, actions } = setUp(blankBoardContent(), readingLinks)
    // The Board makes its actions anew on each render; the second paste comes through another render's.
    const again = setUp(blankBoardContent(), readingLinks).actions
    let done = () => {}
    const calls = answerWith(
      { url: 'https://example.com/', title: 'Example', site: 'example.com', assetId: null },
      new Promise<void>((resolve) => (done = resolve)),
    )
    const first = actions.addLinkAt('https://example.com/', { x: 0, y: 0 })
    const second = again.addLinkAt('https://example.com/', { x: 0, y: 0 })
    done()
    await Promise.all([first, second])
    expect(calls).toHaveLength(1)
    expect(Object.keys(state.content.notes)).toHaveLength(1)
  })
})
