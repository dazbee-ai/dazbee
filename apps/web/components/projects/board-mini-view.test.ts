import { describe, expect, it } from 'vitest'

import { BOARD_SECTION_PAD, BOARD_SECTION_TOP_PAD } from '@dazbee/editor/board-layout'
import { blankBoardContent, type BoardContent } from '@dazbee/schema'

import { boardMiniView, MINI_VIEW_MOST_PICTURES, MINI_VIEW_MOST_SCALE, miniViewScale } from './board-mini-view.ts'

const take = (x: number, y: number, extra: Partial<BoardContent['takes'][string]> = {}) => ({
  name: 'Take',
  x,
  y,
  width: 100,
  height: 200,
  order: 'a0',
  state: 'ready' as const,
  versions: [],
  ...extra,
})

describe('boardMiniView', () => {
  it('has nothing to draw for an empty board', () => {
    expect(boardMiniView(blankBoardContent())).toBeNull()
  })

  it('draws the first page’s sections, pictures and notes from the page’s top-left corner', () => {
    const content: BoardContent = {
      ...blankBoardContent(),
      pages: { p1: { name: 'Page 1', order: 'a0' }, p2: { name: 'Page 2', order: 'a1' } },
      sections: { s1: { title: 'Picnic', order: 'a0', pageId: 'p1' } },
      takes: {
        t1: take(1000, 500, { sectionId: 's1', assetId: 'asset_one', pageId: 'p1' }),
        t2: take(1200, 500, { sectionId: 's1', state: 'waiting', pageId: 'p1' }),
        t3: take(0, 0, { assetId: 'asset_other_page', pageId: 'p2' }),
      },
      notes: { n1: { x: 1500, y: 900, width: 50, height: 40, order: 'a0', text: 'Hi', pageId: 'p1' } },
    }
    const view = boardMiniView(content)
    expect(view).not.toBeNull()
    const left = 1000 - BOARD_SECTION_PAD
    const top = 500 - BOARD_SECTION_TOP_PAD
    expect(view?.sections).toEqual([
      expect.objectContaining({ id: 's1', title: 'Picnic', x: 0, y: 0, width: 300 + BOARD_SECTION_PAD * 2 }),
    ])
    expect(view?.pictures).toEqual([
      { id: 't1', assetId: 'asset_one', x: 1000 - left, y: 500 - top, width: 100, height: 200 },
      { id: 't2', assetId: null, x: 1200 - left, y: 500 - top, width: 100, height: 200 },
    ])
    expect(view?.notes).toEqual([{ id: 'n1', x: 1500 - left, y: 900 - top, width: 50, height: 40 }])
    expect(view?.width).toBe(1550 - left)
  })

  it('draws at most MINI_VIEW_MOST_PICTURES pictures', () => {
    const takes = Object.fromEntries(
      Array.from({ length: MINI_VIEW_MOST_PICTURES + 5 }, (_, i) => [`t${i}`, take(i * 120, 0, { assetId: `a${i}` })]),
    )
    expect(boardMiniView({ ...blankBoardContent(), takes })?.pictures).toHaveLength(MINI_VIEW_MOST_PICTURES)
  })
})

describe('miniViewScale', () => {
  it('fits the board inside its box less the inset and the title room', () => {
    expect(miniViewScale({ width: 20000, height: 1000 }, 1040, 400, 20, 16)).toBeCloseTo(1000 / 20000)
    expect(miniViewScale({ width: 1000, height: 20000 }, 1000, 1056, 20, 16)).toBeCloseTo(1000 / 20000)
  })

  it('never draws a board larger than the most scale, nor below nothing', () => {
    expect(miniViewScale({ width: 100, height: 100 }, 1000, 1000, 20, 16)).toBe(MINI_VIEW_MOST_SCALE)
    expect(miniViewScale({ width: 100, height: 100 }, 10, 10, 20, 16)).toBe(0)
  })
})
