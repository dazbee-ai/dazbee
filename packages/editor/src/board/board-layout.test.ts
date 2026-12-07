import { describe, expect, it } from 'vitest'

import { blankBoardContent, type BoardContent, byCodeUnits } from '@dazbee/schema'

import { nextStackOrder } from './board-changes.ts'
import {
  boardWorldBounds,
  connectorMiddle,
  DEFAULT_NOTE_SIZE,
  dotGrid,
  hitTestBoard,
  idsOnBoard,
  itemsInMarquee,
  itemsOnPage,
  nameScreenSize,
  noteSizeAt,
  PICKED_NAME_SIZE,
  SECTION_NAME_SIZE,
  sectionBoxes,
  sectionNameAt,
  sectionNameBox,
  stackOf,
} from './board-layout.ts'

const CAM = { x: 0, y: 0, zoom: 1 }

function sampleBoard(): BoardContent {
  return {
    ...blankBoardContent(),
    pages: { p1: { name: 'Page 1', order: 'a0' }, p2: { name: 'Page 2', order: 'a1' } },
    sections: { s1: { title: 'Summer', x: 68, y: 56, width: 304, height: 420, order: 'a0', pageId: 'p1' } },
    pictures: {
      t1: {
        name: 'Take 1',
        x: 100,
        y: 120,
        width: 240,
        height: 300,
        order: 'a0',
        pageId: 'p1',
        sectionId: 's1',
        assetId: 'asset-1',
        ai: { state: 'ready', versions: [] },
      },
      t2: { name: 'Take 2', x: 500, y: 120, width: 240, height: 300, order: 'a1', pageId: 'p2', assetId: 'asset-2' },
    },
    notes: { n1: { x: 400, y: 200, width: 180, height: 140, order: 'a0', text: 'Try bright sun', pageId: 'p1' } },
    connectors: { c1: { from: 't1', to: 'n1', order: 'a0', pageId: 'p1' } },
  }
}

describe('itemsOnPage, sectionBoxes, hitTestBoard & itemsInMarquee', () => {
  it('filters by page (defaulting omitted pageId to first page), reads section boxes, hit-tests, and finds marquee items', () => {
    const content = sampleBoard()
    delete content.pictures.t1?.pageId
    const page = itemsOnPage(content, 'p1')
    expect(page.pictures.map(([id]) => id)).toEqual(['t1'])
    expect(itemsOnPage(content, 'p2').pictures.map(([id]) => id)).toEqual(['t2'])

    const sections = sectionBoxes(page)
    expect(sections).toEqual([
      { id: 's1', section: content.sections.s1, rect: { x: 68, y: 56, width: 304, height: 420 }, childIds: ['t1'] },
    ])
    expect(boardWorldBounds(page, sections).width).toBeGreaterThan(240)
    expect(hitTestBoard(page, { x: 150, y: 200 }, { x: 150, y: 200 }, CAM, sections)).toEqual({
      kind: 'picture',
      id: 't1',
    })
    expect(hitTestBoard(page, { x: 450, y: 250 }, { x: 450, y: 250 }, CAM, sections)).toEqual({
      kind: 'note',
      id: 'n1',
    })
    expect(itemsInMarquee(page, { x: 80, y: 100, width: 550, height: 350 })).toEqual(['t1', 'n1'])
  })

  it('hides resolved comment pins from hit-testing and page bounds unless explicitly open', () => {
    const content = sampleBoard()
    const base = { pageId: 'p1', author: 'Dev', createdAt: '2026-12-07T10:00:00Z' }
    content.comments = {
      openPin: { ...base, x: 40, y: 50, targetId: 't1', text: 'Open' },
      resolvedPin: { ...base, x: 80, y: 90, targetId: 't1', text: 'Done', resolved: true },
      farResolved: { ...base, x: 5000, y: 5000, text: 'Far', resolved: true },
    }
    const page = itemsOnPage(content, 'p1')
    const sections = sectionBoxes(page)
    expect(hitTestBoard(page, { x: 140, y: 170 }, { x: 140, y: 170 }, CAM, sections)).toEqual({
      kind: 'comment',
      id: 'openPin',
    })
    expect(hitTestBoard(page, { x: 180, y: 210 }, { x: 180, y: 210 }, CAM, sections)).toEqual({
      kind: 'picture',
      id: 't1',
    })
    expect(hitTestBoard(page, { x: 180, y: 210 }, { x: 180, y: 210 }, CAM, sections, 'resolvedPin')).toEqual({
      kind: 'comment',
      id: 'resolvedPin',
    })
    const bounds = boardWorldBounds(page, sections)
    expect(bounds.x + bounds.width).toBeLessThan(2000)
  })
})

