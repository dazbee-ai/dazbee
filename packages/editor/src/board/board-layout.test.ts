import { describe, expect, it } from 'vitest'

import { BoardState, validateBoardChangeSet } from '@dazbee/doc/board-sync'
import { blankBoardContent, BOARD_SYNC_LIMITS, type BoardContent, byCodeUnits } from '@dazbee/schema'

import {
  buildCreateSectionChanges,
  buildDeleteChanges,
  buildDeletePageChanges,
  buildDuplicatePageChanges,
  buildMoveToPageChanges,
  materializePagesChanges,
  nextStackOrder,
} from './board-changes.ts'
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
import { buildMoveChanges } from './board-moves.ts'

function sampleBoard(): BoardContent {
  const base = blankBoardContent()
  return {
    ...base,
    pages: {
      p1: { name: 'Page 1', order: 'a0' },
      p2: { name: 'Page 2', order: 'a1' },
    },
    sections: {
      s1: { title: 'Summer', x: 68, y: 56, width: 304, height: 420, order: 'a0', pageId: 'p1' },
    },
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
      t2: {
        name: 'Take 2',
        x: 500,
        y: 120,
        width: 240,
        height: 300,
        order: 'a1',
        pageId: 'p2',
        assetId: 'asset-2',
      },
    },
    notes: {
      n1: { x: 400, y: 200, width: 180, height: 140, order: 'a0', text: 'Try bright sun', pageId: 'p1' },
    },
    connectors: {
      c1: { from: 't1', to: 'n1', order: 'a0', pageId: 'p1' },
    },
  }
}

describe('board-layout', () => {
  it('filters items by page and falls back legacy omitted pageId to the first page', () => {
    const content = sampleBoard()
    if (content.pictures.t1) delete content.pictures.t1.pageId
    const p1 = itemsOnPage(content, 'p1')
    const p2 = itemsOnPage(content, 'p2')
    expect(p1.pictures.map(([id]) => id)).toEqual(['t1'])
    expect(p2.pictures.map(([id]) => id)).toEqual(['t2'])
  })

  it('reads section boxes as stored, hit-tests in z-order, and finds marquee intersections', () => {
    const content = sampleBoard()
    const page = itemsOnPage(content, 'p1')
    const sections = sectionBoxes(page)
    expect(sections).toEqual([
      { id: 's1', section: content.sections.s1, rect: { x: 68, y: 56, width: 304, height: 420 }, childIds: ['t1'] },
    ])
    expect(boardWorldBounds(page, sections).width).toBeGreaterThan(240)

    const camera = { x: 0, y: 0, zoom: 1 }
    expect(hitTestBoard(page, { x: 150, y: 200 }, { x: 150, y: 200 }, camera, sections)).toEqual({
      kind: 'picture',
      id: 't1',
    })
    expect(hitTestBoard(page, { x: 450, y: 250 }, { x: 450, y: 250 }, camera, sections)).toEqual({
      kind: 'note',
      id: 'n1',
    })
    expect(itemsInMarquee(page, { x: 80, y: 100, width: 550, height: 350 })).toEqual(['t1', 'n1'])
  })

  it('builds valid move, group-into-section, delete (cleaning dangling connectors), duplicate-page, delete-page, and move-to-page changes', () => {
    const content = sampleBoard()

    // Move, staying in its section
    const move = buildMoveChanges(content, ['t1'], 10, -5)
    expect(move).toHaveLength(2)

    // Group into new section
    const createSec = buildCreateSectionChanges(
      content,
      'p1',
      's2',
      'New Direction',
      ['n1'],
      { x: 0, y: 0 },
      {
        width: 10,
        height: 10,
      },
    )
    expect(createSec).toHaveLength(2)

    // Delete take cleans up connector c1
    const delTake = buildDeleteChanges(content, ['t1'])
    expect(delTake.some((c) => c.op === 'delete' && c.part === 'connector' && c.id === 'c1')).toBe(true)

    // Duplicate page produces valid state under validateBoardChangeSet
    let seq = 1
    const dupChanges = buildDuplicatePageChanges(content, 'p1', 'p3', 'Page 1 copy', 'a2', () => `copy-${seq++}`)
    const state = BoardState.fromRecords(content)
    const overlay = state.overlay()
    const touched = overlay.apply(dupChanges, 'strict')
    expect(validateBoardChangeSet(overlay, touched, BOARD_SYNC_LIMITS)).toBeUndefined()
    overlay.commit()
    expect(itemsOnPage(state.toContent(), 'p3').pictures).toHaveLength(1)
    expect(itemsOnPage(state.toContent(), 'p3').connectors).toHaveLength(1)

    // Move item across pages drops cross-page connector c1
    const movePage = buildMoveToPageChanges(content, ['t1'], 'p2')
    const state2 = BoardState.fromRecords(content)
    const ov2 = state2.overlay()
    const touched2 = ov2.apply(movePage, 'strict')
    expect(validateBoardChangeSet(ov2, touched2, BOARD_SYNC_LIMITS)).toBeUndefined()
    ov2.commit()
    expect(state2.toContent().pictures.t1?.pageId).toBe('p2')
    expect(state2.toContent().connectors.c1).toBeUndefined()

    // Delete page removes page and all its items atomically, and refuses deleting the last page
    const delPage = buildDeletePageChanges(content, 'p1')
    const state3 = BoardState.fromRecords(content)
    const ov3 = state3.overlay()
    const touched3 = ov3.apply(delPage, 'strict')
    expect(validateBoardChangeSet(ov3, touched3, BOARD_SYNC_LIMITS)).toBeUndefined()
    ov3.commit()
    expect(buildDeletePageChanges(state3.toContent(), 'p2')).toEqual([])
  })

  it('stamps pageId onto legacy records when materializing pages: {} so reordering a new page cannot steal Page 1 items', () => {
    const legacy: BoardContent = {
      pages: {},
      sections: { s1: { title: 'Legacy', x: 0, y: 0, width: 300, height: 300, order: 'a0' } },
      pictures: {
        t1: {
          name: 'Legacy take',
          x: 0,
          y: 0,
          width: 200,
          height: 200,
          order: 'a0',
          sectionId: 's1',
          assetId: 'asset-1',
        },
      },
      notes: {},
      connectors: {},
      comments: {},
    }
    const state = BoardState.fromRecords(legacy)
    const ov = state.overlay()
    const changes = [
      ...materializePagesChanges(legacy),
      { op: 'create' as const, part: 'page' as const, id: 'p2', record: { name: 'Page 2', order: 'Z0' } },
    ]
    const touched = ov.apply(changes, 'strict')
    expect(validateBoardChangeSet(ov, touched, BOARD_SYNC_LIMITS)).toBeUndefined()
    ov.commit()
    const next = state.toContent()
    expect(itemsOnPage(next, 'p1').pictures.map(([id]) => id)).toEqual(['t1'])
    expect(itemsOnPage(next, 'p2').pictures).toEqual([])
  })
})

