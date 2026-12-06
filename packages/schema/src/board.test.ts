import { describe, expect, it } from 'vitest'

import {
  blankBoardContent,
  BoardMakeEditable,
  BoardSnapshotFromDesign,
  CreateBoard,
  DEFAULT_BOARD_PAGE_ID,
  defaultBoardPageId,
  orderedBoardPages,
  parseBoardContent,
  summarizeBoardContent,
  UpdateBoard,
} from './board.ts'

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
