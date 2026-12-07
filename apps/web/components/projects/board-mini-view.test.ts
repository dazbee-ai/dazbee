import { describe, expect, it } from 'vitest'

import { blankBoardContent, type BoardContent, type BoardPicture } from '@dazbee/schema'

import { boardMiniView, MINI_VIEW_MOST_PICTURES, MINI_VIEW_MOST_SCALE, miniViewScale } from './board-mini-view.ts'

const picture = (x: number, y: number, extra: Partial<BoardPicture> = {}): BoardPicture => ({
  name: 'Picture',
  x,
  y,
  width: 100,
  height: 200,
  order: 'a0',
  ...extra,
})

describe('boardMiniView & miniViewScale', () => {
  it('returns null when empty, normalizes first-page items to top-left, caps picture count, and clamps scale', () => {
    expect(boardMiniView(blankBoardContent())).toBeNull()

    const content: BoardContent = {
      ...blankBoardContent(),
      pages: { p1: { name: 'Page 1', order: 'a0' }, p2: { name: 'Page 2', order: 'a1' } },
      sections: { s1: { title: 'Picnic', x: 960, y: 440, width: 400, height: 320, order: 'a0', pageId: 'p1' } },
      pictures: {
        t1: picture(1000, 500, { sectionId: 's1', assetId: 'asset_one', pageId: 'p1' }),
        t2: picture(1200, 500, { sectionId: 's1', ai: { state: 'waiting', versions: [] }, pageId: 'p1' }),
        t3: picture(0, 0, { assetId: 'other', pageId: 'p2' }),
      },
      notes: { n1: { x: 1500, y: 900, width: 50, height: 40, order: 'a0', text: 'Hi', pageId: 'p1' } },
    }
    const view = boardMiniView(content)
    expect(view?.sections).toEqual([{ id: 's1', title: 'Picnic', x: 0, y: 0, width: 400, height: 320 }])
    expect(view?.pictures).toEqual([
      { id: 't1', assetId: 'asset_one', x: 40, y: 60, width: 100, height: 200 },
      { id: 't2', assetId: null, x: 240, y: 60, width: 100, height: 200 },
    ])
    expect(view?.notes).toEqual([{ id: 'n1', x: 540, y: 460, width: 50, height: 40 }])
    expect(view?.width).toBe(590)

    const many = Object.fromEntries(
      Array.from({ length: MINI_VIEW_MOST_PICTURES + 5 }, (_, i) => [
        `t${i}`,
        picture(i * 120, 0, { assetId: `a${i}` }),
      ]),
    )
    expect(boardMiniView({ ...blankBoardContent(), pictures: many })?.pictures).toHaveLength(MINI_VIEW_MOST_PICTURES)

    expect(miniViewScale({ width: 20000, height: 1000 }, 1040, 400, 20, 16)).toBeCloseTo(1000 / 20000)
    expect(miniViewScale({ width: 1000, height: 20000 }, 1000, 1056, 20, 16)).toBeCloseTo(1000 / 20000)
    expect(miniViewScale({ width: 100, height: 100 }, 1000, 1000, 20, 16)).toBe(MINI_VIEW_MOST_SCALE)
    expect(miniViewScale({ width: 100, height: 100 }, 10, 10, 20, 16)).toBe(0)
  })
})