describe('idsOnBoard', () => {
  it('keeps the picked ids of items still on the board, and drops one an undo or another tab deleted', () => {
    const content: BoardContent = {
      ...blankBoardContent(),
      notes: { n1: { x: 0, y: 0, width: 200, height: 120, order: 'a0', text: '' } },
      sections: { s1: { title: 'Ideas', x: 0, y: 0, width: 400, height: 300, order: 'a0' } },
    }
    expect(idsOnBoard(content, ['n1', 'gone', 's1'])).toEqual(['n1', 's1'])
  })
})

describe('nameScreenSize', () => {
  it('keeps a section name between 11 and 20 px on screen at 10%, 100% and 400%, growing with zoom between', () => {
    expect(nameScreenSize(SECTION_NAME_SIZE, 0.1)).toBe(11)
    expect(nameScreenSize(SECTION_NAME_SIZE, 1)).toBe(16)
    expect(nameScreenSize(SECTION_NAME_SIZE, 4)).toBe(20)
    expect(nameScreenSize(SECTION_NAME_SIZE, 0.75)).toBe(12)
  })

  it('keeps the picked name between 10 and 16 px on screen at 10%, 100% and 400%', () => {
    expect(nameScreenSize(PICKED_NAME_SIZE, 0.1)).toBe(10)
    expect(nameScreenSize(PICKED_NAME_SIZE, 1)).toBe(12)
    expect(nameScreenSize(PICKED_NAME_SIZE, 4)).toBe(16)
  })

  it('never hides a name, however far out the board is zoomed', () => {
    expect(nameScreenSize(SECTION_NAME_SIZE, 0.001)).toBeGreaterThan(0)
    expect(nameScreenSize(PICKED_NAME_SIZE, 0)).toBe(10)
  })
})

describe('dotGrid', () => {
  it('puts a dot every 28 world units, the first at the camera offset within a step', () => {
    expect(dotGrid({ x: 0, y: 0, zoom: 1 })).toEqual({ step: 28, x: 0, y: 0 })
    const grid = dotGrid({ x: -30, y: 10, zoom: 2 })
    expect(grid?.step).toBe(56)
    expect(grid?.x).toBeCloseTo(26)
    expect(grid?.y).toBeCloseTo(10)
  })

  it('draws no dots when they would sit closer than 10 pixels', () => {
    expect(dotGrid({ x: 0, y: 0, zoom: 0.35 })).toBeNull()
    expect(dotGrid({ x: 0, y: 0, zoom: 0.36 })).not.toBeNull()
  })
})

