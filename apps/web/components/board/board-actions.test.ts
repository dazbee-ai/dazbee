import { describe, expect, it, vi } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import type { BoardEngine } from '@dazbee/editor/board'
import { blankBoardContent, type BoardChange } from '@dazbee/schema'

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

/** Actions over an empty Board in memory, on page p1. */
function setUp() {
  const state = { content: blankBoardContent() }
  const link = {
    state: () => ({ content: state.content, access: 'edit' }),
    edit: (changes: BoardChange[]) => {
      const next = BoardState.fromRecords(state.content)
      next.apply(changes, 'strict')
      state.content = next.toContent()
      return 1
    },
  } as unknown as BoardLink
  const actions = createBoardActions({
    workspaceId: 'w',
    brandId: 'brand',
    userName: 'Ravi',
    t: en,
    linkRef: { current: link },
    engineRef: { current: null as BoardEngine | null },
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
