import { describe, expect, it } from 'vitest'

import { BoardState, validateBoardChangeSet } from '@dazbee/doc/board-sync'
import { blankBoardContent, BOARD_SYNC_LIMITS, type BoardChange, type BoardContent } from '@dazbee/schema'

import {
  buildCreateSectionChanges,
  buildDeleteChanges,
  buildDuplicatePageChanges,
  buildMoveToPageChanges,
  buildStackChanges,
} from './board-changes.ts'
import { commentPlace, connectableWorldBoxes, itemsOnPage, stackOf } from './board-layout.ts'
import { buildCopyChanges, buildMoveChanges, buildResizeChanges, movableTargets } from './board-moves.ts'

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

/** `changes` applied to `content` as the sync server applies them, refused when they leave it invalid. */
function applied(content: BoardContent, changes: BoardChange[]): BoardContent {
  const state = BoardState.fromRecords(content)
  const overlay = state.overlay()
  const issue = validateBoardChangeSet(overlay, overlay.apply(changes, 'strict'), BOARD_SYNC_LIMITS)
  if (issue) throw new Error(issue.words)
  overlay.commit()
  return state.toContent()
}

describe('movableTargets', () => {
  it('carries what a picked section holds, and leaves a locked item where it is', () => {
    const content = board()
    expect(movableTargets(content, ['s1']).map((t) => [t.id, t.carriedBy])).toEqual([
      ['s1', undefined],
      ['a', 's1'],
    ])
    if (content.pictures.b) content.pictures.b.locked = true
    expect(movableTargets(content, ['b', 'n']).map((t) => t.id)).toEqual(['n'])
  })
})

describe('buildMoveChanges', () => {
  it('puts a picture dropped with its centre inside a section into it', () => {
    const next = applied(board(), buildMoveChanges(board(), ['b'], -700, 0))
    expect(next.pictures.b).toMatchObject({ x: 100, sectionId: 's1' })
  })

  it('stacks a picture dropped into a section over everything there', () => {
    const content = board()
    if (content.pictures.b) content.pictures.b.order = 'Zz'
    if (content.notes.n) content.notes.n.order = 'a5'
    const next = applied(content, buildMoveChanges(content, ['b'], -800, 0))
    const ordered = stackOf(itemsOnPage(next, 'p1')).map((item) => item.id)
    expect(ordered.at(-1)).toBe('b')
  })

  it('takes a picture dragged out of its section out of it', () => {
    const next = applied(board(), buildMoveChanges(board(), ['a'], 700, 300))
    expect(next.pictures.a?.sectionId).toBeUndefined()
  })

  it('moves a section with what it holds, which stays in it', () => {
    const next = applied(board(), buildMoveChanges(board(), ['s1'], 30, 40))
    expect(next.sections.s1).toMatchObject({ x: 30, y: 40 })
    expect(next.pictures.a).toMatchObject({ x: 80, y: 120, sectionId: 's1' })
  })

  it('leaves a locked section and what it holds in place', () => {
    const content = board()
    if (content.sections.s1) content.sections.s1.locked = true
    expect(buildMoveChanges(content, ['s1'], 30, 40)).toEqual([])
  })

  it('keeps a comment pin on its picture as the picture moves', () => {
    const content: BoardContent = {
      ...board(),
      comments: {
        c1: {
          x: 20,
          y: 10,
          targetId: 'b',
          pageId: 'p1',
          author: 'Ann',
          text: 'Nice',
          createdAt: '2026-12-06T00:00:00.000Z',
        },
      },
    }
    const next = applied(content, buildMoveChanges(content, ['b'], 100, 50))
    const comment = next.comments.c1
    if (!comment) throw new Error('no comment')
    expect(commentPlace(comment, connectableWorldBoxes(itemsOnPage(next, 'p1')))).toEqual({ x: 920, y: 140 })
  })
})

describe('buildStackChanges', () => {
  const stack = (content: BoardContent) => stackOf(itemsOnPage(content, 'p1')).map((item) => item.id)

  it('puts the picked items on top or underneath, keeping their stacking among themselves', () => {
    expect(stack(applied(board(), buildStackChanges(board(), ['b', 'a'], 'front')))).toEqual(['n', 'a', 'b'])
    expect(stack(applied(board(), buildStackChanges(board(), ['n', 'b'], 'back')))).toEqual(['b', 'n', 'a'])
  })

  it('changes nothing with no picture or note picked', () => {
    expect(buildStackChanges(board(), ['s1'], 'front')).toEqual([])
  })
})