describe('idsOnBoard', () => {
  it('drops ids deleted by undo or another tab', () => {
    expect(idsOnBoard(sampleBoard(), ['n1', 'gone', 's1'])).toEqual(['n1', 's1'])
  })
})

describe('nameScreenSize & sectionNameAt', () => {
  it('clamps section and picked label sizes across extreme zooms and hit-tests section titles above their box', () => {
    expect([0.001, 0.1, 0.75, 1, 4].map((z) => nameScreenSize(SECTION_NAME_SIZE, z))).toEqual([11, 11, 12, 16, 20])
    expect([0, 0.1, 1, 4].map((z) => nameScreenSize(PICKED_NAME_SIZE, z))).toEqual([10, 10, 12, 16])

    const page = itemsOnPage(sampleBoard(), 'p1')
    const sections = sectionBoxes(page)
    const rect = sections[0]?.rect
    if (!rect) throw new Error('no section')
    const cam = { x: 0, y: 0, zoom: 0.1 }
    const box = sectionNameBox(rect, cam)
    expect(box.height).toBeCloseTo(11 * 1.3)
    expect(box.y + box.height).toBeLessThan(rect.y * 0.1)
    expect(sectionNameAt(sections, cam, { x: box.x + 1, y: box.y + box.height / 2 })).toBe('s1')
    expect(sectionNameAt(sections, cam, { x: box.x + 1, y: box.y - 2 })).toBeNull()
    expect(hitTestBoard(page, { x: 0, y: 0 }, { x: box.x + 1, y: box.y + 2 }, cam, sections)).toEqual({
      kind: 'section',
      id: 's1',
    })
  })
})

describe('dotGrid & noteSizeAt & connectorMiddle', () => {
  it('computes dot spacing/offset with min-gap cutoff, clamped note sizes, and curve midpoints', () => {
    expect(dotGrid(CAM)).toEqual({ step: 28, x: 0, y: 0 })
    const grid = dotGrid({ x: -30, y: 10, zoom: 2 })
    expect(grid?.step).toBe(56)
    expect(grid?.x).toBeCloseTo(26)
    expect(grid?.y).toBeCloseTo(10)
    expect(dotGrid({ x: 0, y: 0, zoom: 0.35 })).toBeNull()
    expect(dotGrid({ x: 0, y: 0, zoom: 0.36 })).not.toBeNull()

    expect(noteSizeAt(1)).toEqual(DEFAULT_NOTE_SIZE)
    expect(noteSizeAt(0.25)).toEqual({ width: 880, height: 496 })
    expect(noteSizeAt(0.01).width).toBe(2048)

    expect(
      connectorMiddle({ from: { x: 0, y: 0 }, c1: { x: 40, y: 0 }, c2: { x: 60, y: 100 }, to: { x: 100, y: 100 } }),
    ).toEqual({ x: 50, y: 50 })
  })
})

describe('stackOf & nextStackOrder', () => {
  it('orders pictures and notes across kinds and places newly stacked items on top', () => {
    const board = sampleBoard()
    if (board.notes.n1) board.notes.n1.order = 'a5'
    const order = nextStackOrder(board)
    expect(byCodeUnits(order, 'a5')).toBe(1)
    board.pictures.r1 = { name: 'Ref', x: 420, y: 220, width: 100, height: 80, order, assetId: 'asset-3', pageId: 'p1' }
    const page = itemsOnPage(board, 'p1')
    expect(stackOf(page).map((item) => item.id)).toEqual(['t1', 'n1', 'r1'])
    expect(hitTestBoard(page, { x: 450, y: 250 }, { x: 450, y: 250 }, CAM, sectionBoxes(page))).toEqual({
      kind: 'picture',
      id: 'r1',
    })
  })
})
