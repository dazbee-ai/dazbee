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
import {
  grownToFit,
  rowAsTreeChild,
  rowInEmptySpace,
  rowInSection,
  TREE_COL_GAP,
  TREE_COLLISION_PAD,
  TREE_ROW_GAP,
  wholeBox,
} from './board-place.ts'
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

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

describe('board schemas & helpers', () => {
  it('parses blank, multi-page threaded boards, huge sections, and legacy boards missing pages', () => {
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

  it('summarizes board content, validates UpdateBoard/BoardMakeEditable, and truncates sectionTitle cleanly', () => {
    expect(summarizeBoardContent(sampleContent())).toEqual({
      pictureCount: 3,
      sectionCount: 1,
      previewAssetIds: ['asset_1', 'asset_ref'],
    })
    expect(UpdateBoard.safeParse({}).success).toBe(false)
    expect(UpdateBoard.safeParse({ projectId: 'proj_1' }).success).toBe(true)
    expect(BoardMakeEditable.safeParse({ takeIds: [] }).success).toBe(false)
    expect(BoardMakeEditable.safeParse({ takeIds: ['take_1'] }).success).toBe(true)

    expect(sectionTitle('  Summer picnic  ')).toBe('Summer picnic')
    const long = `${'Latte art close up on a wooden table '.repeat(4)}with morning light`
    const title = sectionTitle(long)
    expect(title.length).toBeLessThanOrEqual(MAX_SECTION_TITLE)
    expect(title.endsWith('…')).toBe(true)
    expect(long.startsWith(title.slice(0, -1))).toBe(true)
    expect(long[title.length - 1]).toBe(' ')
  })

  it('only accepts http(s) URLs on BoardNote link cards, blocking javascript: schemes', () => {
    const card = { x: 0, y: 0, width: 250, height: 100, order: 'a0', text: 'A', kind: 'link' as const }
    expect(BoardNote.safeParse({ ...card, url: 'https://a.test/' }).success).toBe(true)
    expect(BoardNote.safeParse({ ...card, url: 'javascript:alert(1)' }).success).toBe(false)
  })
})

describe('board placement & tree layout invariants', () => {
  it('lays rowInSection below contents when clear and avoids obstructing items outside the section', () => {
    const size = { width: 200, height: 200 }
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

  it('stacks root briefs downward with TREE_ROW_GAP and branches children rightward with TREE_COL_GAP and zero overlap', () => {
    const content = blankBoardContent()
    const takeSize = { width: 1080, height: 1350 }

    const r1 = rowInEmptySpace(content, DEFAULT_BOARD_PAGE_ID, [takeSize, takeSize, takeSize, takeSize])
    expect([r1.section.x, r1.section.y]).toEqual([0, 0])
    content.sections.s1 = { title: 'Brief 1', ...wholeBox(r1.section), order: 'a0' }
    r1.items.forEach((rect, i) => {
      content.pictures[`r1-${i}`] = {
        name: `Take ${i + 1}`,
        ...wholeBox(rect),
        order: `a${i}`,
        sectionId: 's1',
        ai: { state: 'ready', versions: [] },
      }
    })

    const c1 = rowAsTreeChild(content, DEFAULT_BOARD_PAGE_ID, content.sections.s1, [
      takeSize,
      takeSize,
      takeSize,
      takeSize,
    ])
    expect(c1.section.x).toBe(content.sections.s1.x + content.sections.s1.width + TREE_COL_GAP)
    expect(c1.section.y).toBe(content.sections.s1.y)
    expect(overlaps(c1.section, content.sections.s1)).toBe(false)
    content.sections.c1 = { title: 'More like Take 1', ...wholeBox(c1.section), order: 'a1' }

    const c2 = rowAsTreeChild(content, DEFAULT_BOARD_PAGE_ID, content.sections.s1, [
      { width: 1080, height: 1920 },
      { width: 1080, height: 1080 },
    ])
    expect(c2.section.x).toBe(content.sections.s1.x + content.sections.s1.width + TREE_COL_GAP)
    expect(c2.section.y).toBeGreaterThanOrEqual(content.sections.c1.y + content.sections.c1.height + TREE_COLLISION_PAD)
    expect(overlaps(c2.section, content.sections.c1)).toBe(false)
    const [item0, item1] = c2.items
    if (!item0 || !item1) throw new Error('expected 2 resized items')
    expect(item0.y + item0.height).toBe(item1.y + item1.height)
    content.sections.c2 = { title: 'Other sizes', ...wholeBox(c2.section), order: 'a2' }

    const lowest = Math.max(
      content.sections.s1.y + content.sections.s1.height,
      content.sections.c1.y + content.sections.c1.height,
      content.sections.c2.y + content.sections.c2.height,
    )
    const r2 = rowInEmptySpace(content, DEFAULT_BOARD_PAGE_ID, [takeSize, takeSize, takeSize, takeSize])
    expect([r2.section.x, r2.section.y]).toEqual([0, lowest + TREE_ROW_GAP])
  })

  it('preserves exact (x, y) of every person-placed and manually moved item across multi-round tree layout', () => {
    const content = blankBoardContent()
    const square = { width: 1080, height: 1080 }

    content.notes.personNote = { x: 420, y: 310, width: 240, height: 180, order: 'a0', text: 'Hero copy direction' }
    content.pictures.personUpload = {
      name: 'Bottle Packshot',
      x: 5200,
      y: 120,
      width: 800,
      height: 1000,
      order: 'a1',
      assetId: 'asset-bottle',
    }
    const savedNote = { x: content.notes.personNote.x, y: content.notes.personNote.y }
    const savedUpload = { x: content.pictures.personUpload.x, y: content.pictures.personUpload.y }

    const r1 = rowInEmptySpace(content, DEFAULT_BOARD_PAGE_ID, [square, square, square, square])
    content.sections.s1 = { title: 'Round 1', ...wholeBox(r1.section), order: 'a2' }
    r1.items.forEach((rect, i) => {
      content.pictures[`r1-${i}`] = {
        name: `Take ${i + 1}`,
        ...wholeBox(rect),
        order: `b${i}`,
        sectionId: 's1',
        ai: { state: 'ready', versions: [] },
      }
    })

    const r1Second = content.pictures['r1-1']
    if (!r1Second) throw new Error('expected r1-1')
    const manualPos = {
      x: content.sections.s1.x + content.sections.s1.width + TREE_COL_GAP + 50,
      y: content.sections.s1.y + 40,
    }
    const movedTake = { ...r1Second, ...manualPos, sectionId: undefined }
    content.pictures['r1-1'] = movedTake

    const r2 = rowAsTreeChild(content, DEFAULT_BOARD_PAGE_ID, content.sections.s1, [square, square, square, square])
    expect(overlaps(r2.section, movedTake)).toBe(false)
    expect(overlaps(r2.section, content.pictures.personUpload)).toBe(false)
    content.sections.s2 = { title: 'More like Take 1', ...wholeBox(r2.section), order: 'a3' }

    const r3 = rowInEmptySpace(content, DEFAULT_BOARD_PAGE_ID, [square, square, square, square])
    for (const obstacle of [content.notes.personNote, movedTake, content.sections.s1, content.sections.s2])
      expect(overlaps(r3.section, obstacle)).toBe(false)

    expect({ x: content.notes.personNote.x, y: content.notes.personNote.y }).toEqual(savedNote)
    expect({ x: content.pictures.personUpload.x, y: content.pictures.personUpload.y }).toEqual(savedUpload)
    expect({ x: content.pictures['r1-1'].x, y: content.pictures['r1-1'].y }).toEqual(manualPos)
  })
})