describe('buildDeleteChanges', () => {
  it('leaves a comment on a deleted picture where its pin was, on the board', () => {
    const content: BoardContent = {
      ...board(),
      comments: {
        c1: {
          x: 20,
          y: 10,
          targetId: 'b',
          pageId: 'p1',
          author: 'Ann',
          text: 'Nice',
          createdAt: '2026-12-06T00:00:00.000Z',
        },
      },
    }
    const next = applied(content, buildDeleteChanges(content, ['b']))
    expect(next.comments.c1).toMatchObject({ x: 820, y: 90 })
    expect(next.comments.c1?.targetId).toBeUndefined()
  })
})

describe('buildCreateSectionChanges', () => {
  it('boxes the picked items with room round them and puts them in it', () => {
    const next = applied(
      board(),
      buildCreateSectionChanges(board(), 'p1', 's2', 'Ideas', ['b', 'n'], { x: 0, y: 0 }, { width: 1, height: 1 }),
    )
    expect(next.sections.s2).toMatchObject({ x: 768, y: 16, width: 564, height: 320 })
    expect(next.pictures.b?.sectionId).toBe('s2')
    expect(next.notes.n?.sectionId).toBe('s2')
  })

  it('makes an empty box of the size given, centred where it was made', () => {
    const next = applied(
      board(),
      buildCreateSectionChanges(board(), 'p1', 's2', 'Ideas', [], { x: 2000, y: 1000 }, { width: 640, height: 440 }),
    )
    expect(next.sections.s2).toMatchObject({ x: 1680, y: 780, width: 640, height: 440 })
  })
})

describe('buildMoveToPageChanges', () => {
  it('takes a comment on a moved picture to the page with it', () => {
    const content: BoardContent = {
      ...board(),
      pages: { p1: { name: 'Page 1', order: 'a0' }, p2: { name: 'Page 2', order: 'a1' } },
      comments: {
        c1: {
          x: 1,
          y: 1,
          targetId: 'b',
          pageId: 'p1',
          author: 'Ann',
          text: 'Hi',
          createdAt: '2026-12-06T00:00:00.000Z',
        },
      },
    }
    const next = applied(content, buildMoveToPageChanges(content, ['b'], 'p2'))
    expect(next.comments.c1?.pageId).toBe('p2')
  })
})

describe('buildDuplicatePageChanges', () => {
  it('copies an AI picture as a plain picture of its current version', () => {
    const content = board()
    if (content.pictures.a) content.pictures.a.ai = { state: 'ready', versions: [], prompt: 'Lake' }
    let n = 0
    const next = applied(
      content,
      buildDuplicatePageChanges(content, 'p1', 'p2', 'Copy', 'a1', () => `c${(n += 1)}`),
    )
    const copy = itemsOnPage(next, 'p2').pictures.find(([, p]) => p.name === 'A')?.[1]
    expect(copy).toMatchObject({ assetId: 'x', sectionId: 'c1' })
    expect(copy?.ai).toBeUndefined()
  })

  it('keeps the stacking of the items it copies', () => {
    const content = board()
    if (content.pictures.b) content.pictures.b = { ...content.pictures.b, x: 60, y: 90, sectionId: 's1', order: 'Zz' }
    let n = 0
    const made = buildCopyChanges(content, ['a', 'b'], 0, 600, () => `copy${(n += 1)}`)
    const next = applied(content, made.changes)
    const copyA = next.pictures[made.copies.get('a') ?? '']?.order ?? ''
    const copyB = next.pictures[made.copies.get('b') ?? '']?.order ?? ''
    expect(copyB < copyA).toBe(true)
  })
})

