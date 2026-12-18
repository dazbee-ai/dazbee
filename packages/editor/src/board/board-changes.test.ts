import { describe, expect, it } from 'vitest'

import { BoardState, validateBoardChangeSet } from '@dazbee/doc/board-sync'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { blankBoardContent, BOARD_SYNC_LIMITS, type BoardChange, type BoardContent } from '@dazbee/schema'

import {
  buildDeleteChanges,
  buildDeletePageChanges,
  buildDuplicatePageChanges,
  buildMoveToPageChanges,
  materializePagesChanges,
} from './board-changes.ts'
import {
  boardWorldBounds,
  commentPlace,
  connectableWorldBoxes,
  hitTestBoard,
  itemsInMarquee,
  itemsOnPage,
  sectionBoxes,
  stackOf,
} from './board-layout.ts'
import { buildMoveChanges, buildResizeChanges, movableTargets } from './board-moves.ts'
import { buildPullColoursChanges, mainColours, samplePixels } from './pull-colours.ts'

const ck = await loadCanvasKit()

describe('board-changes', () => {
  const pin = (targetId = 'b') => ({
    x: 20,
    y: 10,
    targetId,
    pageId: 'p1',
    author: 'Ann',
    text: 'Nice',
    createdAt: '2026-12-06T00:00:00.000Z',
  })

  /** Section s1 at (0, 0) 600×400 holding picture a; picture b and note n outside it, to its right. */
  function board(): BoardContent {
    return {
      ...blankBoardContent(),
      sections: { s1: { title: 'Picnic', x: 0, y: 0, width: 600, height: 400, order: 'a0', pageId: 'p1' } },
      pictures: {
        a: {
          name: 'A',
          x: 50,
          y: 80,
          width: 200,
          height: 200,
          order: 'a0',
          pageId: 'p1',
          sectionId: 's1',
          assetId: 'x',
        },
        b: { name: 'B', x: 800, y: 80, width: 200, height: 200, order: 'a1', pageId: 'p1', assetId: 'y' },
      },
      notes: { n: { x: 1100, y: 80, width: 200, height: 160, order: 'a2', text: 'Hi', pageId: 'p1' } },
    }
  }

  function applied(content: BoardContent, changes: BoardChange[]): BoardContent {
    const state = BoardState.fromRecords(content)
    const overlay = state.overlay()
    const issue = validateBoardChangeSet(overlay, overlay.apply(changes, 'strict'), BOARD_SYNC_LIMITS)
    if (issue) throw new Error(issue.words)
    overlay.commit()
    return state.toContent()
  }

  describe('movableTargets & buildMoveChanges', () => {
    it('carries section children, drops into/out of sections, stacks on top, and grows section only when poking out', () => {
      const content = board()
      expect(movableTargets(content, ['s1']).map((t) => [t.id, t.carriedBy])).toEqual([
        ['s1', undefined],
        ['a', 's1'],
      ])
      if (content.pictures.b) content.pictures.b.order = 'Zz'
      if (content.notes.n) content.notes.n.order = 'a5'
      const into = applied(content, buildMoveChanges(content, ['b'], -700, 0))
      expect(into.pictures.b).toMatchObject({ x: 100, sectionId: 's1' })
      expect(stackOf(itemsOnPage(into, 'p1')).at(-1)?.id).toBe('b')

      expect(applied(board(), buildMoveChanges(board(), ['a'], 700, 300)).pictures.a?.sectionId).toBeUndefined()
      // Poking out past s1's right edge grows s1; staying inside leaves s1 untouched.
      const grown = applied(board(), buildMoveChanges(board(), ['a'], 400, 0))
      expect(grown.pictures.a).toMatchObject({ x: 450, sectionId: 's1' })
      expect(grown.sections.s1).toMatchObject({ x: 0, y: 0, width: 650 + 32 })
      expect(buildMoveChanges(board(), ['a'], 10, 0).some((c) => c.op === 'set' && c.value.part === 'section')).toBe(
        false,
      )
    })

    it('moves sections with children, carries pinned comments, and skips locked items/sections', () => {
      const content: BoardContent = { ...board(), comments: { c1: pin('b') } }
      const movedSec = applied(content, buildMoveChanges(content, ['s1'], 30, 40))
      expect(movedSec.sections.s1).toMatchObject({ x: 30, y: 40 })
      expect(movedSec.pictures.a).toMatchObject({ x: 80, y: 120, sectionId: 's1' })

      const movedPic = applied(content, buildMoveChanges(content, ['b'], 100, 50))
      const comment = movedPic.comments.c1
      if (!comment) throw new Error('no comment')
      expect(commentPlace(comment, connectableWorldBoxes(itemsOnPage(movedPic, 'p1')))).toEqual({
        x: 920,
        y: 140,
      })

      if (content.pictures.b) content.pictures.b.locked = true
      if (content.sections.s1) content.sections.s1.locked = true
      expect(movableTargets(content, ['b', 'n']).map((t) => t.id)).toEqual(['n'])
      expect(buildMoveChanges(content, ['s1'], 30, 40)).toEqual([])
    })
  })

  describe('buildStackChanges, buildDeleteChanges & buildCreateSectionChanges', () => {
    it('deletes dangling connectors and unpins comments onto the board at their world position', () => {
      const content: BoardContent = {
        ...board(),
        connectors: { k1: { from: 'b', to: 'n', order: 'a0', pageId: 'p1' } },
        comments: { c1: pin('b') },
      }
      const next = applied(content, buildDeleteChanges(content, ['b']))
      expect(next.connectors.k1).toBeUndefined()
      expect(next.comments.c1).toMatchObject({ x: 820, y: 90 })
      expect(next.comments.c1?.targetId).toBeUndefined()
    })
  })

  describe('page changes & buildCopyChanges', () => {
    it('moves items/comments across pages dropping cross-page connectors, duplicates/deletes pages, and materializes legacy pages', () => {
      const content: BoardContent = {
        ...board(),
        pages: { p1: { name: 'Page 1', order: 'a0' }, p2: { name: 'Page 2', order: 'a1' } },
        connectors: { k1: { from: 'b', to: 'n', order: 'a0', pageId: 'p1' } },
        comments: { c1: pin('b') },
      }
      if (content.pictures.a) content.pictures.a.ai = { state: 'ready', versions: [], prompt: 'Lake' }

      const moved = applied(content, buildMoveToPageChanges(content, ['b'], 'p2'))
      expect(moved.pictures.b?.pageId).toBe('p2')
      expect(moved.comments.c1?.pageId).toBe('p2')
      expect(moved.connectors.k1).toBeUndefined()

      let n = 0
      const dup = applied(
        content,
        buildDuplicatePageChanges(content, 'p1', 'p3', 'Copy', 'a2', () => `c${++n}`),
      )
      const copyA = itemsOnPage(dup, 'p3').pictures.find(([, p]) => p.name === 'A')?.[1]
      expect(copyA).toMatchObject({ assetId: 'x', sectionId: 'c1' })
      expect(copyA?.ai).toBeUndefined()
      expect(itemsOnPage(dup, 'p3').connectors).toHaveLength(1)

      const del = applied(content, buildDeletePageChanges(content, 'p1'))
      expect(buildDeletePageChanges(del, 'p2')).toEqual([])

      const legacy: BoardContent = {
        pages: {},
        sections: { s1: { title: 'Legacy', x: 0, y: 0, width: 300, height: 300, order: 'a0' } },
        pictures: {
          t1: { name: 'T', x: 0, y: 0, width: 200, height: 200, order: 'a0', sectionId: 's1', assetId: 'x' },
        },
        notes: {},
        connectors: {},
        comments: {},
      }
      const mat = applied(legacy, [
        ...materializePagesChanges(legacy),
        { op: 'create', part: 'page', id: 'p2', record: { name: 'Page 2', order: 'Z0' } },
      ])
      expect(itemsOnPage(mat, 'p1').pictures.map(([id]) => id)).toEqual(['t1'])
      expect(itemsOnPage(mat, 'p2').pictures).toEqual([])
    })
  })

  describe('buildResizeChanges', () => {
    it('grows parent section when resizing a picture and clamps pictures (keeping ratio) and notes to schema limits', () => {
      const grown = applied(
        board(),
        buildResizeChanges(board(), 'picture', 'a', { x: 50, y: 80, width: 400, height: 400 }),
      )
      expect(grown.pictures.a).toMatchObject({ width: 400, height: 400, sectionId: 's1' })
      expect(grown.sections.s1).toMatchObject({ height: 80 + 400 + 56 })

      const pic = applied(
        board(),
        buildResizeChanges(board(), 'picture', 'b', { x: 800, y: 80, width: 16000, height: 8000 }),
      )
      expect(pic.pictures.b).toMatchObject({ width: 8192, height: 4096 })
      const note = applied(
        board(),
        buildResizeChanges(board(), 'note', 'n', { x: 1100, y: 80, width: 3000, height: 500 }),
      )
      expect(note.notes.n).toMatchObject({ width: 2048, height: 500 })

      // Locked items refuse resize changes
      const locked = board()
      if (locked.pictures.a) locked.pictures.a.locked = true
      if (locked.notes.n) locked.notes.n.locked = true
      if (locked.sections.s1) locked.sections.s1.locked = true
      expect(buildResizeChanges(locked, 'picture', 'a', { x: 0, y: 0, width: 300, height: 300 })).toEqual([])
      expect(buildResizeChanges(locked, 'note', 'n', { x: 0, y: 0, width: 300, height: 300 })).toEqual([])
      expect(buildResizeChanges(locked, 'section', 's1', { x: 0, y: 0, width: 900, height: 500 })).toEqual([])
    })
  })
})