describe('sectionNameAt', () => {
  it('finds the section whose name, above it, is under the point, at its clamped size', () => {
    const page = itemsOnPage(sampleBoard(), 'p1')
    const sections = sectionBoxes(page)
    const rect = sections[0]?.rect
    if (!rect) throw new Error('no section')
    const camera = { x: 0, y: 0, zoom: 0.1 }
    const box = sectionNameBox(rect, camera)
    expect(box.height).toBeCloseTo(11 * 1.3)
    expect(box.y + box.height).toBeLessThan(rect.y * 0.1)
    expect(sectionNameAt(sections, camera, { x: box.x + 1, y: box.y + box.height / 2 })).toBe('s1')
    expect(sectionNameAt(sections, camera, { x: box.x + 1, y: box.y - 2 })).toBeNull()
    expect(hitTestBoard(page, { x: 0, y: 0 }, { x: box.x + 1, y: box.y + 2 }, camera, sections)).toEqual({
      kind: 'section',
      id: 's1',
    })
  })
})

describe('noteSizeAt', () => {
  it('makes a note that shows at the default size on screen at the zoom it is made at', () => {
    expect(noteSizeAt(1)).toEqual(DEFAULT_NOTE_SIZE)
    expect(noteSizeAt(0.25)).toEqual({ width: 880, height: 496 })
  })

  it('never makes a note larger than the schema keeps', () => {
    expect(noteSizeAt(0.01).width).toBe(2048)
  })
})

describe('stackOf', () => {
  it('stacks pictures and notes by their order across kinds, so a picture added after a note sits over it', () => {
    const board = sampleBoard()
    board.pictures.r1 = {
      name: 'Ref',
      x: 420,
      y: 220,
      width: 100,
      height: 80,
      order: 'a2',
      assetId: 'asset-3',
      pageId: 'p1',
    }
    const page = itemsOnPage(board, 'p1')
    expect(stackOf(page).map((item) => item.id)).toEqual(['n1', 't1', 'r1'])
    const camera = { x: 0, y: 0, zoom: 1 }
    expect(hitTestBoard(page, { x: 450, y: 250 }, { x: 450, y: 250 }, camera, sectionBoxes(page))).toEqual({
      kind: 'picture',
      id: 'r1',
    })
  })
})

describe('nextStackOrder', () => {
  it('puts a new picture after an older note, so it stacks on top of it', () => {
    const board = sampleBoard()
    board.notes = { n9: { x: 400, y: 200, width: 180, height: 140, order: 'a5', text: 'Old', pageId: 'p1' } }
    const order = nextStackOrder(board)
    expect(byCodeUnits(order, 'a5')).toBe(1)
    board.pictures.r1 = { name: 'Ref', x: 0, y: 0, width: 10, height: 10, order, assetId: 'asset-3', pageId: 'p1' }
    expect(stackOf(itemsOnPage(board, 'p1')).at(-1)?.id).toBe('r1')
  })
})

describe('connectorMiddle', () => {
  it('is the middle of the curve, where its label sits', () => {
    const curve = { from: { x: 0, y: 0 }, c1: { x: 40, y: 0 }, c2: { x: 60, y: 100 }, to: { x: 100, y: 100 } }
    expect(connectorMiddle(curve)).toEqual({ x: 50, y: 50 })
  })
})

describe('comment pin visibility & hit-testing', () => {
  it('hides resolved comment pins from hit-testing and page bounds unless currently open for inspection', () => {
    const content = sampleBoard()
    content.comments = {
      openPin: {
        x: 40,
        y: 50,
        targetId: 't1',
        pageId: 'p1',
        author: 'Dev User',
        text: 'Open thread',
        createdAt: '2026-12-07T10:00:00Z',
      },
      resolvedPin: {
        x: 80,
        y: 90,
        targetId: 't1',
        pageId: 'p1',
        author: 'Dev User',
        text: 'Resolved thread',
        resolved: true,
        createdAt: '2026-12-07T09:00:00Z',
      },
      farResolved: {
        x: 5000,
        y: 5000,
        pageId: 'p1',
        author: 'Dev User',
        text: 'Far away resolved pin',
        resolved: true,
        createdAt: '2026-12-07T08:00:00Z',
      },
    }
    const page = itemsOnPage(content, 'p1')
    const sections = sectionBoxes(page)
    const camera = { x: 0, y: 0, zoom: 1 }

    // Open pin on t1 (100+40, 120+50) is hit
    expect(hitTestBoard(page, { x: 140, y: 170 }, { x: 140, y: 170 }, camera, sections)).toEqual({
      kind: 'comment',
      id: 'openPin',
    })

    // Resolved pin on t1 (100+80, 120+90) is skipped by default, hitting t1 underneath
    expect(hitTestBoard(page, { x: 180, y: 210 }, { x: 180, y: 210 }, camera, sections)).toEqual({
      kind: 'picture',
      id: 't1',
    })

    // Resolved pin IS hit when explicitly open for inspection
    expect(hitTestBoard(page, { x: 180, y: 210 }, { x: 180, y: 210 }, camera, sections, 'resolvedPin')).toEqual({
      kind: 'comment',
      id: 'resolvedPin',
    })

    // Far-away resolved pin does not stretch page world bounds
    const bounds = boardWorldBounds(page, sections)
    expect(bounds.x + bounds.width).toBeLessThan(2000)
  })
})