describe('moving into a section grows it', () => {
  it('grows a section to hold an item moved so its centre stays inside but it pokes out', () => {
    // a's centre lands at (550, 180), inside s1, while its right edge reaches 650, past s1's 600.
    const next = applied(board(), buildMoveChanges(board(), ['a'], 400, 0))
    expect(next.pictures.a).toMatchObject({ x: 450, sectionId: 's1' })
    expect(next.sections.s1).toMatchObject({ x: 0, y: 0, width: 650 + 32 })
  })

  it("leaves a section's box as it is when what moves in it stays inside", () => {
    const changes = buildMoveChanges(board(), ['a'], 10, 0)
    expect(changes.some((c) => c.op === 'set' && c.value.part === 'section')).toBe(false)
  })
})

describe('buildCopyChanges', () => {
  it('copies a picked section with what it holds, moved, leaving the originals', () => {
    let n = 0
    const made = buildCopyChanges(board(), ['s1'], 0, 600, () => `copy${(n += 1)}`)
    const next = applied(board(), made.changes)
    const sectionCopy = made.copies.get('s1') ?? ''
    const pictureCopy = made.copies.get('a') ?? ''
    expect(next.sections[sectionCopy]).toMatchObject({ x: 0, y: 600, width: 600, title: 'Picnic' })
    expect(next.pictures[pictureCopy]).toMatchObject({ x: 50, y: 680, sectionId: sectionCopy })
    expect(next.pictures.a).toMatchObject({ x: 50, y: 80, sectionId: 's1' })
  })

  it('copies an AI picture as a plain picture of its current version, into the section it lands in', () => {
    const content = board()
    if (content.pictures.b)
      content.pictures.b = { ...content.pictures.b, ai: { state: 'ready', versions: [], prompt: 'Picnic' } }
    let n = 0
    const made = buildCopyChanges(content, ['b'], -700, 0, () => `copy${(n += 1)}`)
    const next = applied(content, made.changes)
    const copy = next.pictures[made.copies.get('b') ?? '']
    expect(copy).toMatchObject({ x: 100, assetId: 'y', sectionId: 's1' })
    expect(copy?.ai).toBeUndefined()
  })
})

describe('buildResizeChanges', () => {
  it('lets a resized section hold what its box now covers by centre, and let go of what it no longer does', () => {
    const content = board()
    // s1 grows right over b's centre (900, 180) and shrinks below a's centre (150, 180) from the left.
    const next = applied(
      content,
      buildResizeChanges(content, 'section', 's1', { x: 200, y: 0, width: 800, height: 400 }),
    )
    expect(next.sections.s1).toMatchObject({ x: 200, width: 800 })
    expect(next.pictures.b?.sectionId).toBe('s1')
    expect(next.pictures.a?.sectionId).toBeUndefined()
  })

  it('grows the section a resized picture is in to hold it whole', () => {
    const content = board()
    const next = applied(
      content,
      buildResizeChanges(content, 'picture', 'a', { x: 50, y: 80, width: 400, height: 400 }),
    )
    expect(next.pictures.a).toMatchObject({ width: 400, height: 400, sectionId: 's1' })
    expect(next.sections.s1).toMatchObject({ height: 80 + 400 + 56 })
  })

  it('keeps a resized picture or note within the sizes the board stores, a picture keeping its shape', () => {
    const content = board()
    const picture = applied(
      content,
      buildResizeChanges(content, 'picture', 'b', { x: 800, y: 80, width: 16000, height: 8000 }),
    )
    expect(picture.pictures.b).toMatchObject({ width: 8192, height: 4096 })
    const note = applied(
      content,
      buildResizeChanges(content, 'note', 'n', { x: 1100, y: 80, width: 3000, height: 500 }),
    )
    expect(note.notes.n).toMatchObject({ width: 2048, height: 500 })
  })

  it("leaves another section's items with it when a resized section grows over them", () => {
    const content = board()
    content.sections.s2 = { title: 'Other', x: 700, y: 0, width: 400, height: 400, order: 'a1', pageId: 'p1' }
    if (content.pictures.b) content.pictures.b.sectionId = 's2'
    if (content.sections.s1) content.sections.s1.order = 'a2'
    const next = applied(
      content,
      buildResizeChanges(content, 'section', 's1', { x: 0, y: 0, width: 1200, height: 400 }),
    )
    expect(next.pictures.b?.sectionId).toBe('s2')
    expect(next.notes.n?.sectionId).toBe('s1')
  })
})