describe('board-layout', () => {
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
})

describe('pull-colours', () => {
  const pixels = (runs: readonly [readonly [number, number, number, number], number][]) =>
    new Uint8Array(runs.flatMap(([rgba, n]) => Array.from({ length: n }, () => [...rgba]).flat()))

  describe('mainColours & samplePixels', () => {
    it('ranks opaque dominant colours, skips transparent pixels, and downsamples PNG bytes via CanvasKit', () => {
      expect(
        mainColours(
          pixels([
            [[242, 179, 61, 255], 40],
            [[46, 94, 58, 255], 30],
            [[246, 235, 217, 255], 15],
            [[200, 85, 61, 255], 10],
            [[31, 42, 68, 255], 5],
          ]),
        ),
      ).toEqual(['#F2B33D', '#2E5E3A', '#F6EBD9', '#C8553D', '#1F2A44'])
      expect(
        mainColours(
          pixels([
            [[255, 0, 0, 255], 4],
            [[0, 0, 255, 0], 100],
          ]),
        ),
      ).toEqual(['#FF0000'])
      expect(mainColours(new Uint8Array())).toEqual([])
      expect(mainColours(pixels([[[255, 0, 0, 255], 4]]), 0)).toEqual([])
      expect(mainColours(pixels([[[255, 0, 0, 255], 4]]), -2)).toEqual([])

      const surface = ck.MakeSurface(200, 100)
      if (!surface) throw new Error('no surface')
      const paint = new ck.Paint()
      paint.setColor(ck.Color(46, 94, 58, 1))
      surface.getCanvas().drawRect(ck.XYWHRect(0, 0, 200, 100), paint)
      const png = surface.makeImageSnapshot().encodeToBytes()
      if (!png) throw new Error('no png')
      const sampled = samplePixels(ck, png)
      expect(sampled?.length).toBe(64 * 32 * 4)
      expect(mainColours(sampled ?? new Uint8Array())).toEqual(['#2E5E3A'])
      expect(samplePixels(ck, new Uint8Array([1, 2, 3]))).toBeNull()
    })
  })

  describe('buildPullColoursChanges', () => {
    it('places swatches beside the picture in its section and returns empty for a missing id', () => {
      const content: BoardContent = {
        ...blankBoardContent(),
        pictures: {
          p: {
            x: 100,
            y: 50,
            width: 300,
            height: 200,
            order: 'a0',
            name: 'P',
            assetId: 'x',
            pageId: 'p1',
            sectionId: 's1',
          },
        },
        sections: { s1: { title: 'S', order: 'a0', pageId: 'p1', x: 0, y: 0, width: 1200, height: 600 } },
      }
      let n = 0
      const made = buildPullColoursChanges(content, 'p', ['#F2B33D', '#2E5E3A'], () => `w${++n}`)
      const state = BoardState.fromRecords(content)
      state.apply(made.changes as BoardChange[], 'strict')
      const after = state.toContent()
      expect(made.ids).toEqual(['w1', 'w2'])
      expect(after.notes.w1).toMatchObject({
        kind: 'swatch',
        ink: '#F2B33D',
        x: 420,
        y: 50,
        width: 72,
        sectionId: 's1',
      })
      expect(after.notes.w2).toMatchObject({ ink: '#2E5E3A', x: 502 })
      expect(buildPullColoursChanges(content, 'gone', ['#000000'], () => 'x').changes).toEqual([])
    })
  })
})
