import { describe, expect, it } from 'vitest'

import {
  blankBoardContent,
  BoardMakeEditable,
  BoardNote,
  DEFAULT_BOARD_PAGE_ID,
  defaultBoardPageId,
  MAX_SECTION_TITLE,
  orderedBoardPages,
  parseBoardContent,
  sectionTitle,
  summarizeBoardContent,
  UpdateBoard,
} from './board.ts'
import { grownToFit, rowInSection } from './board-place.ts'
import type { Rect } from './primitives.ts'

const pic = (name: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  name,
  x,
  y,
  width: 200,
  height: 200,
  order: 'a0',
  ...extra,
})

const sampleContent = () => ({
  pages: { p1: { name: 'Page 1', order: 'a0' } },
  sections: { sec_1: { title: 'Minimal Studio', x: -40, y: -60, width: 2300, height: 1500, order: 'a0' } },
  pictures: {
    take_1: pic('Glass Skin', 0, 0, { sectionId: 'sec_1', assetId: 'asset_1', ai: { state: 'ready', versions: [] } }),
    take_2: pic('Night Repair', 300, 0, { order: 'a1', sectionId: 'sec_1', ai: { state: 'waiting', versions: [] } }),
    ref_1: pic('Competitor Ref', 0, 400, { assetId: 'asset_ref' }),
  },
  notes: { note_1: { x: 600, y: 0, width: 300, height: 220, order: 'a0', text: 'Clean stone background' } },
  connectors: { conn_1: { from: 'take_1', to: 'take_2', order: 'a0' } },
  comments: {},
})

describe('parseBoardContent', () => {
  it('parses blank, full multi-page threaded boards, huge sections, and legacy boards missing pages', () => {
    const blank = blankBoardContent()
    expect(parseBoardContent(blank).success).toBe(true)
    expect(defaultBoardPageId(blank)).toBe(DEFAULT_BOARD_PAGE_ID)

    const full = parseBoardContent({
      ...sampleContent(),
      pages: { p2: { name: 'Exploration', order: 'a1' }, p1: { name: 'Hero', order: 'a0' } },
      sections: { s1: { title: 'Ideas', x: 0, y: 0, width: 250_000, height: 120_000, order: 'a0' } },
      comments: {
        c1: { x: 10, y: 20, pageId: 'p1', author: 'Ann', text: 'Warm light', createdAt: '2026-12-05T00:00:00.000Z' },
        c2: {
          x: 10,
          y: 20,
          pageId: 'p1',
          parentId: 'c1',
          author: 'Bob',
          text: 'Agreed',
          createdAt: '2026-12-05T00:01:00.000Z',
        },
      },
    })
    expect(full.success).toBe(true)
    if (full.success) {
      expect(orderedBoardPages(full.content).map((p) => p.id)).toEqual(['p1', 'p2'])
      expect(full.content.comments.c2?.parentId).toBe('c1')
    }

    const legacy: Record<string, unknown> = { ...sampleContent() }
    delete legacy.pages
    const parsedLegacy = parseBoardContent(legacy)
    expect(parsedLegacy.success).toBe(true)
    if (parsedLegacy.success) {
      expect(parsedLegacy.content.pages).toEqual({})
      expect(defaultBoardPageId(parsedLegacy.content)).toBe(DEFAULT_BOARD_PAGE_ID)
    }
  })

  it.each([
    [
      'untrimmed section title',
      { sections: { s1: { title: '  Padded  ', x: 0, y: 0, width: 10, height: 10, order: 'a0' } } },
    ],
    ['section missing its box', { sections: { s1: { title: 'Ideas', order: 'a0' } } }],
    ['picture with neither assetId nor ai', { pictures: { r1: pic('Ref', 0, 0) } }],
  ])('rejects %s', (_, patch) => {
    expect(parseBoardContent({ ...blankBoardContent(), ...patch }).success).toBe(false)
  })
})

describe('summarizeBoardContent', () => {
  it('counts pictures and sections and extracts preview asset ids', () => {
    expect(summarizeBoardContent(sampleContent())).toEqual({
      pictureCount: 3,
      sectionCount: 1,
      previewAssetIds: ['asset_1', 'asset_ref'],
    })
  })
})

describe('UpdateBoard & BoardMakeEditable', () => {
  it('enforces non-empty update payloads and non-empty takeIds', () => {
    expect(UpdateBoard.safeParse({}).success).toBe(false)
    expect(UpdateBoard.safeParse({ projectId: 'proj_1' }).success).toBe(true)
    expect(BoardMakeEditable.safeParse({ takeIds: [] }).success).toBe(false)
    expect(BoardMakeEditable.safeParse({ takeIds: ['take_1'] }).success).toBe(true)
  })
})

describe('sectionTitle', () => {
  it('trims short titles and truncates long titles at word boundary with "…"', () => {
    expect(sectionTitle('  Summer picnic  ')).toBe('Summer picnic')
    const long = `${'Latte art close up on a wooden table '.repeat(4)}with morning light`
    const title = sectionTitle(long)
    expect(title.length).toBeLessThanOrEqual(MAX_SECTION_TITLE)
    expect(title.endsWith('…')).toBe(true)
    expect(long.startsWith(title.slice(0, -1))).toBe(true)
    expect(long[title.length - 1]).toBe(' ')
  })
})

describe('rowInSection', () => {
  const size = { width: 200, height: 200 }
  const overlaps = (a: Rect, b: Rect) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

  it('lays rows below contents when clear, and avoids items outside the section when obstructed', () => {
    const board = {
      ...blankBoardContent(),
      sections: { s1: { title: 'Picnic', x: 0, y: 0, width: 600, height: 400, order: 'a0', pageId: 'p1' } },
      pictures: {
        a: pic('A', 32, 64, { pageId: 'p1', sectionId: 's1' }),
        b: pic('B', 0, 450, { order: 'a1', pageId: 'p1' }),
      },
    }
    const rects = rowInSection(board, board.sections.s1, 's1', [size, size])
    expect(overlaps(grownToFit(board.sections.s1, rects), board.pictures.b)).toBe(false)
    for (const rect of rects) expect(overlaps(rect, board.pictures.a)).toBe(false)

    board.pictures.b.x = 2000
    expect(rowInSection(board, board.sections.s1, 's1', [size])).toEqual([{ x: 32, y: 64 + 200 + 48, ...size }])
  })
})

describe('BoardNote', () => {
  it('only accepts http(s) URLs on link cards, blocking javascript: schemes', () => {
    const card = { x: 0, y: 0, width: 250, height: 100, order: 'a0', text: 'A', kind: 'link' as const }
    expect(BoardNote.safeParse({ ...card, url: 'https://a.test/' }).success).toBe(true)
    expect(BoardNote.safeParse({ ...card, url: 'javascript:alert(1)' }).success).toBe(false)
  })
})
