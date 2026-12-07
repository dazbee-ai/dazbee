import { describe, expect, it } from 'vitest'

import { BoardState, validateBoardChangeSet } from '@dazbee/doc/board-sync'
import { blankBoardContent, BOARD_SYNC_LIMITS, type BoardChange, type BoardContent } from '@dazbee/schema'

import {
  buildCreateSectionChanges,
  buildDeleteChanges,
  buildDeletePageChanges,
  buildDuplicatePageChanges,
  buildMoveToPageChanges,
  buildStackChanges,
  materializePagesChanges,
} from './board-changes.ts'
import { commentPlace, connectableWorldBoxes, itemsOnPage, stackOf } from './board-layout.ts'
import { buildCopyChanges, buildMoveChanges, buildResizeChanges, movableTargets } from './board-moves.ts'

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
      a: { name: 'A', x: 50, y: 80, width: 200, height: 200, order: 'a0', pageId: 'p1', sectionId: 's1', assetId: 'x' },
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
  const stack = (content: BoardContent) => stackOf(itemsOnPage(content, 'p1')).map((item) => item.id)

  it('reorders picked items to front/back preserving relative order, ignoring sections', () => {
    expect(stack(applied(board(), buildStackChanges(board(), ['b', 'a'], 'front')))).toEqual(['n', 'a', 'b'])
    expect(stack(applied(board(), buildStackChanges(board(), ['n', 'b'], 'back')))).toEqual(['b', 'n', 'a'])
    expect(buildStackChanges(board(), ['s1'], 'front')).toEqual([])
  })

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

  it('creates sections wrapping picked items or centred at empty size', () => {
    const wrapped = applied(
      board(),
      buildCreateSectionChanges(board(), 'p1', 's2', 'Ideas', ['b', 'n'], { x: 0, y: 0 }, { width: 1, height: 1 }),
    )
    expect(wrapped.sections.s2).toMatchObject({ x: 768, y: 16, width: 564, height: 320 })
    expect([wrapped.pictures.b?.sectionId, wrapped.notes.n?.sectionId]).toEqual(['s2', 's2'])

    const empty = applied(
      board(),
      buildCreateSectionChanges(board(), 'p1', 's2', 'Ideas', [], { x: 2000, y: 1000 }, { width: 640, height: 440 }),
    )
    expect(empty.sections.s2).toMatchObject({ x: 1680, y: 780, width: 640, height: 440 })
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
      pictures: { t1: { name: 'T', x: 0, y: 0, width: 200, height: 200, order: 'a0', sectionId: 's1', assetId: 'x' } },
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

  it('copies sections with children, preserves stacking order, and strips AI metadata into target section', () => {
    let n = 0
    const secCopy = buildCopyChanges(board(), ['s1'], 0, 600, () => `copy${++n}`)
    const afterSec = applied(board(), secCopy.changes)
    expect(afterSec.sections[secCopy.copies.get('s1') ?? '']).toMatchObject({ x: 0, y: 600, title: 'Picnic' })
    expect(afterSec.pictures[secCopy.copies.get('a') ?? '']).toMatchObject({
      x: 50,
      y: 680,
      sectionId: secCopy.copies.get('s1'),
    })

    const content = board()
    if (content.pictures.b)
      content.pictures.b = {
        ...content.pictures.b,
        order: 'Zz',
        ai: { state: 'ready', versions: [], prompt: 'Picnic' },
      }
    const picCopy = buildCopyChanges(content, ['a', 'b'], -700, 0, () => `copy${++n}`)
    const afterPic = applied(content, picCopy.changes)
    const copyA = afterPic.pictures[picCopy.copies.get('a') ?? '']
    const copyB = afterPic.pictures[picCopy.copies.get('b') ?? '']
    expect(copyB).toMatchObject({ x: 100, assetId: 'y', sectionId: 's1' })
    expect(copyB?.ai).toBeUndefined()
    expect((copyB?.order ?? '') < (copyA?.order ?? '')).toBe(true)
  })
})

describe('buildResizeChanges', () => {
  it('captures/releases items by centre when resizing sections without stealing other sections’ items', () => {
    const content = board()
    const next = applied(
      content,
      buildResizeChanges(content, 'section', 's1', { x: 200, y: 0, width: 800, height: 400 }),
    )
    expect(next.sections.s1).toMatchObject({ x: 200, width: 800 })
    expect(next.pictures.b?.sectionId).toBe('s1')
    expect(next.pictures.a?.sectionId).toBeUndefined()

    const two = board()
    two.sections.s2 = { title: 'Other', x: 700, y: 0, width: 400, height: 400, order: 'a1', pageId: 'p1' }
    if (two.pictures.b) two.pictures.b.sectionId = 's2'
    if (two.sections.s1) two.sections.s1.order = 'a2'
    const grown = applied(two, buildResizeChanges(two, 'section', 's1', { x: 0, y: 0, width: 1200, height: 400 }))
    expect(grown.pictures.b?.sectionId).toBe('s2')
    expect(grown.notes.n?.sectionId).toBe('s1')
  })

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
