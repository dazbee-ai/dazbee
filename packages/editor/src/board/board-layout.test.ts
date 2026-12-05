import { describe, expect, it } from 'vitest'

import { BoardState, validateBoardChangeSet } from '@dazbee/doc/board-sync'
import { blankBoardContent, BOARD_SYNC_LIMITS, type BoardContent } from '@dazbee/schema'

import {
  buildCreateSectionChanges,
  buildDeleteChanges,
  buildDeletePageChanges,
  buildDuplicatePageChanges,
  buildMoveChanges,
  buildMoveToPageChanges,
  materializePagesChanges,
} from './board-changes.ts'
import {
  boardWorldBounds,
  DEFAULT_NOTE_SIZE,
  hitTestBoard,
  itemsInMarquee,
  itemsOnPage,
  noteSizeAt,
  sectionBoxes,
} from './board-layout.ts'

function sampleBoard(): BoardContent {
  const base = blankBoardContent()
  return {
    ...base,
    pages: {
      p1: { name: 'Page 1', order: 'a0' },
      p2: { name: 'Page 2', order: 'a1' },
    },
    sections: {
      s1: { title: 'Summer', order: 'a0', pageId: 'p1' },
    },
    takes: {
      t1: {
        name: 'Take 1',
        x: 100,
        y: 120,
        width: 240,
        height: 300,
        order: 'a0',
        pageId: 'p1',
        sectionId: 's1',
        state: 'ready',
        assetId: 'asset-1',
        versions: [],
      },
      t2: {
        name: 'Take 2',
        x: 500,
        y: 120,
        width: 240,
        height: 300,
        order: 'a1',
        pageId: 'p2',
        state: 'ready',
        assetId: 'asset-2',
        versions: [],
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
    if (content.takes.t1) delete content.takes.t1.pageId
    const p1 = itemsOnPage(content, 'p1')
    const p2 = itemsOnPage(content, 'p2')
    expect(p1.takes.map(([id]) => id)).toEqual(['t1'])
    expect(p2.takes.map(([id]) => id)).toEqual(['t2'])
  })

  it('computes section bounds, hit-tests in z-order, and finds marquee intersections', () => {
    const content = sampleBoard()
    const page = itemsOnPage(content, 'p1')
    const sections = sectionBoxes(page)
    expect(sections).toHaveLength(1)
    expect(sections[0]?.rect.x).toBeLessThan(100)
    expect(boardWorldBounds(page, sections).width).toBeGreaterThan(240)

    const camera = { x: 0, y: 0, zoom: 1 }
    expect(hitTestBoard(page, { x: 150, y: 200 }, { x: 150, y: 200 }, camera, sections)).toEqual({
      kind: 'take',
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

    // Move
    const move = buildMoveChanges(content, ['t1'], 40, -20)
    expect(move).toHaveLength(2)

    // Group into new section
    const createSec = buildCreateSectionChanges(content, 'p1', 's2', 'New Direction', ['n1'])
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
    expect(itemsOnPage(state.toContent(), 'p3').takes).toHaveLength(1)
    expect(itemsOnPage(state.toContent(), 'p3').connectors).toHaveLength(1)

    // Move item across pages drops cross-page connector c1
    const movePage = buildMoveToPageChanges(content, ['t1'], 'p2')
    const state2 = BoardState.fromRecords(content)
    const ov2 = state2.overlay()
    const touched2 = ov2.apply(movePage, 'strict')
    expect(validateBoardChangeSet(ov2, touched2, BOARD_SYNC_LIMITS)).toBeUndefined()
    ov2.commit()
    expect(state2.toContent().takes.t1?.pageId).toBe('p2')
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
      sections: { s1: { title: 'Legacy', order: 'a0' } },
      takes: {
        t1: {
          name: 'Legacy take',
          x: 0,
          y: 0,
          width: 200,
          height: 200,
          order: 'a0',
          sectionId: 's1',
          state: 'ready',
          versions: [],
        },
      },
      refs: {},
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
    expect(itemsOnPage(next, 'p1').takes.map(([id]) => id)).toEqual(['t1'])
    expect(itemsOnPage(next, 'p2').takes).toEqual([])
  })
})

describe('noteSizeAt', () => {
  it('makes a note that shows at the default size on screen at the zoom it is made at', () => {
    expect(noteSizeAt(1)).toEqual(DEFAULT_NOTE_SIZE)
    expect(noteSizeAt(0.25)).toEqual({ width: 880, height: 720 })
  })

  it('never makes a note larger than the schema keeps', () => {
    expect(noteSizeAt(0.01).width).toBe(2048)
  })
})
