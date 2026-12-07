import { describe, expect, it } from 'vitest'

import { blankBoardContent, type BoardContent } from '@dazbee/schema'

import { boardCommentThreads } from './board-comments-menu.tsx'
import { placeCommentCard } from './board-comments-overlay.tsx'

describe('placeCommentCard', () => {
  const card = { width: 288, height: 180 }
  const stage = { width: 1200, height: 800 }

  it('places right of pin when clear, flips left near right edge, and clamps vertically', () => {
    expect(placeCommentCard({ x: 300, y: 260 }, card, stage)).toEqual({ x: 324, y: 236 })
    expect(placeCommentCard({ x: 1050, y: 260 }, card, stage)).toEqual({ x: 738, y: 236 })
    expect(placeCommentCard({ x: 300, y: 20 }, card, stage)).toEqual({ x: 324, y: 72 })
    expect(placeCommentCard({ x: 300, y: 780 }, card, stage)).toEqual({ x: 324, y: 604 })
  })
})

describe('boardCommentThreads', () => {
  it('splits open and resolved root threads newest-first across pages and counts replies', () => {
    const c = (pageId: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
      x: 10,
      y: 20,
      pageId,
      author: 'Dev',
      text: 'msg',
      createdAt,
      ...extra,
    })
    const content: BoardContent = {
      ...blankBoardContent(),
      pages: { p1: { name: 'Page 1', order: 'a0' }, p2: { name: 'Page 2', order: 'a1' } },
      comments: {
        c1: c('p1', '2026-12-07T09:00:00Z'),
        c1r1: c('p1', '2026-12-07T09:05:00Z', { parentId: 'c1' }),
        c2: c('p2', '2026-12-07T10:00:00Z'),
        c3: c('p1', '2026-12-07T08:00:00Z', { resolved: true }),
      },
    }
    const result = boardCommentThreads(content)
    expect(result.pageCount).toBe(2)
    expect(result.open.map((t) => [t.id, t.pageName, t.replyCount])).toEqual([
      ['c2', 'Page 2', 0],
      ['c1', 'Page 1', 1],
    ])
    expect(result.resolved.map((t) => [t.id, t.pageName, t.replyCount])).toEqual([['c3', 'Page 1', 0]])
  })
})
