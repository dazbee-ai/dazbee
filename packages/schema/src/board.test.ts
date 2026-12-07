import { describe, expect, it } from 'vitest'

import {
  blankBoardContent,
  BoardMakeEditable,
  BoardNote,
  BoardSnapshotFromDesign,
  CreateBoard,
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

const sampleContent = () => ({
  pages: { p1: { name: 'Page 1', order: 'a0' } },
  sections: { sec_1: { title: 'Minimal Studio', x: -40, y: -60, width: 2300, height: 1500, order: 'a0' } },
  pictures: {
    take_1: {
      name: 'Glass Skin',
      x: 0,
      y: 0,
      width: 1080,
      height: 1350,
      order: 'a0',
      sectionId: 'sec_1',
      assetId: 'asset_1',
      ai: { state: 'ready' as const, versions: [] },
    },
    take_2: {
      name: 'Night Repair',
      x: 1120,
      y: 0,
      width: 1080,
      height: 1350,
      order: 'a1',
      sectionId: 'sec_1',
      ai: { state: 'waiting' as const, versions: [] },
    },
    ref_1: {
      name: 'Competitor Ref',
      x: 0,
      y: 1500,
      width: 800,
      height: 800,
      order: 'a0',
      assetId: 'asset_ref',
    },
  },
  notes: {
    note_1: {
      x: 2400,
      y: 0,
      width: 300,
      height: 220,
      order: 'a0',
      text: 'Client prefers clean stone background',
    },
  },
  connectors: { conn_1: { from: 'take_1', to: 'take_2', order: 'a0' } },
  comments: {},
})

describe('blankBoardContent', () => {
  it('returns an empty valid board seeded with Page 1', () => {
    const blank = blankBoardContent()
    const parsed = parseBoardContent(blank)
    expect(parsed.success).toBe(true)
    expect(blank.pages[DEFAULT_BOARD_PAGE_ID]).toEqual({ name: 'Page 1', order: 'a0' })
    expect(defaultBoardPageId(blank)).toBe(DEFAULT_BOARD_PAGE_ID)
  })
})

describe('parseBoardContent', () => {
  it('accepts sections, pictures, notes, pages, threaded comments and connectors', () => {
    const content = {
      ...sampleContent(),
      pages: {
        p2: { name: 'Exploration', order: 'a1' },
        p1: { name: 'Hero', order: 'a0' },
      },
      comments: {
        c1: {
          x: 10,
          y: 20,
          pageId: 'p1',
          author: 'Ann',
          text: 'Try warm light',
          createdAt: '2026-12-05T00:00:00.000Z',
        },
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
    }
    const parsed = parseBoardContent(content)
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(orderedBoardPages(parsed.content).map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(parsed.content.comments.c2?.parentId).toBe('c1')
  })

  it('defaults missing pages map on legacy boards for backward compatibility', () => {
    const legacy: Record<string, unknown> = { ...sampleContent() }
    delete legacy.pages
    const parsed = parseBoardContent(legacy)
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(parsed.content.pages).toEqual({})
    expect(defaultBoardPageId(parsed.content)).toBe(DEFAULT_BOARD_PAGE_ID)
  })

  it('rejects untrimmed section titles', () => {
    const bad = {
      ...blankBoardContent(),
      sections: { s1: { title: '  Padded  ', x: 0, y: 0, width: 10, height: 10, order: 'a0' } },
    }
    expect(parseBoardContent(bad).success).toBe(false)
  })

  it('rejects a picture with neither a picture shown nor an AI part', () => {
    const bad = {
      ...blankBoardContent(),
      pictures: { r1: { name: 'Ref', x: 0, y: 0, width: 10, height: 10, order: 'a0' } },
    }
    expect(parseBoardContent(bad).success).toBe(false)
  })

  it('keeps a section grown by many rounds, wider than a hundred thousand', () => {
    const wide = {
      ...blankBoardContent(),
      sections: { s1: { title: 'Ideas', x: 0, y: 0, width: 250_000, height: 120_000, order: 'a0' } },
    }
    expect(parseBoardContent(wide).success).toBe(true)
  })

  it('rejects a section without its box', () => {
    const bad = { ...blankBoardContent(), sections: { s1: { title: 'Ideas', order: 'a0' } } }
    expect(parseBoardContent(bad).success).toBe(false)
  })
})

describe('summarizeBoardContent', () => {
  it('counts every picture and section and fills up to 4 preview asset ids', () => {
    const summary = summarizeBoardContent(sampleContent())
    expect(summary).toEqual({
      pictureCount: 3,
      sectionCount: 1,
      previewAssetIds: ['asset_1', 'asset_ref'],
    })
  })
})

describe('CreateBoard & UpdateBoard', () => {
  it('allows creating a loose draft board with no fields', () => {
    expect(CreateBoard.safeParse({}).success).toBe(true)
  })

  it('requires at least one field on update', () => {
    expect(UpdateBoard.safeParse({}).success).toBe(false)
    expect(UpdateBoard.safeParse({ projectId: 'proj_1' }).success).toBe(true)
  })
})

describe('BoardMakeEditable & BoardSnapshotFromDesign', () => {
  it('requires at least one take id', () => {
    expect(BoardMakeEditable.safeParse({ takeIds: [] }).success).toBe(false)
    expect(BoardMakeEditable.safeParse({ takeIds: ['take_1'] }).success).toBe(true)
  })

  it('validates snapshot source design, frame, and optional page/section placement', () => {
    expect(BoardSnapshotFromDesign.safeParse({ designId: 'des_1', frameId: 'frm_1' }).success).toBe(true)
    expect(
      BoardSnapshotFromDesign.safeParse({
        designId: 'des_1',
        frameId: 'frm_1',
        pageId: 'p2',
        sectionId: 'sec_1',
        sectionTitle: 'Snapshots',
      }).success,
    ).toBe(true)
  })
})

describe('sectionTitle', () => {
  it('keeps a title that fits, trimmed', () => {
    expect(sectionTitle('  Summer picnic  ')).toBe('Summer picnic')
  })

  it('ends a title too long to keep with "…" after the last whole word that fits', () => {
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
  /** Section s1 at (0, 0) 600×400 holding picture a; picture b sits just below it, outside. */
  function content() {
    return {
      ...blankBoardContent(),
      sections: { s1: { title: 'Picnic', x: 0, y: 0, width: 600, height: 400, order: 'a0', pageId: 'p1' } },
      pictures: {
        a: { name: 'A', x: 32, y: 64, width: 200, height: 200, order: 'a0', pageId: 'p1', sectionId: 's1' },
        b: { name: 'B', x: 0, y: 450, width: 200, height: 200, order: 'a1', pageId: 'p1' },
      },
    }
  }
  const overlaps = (a: Rect, b: Rect) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

  it('lays a new row where the grown section covers no item outside it', () => {
    const board = content()
    const section = board.sections.s1
    const rects = rowInSection(board, section, 's1', [size, size])
    const grown = grownToFit(section, rects)
    expect(overlaps(grown, board.pictures.b)).toBe(false)
    for (const rect of rects) expect(overlaps(rect, board.pictures.a)).toBe(false)
  })

  it('lays the row below what the section holds when nothing is in the way', () => {
    const board = content()
    board.pictures.b.x = 2000
    expect(rowInSection(board, board.sections.s1, 's1', [size])).toEqual([{ x: 32, y: 64 + 200 + 48, ...size }])
  })
})

describe('a link card', () => {
  it('keeps only a web link, so its Open link opens no script', () => {
    const card = { x: 0, y: 0, width: 250, height: 100, order: 'a0', text: 'A', kind: 'link' as const }
    expect(BoardNote.safeParse({ ...card, url: 'https://a.test/' }).success).toBe(true)
    expect(BoardNote.safeParse({ ...card, url: 'javascript:alert(1)' }).success).toBe(false)
  })
})
