import { describe, expect, it } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import { blankBoardContent, type BoardChange, type BoardContent, sectionBoxAround } from '@dazbee/schema'

import { buildFitSectionChanges, buildTidyChanges, TIDY_GAP, tidyGrid } from './board-tidy.ts'

/** Section s1 holding pictures a and b and note n, scattered; picture c outside it. */
function board(): BoardContent {
  return {
    ...blankBoardContent(),
    sections: { s1: { title: 'Picnic', x: 0, y: 0, width: 2000, height: 1200, order: 'a0', pageId: 'p1' } },
    pictures: {
      a: {
        name: 'A',
        x: 700,
        y: 90,
        width: 200,
        height: 150,
        order: 'a0',
        pageId: 'p1',
        sectionId: 's1',
        assetId: 'x',
      },
      b: {
        name: 'B',
        x: 60,
        y: 100,
        width: 100,
        height: 300,
        order: 'a1',
        pageId: 'p1',
        sectionId: 's1',
        assetId: 'y',
      },
      c: { name: 'C', x: 3000, y: 50, width: 200, height: 200, order: 'a2', pageId: 'p1', assetId: 'z' },
    },
    notes: {
      n: { x: 400, y: 900, width: 220, height: 180, order: 'a3', text: 'Hi', pageId: 'p1', sectionId: 's1' },
    },
  }
}

/** `changes` applied to `content`. */
function applied(content: BoardContent, changes: BoardChange[]): BoardContent {
  const state = BoardState.fromRecords(content)
  state.apply(changes, 'strict')
  return state.toContent()
}

describe('tidyGrid', () => {
  it('puts boxes in a grid as wide as the square root of their count, in reading order, sizes kept', () => {
    const boxes = [
      { id: 'top-right', x: 500, y: 10, width: 100, height: 50 },
      { id: 'top-left', x: 20, y: 0, width: 80, height: 120 },
      { id: 'bottom', x: 300, y: 400, width: 60, height: 60 },
      { id: 'middle', x: 100, y: 200, width: 40, height: 40 },
      { id: 'last', x: 0, y: 900, width: 30, height: 30 },
    ]
    const placed = tidyGrid(boxes)
    // Five boxes: three columns; the three highest make the first row, each row from the left, each
    // column as wide as its widest box.
    expect(Object.fromEntries(placed)).toEqual({
      'top-left': { x: 0, y: 0 },
      middle: { x: 80 + TIDY_GAP, y: 0 },
      'top-right': { x: 80 + TIDY_GAP + 60 + TIDY_GAP, y: 0 },
      last: { x: 0, y: 120 + TIDY_GAP },
      bottom: { x: 80 + TIDY_GAP, y: 120 + TIDY_GAP },
    })
  })

  it('places nothing for no boxes', () => {
    expect(tidyGrid([]).size).toBe(0)
  })
})

describe('buildTidyChanges', () => {
  it('tidies what a section picked alone holds, in one change set', () => {
    const content = board()
    const after = applied(content, buildTidyChanges(content, ['s1']))
    // Three items: two columns, from the top-left of the box around them (60, 90); the first column
    // is as wide as the note under b.
    expect([after.pictures.a, after.pictures.b, after.notes.n].map((item) => [item?.x, item?.y])).toEqual([
      [60 + 220 + TIDY_GAP, 90],
      [60, 90],
      [60, 90 + 300 + TIDY_GAP],
    ])
    expect(after.pictures.c).toEqual(content.pictures.c)
    expect(after.sections.s1).toEqual(content.sections.s1)
  })

  it('leaves a locked item where it is and out of the grid', () => {
    const content = board()
    if (content.pictures.b) content.pictures.b.locked = true
    const after = applied(content, buildTidyChanges(content, ['s1']))
    expect(after.pictures.b).toEqual(content.pictures.b)
    expect([after.notes.n?.x, after.notes.n?.y]).toEqual([400, 90])
    expect([after.pictures.a?.x, after.pictures.a?.y]).toEqual([400 + 220 + TIDY_GAP, 90])
  })

  it('leaves what a locked section holds where it is', () => {
    const content = board()
    if (content.sections.s1) content.sections.s1.locked = true
    expect(buildTidyChanges(content, ['s1'])).toEqual([])
  })

  it('tidies picked items, a picked section carrying what it holds', () => {
    const content = board()
    const after = applied(content, buildTidyChanges(content, ['c', 's1', 'a']))
    // s1 and c: two columns from (0, 0); a moves with s1 rather than on its own.
    expect([after.sections.s1?.x, after.sections.s1?.y]).toEqual([0, 0])
    expect([after.pictures.c?.x, after.pictures.c?.y]).toEqual([2000 + TIDY_GAP, 0])
    expect(after.pictures.a).toEqual(content.pictures.a)
  })

  it('needs two items', () => {
    const content = board()
    expect(buildTidyChanges(content, ['c'])).toEqual([])
  })
})

describe('buildFitSectionChanges', () => {
  it('fits the section round what it holds, letting nothing outside in', () => {
    const content = board()
    const after = applied(content, buildFitSectionChanges(content, 's1'))
    const held = [content.pictures.a, content.pictures.b, content.notes.n].flatMap((item) => (item ? [item] : []))
    expect(after.sections.s1).toMatchObject(sectionBoxAround(held) ?? {})
    expect([after.pictures.a?.sectionId, after.notes.n?.sectionId, after.pictures.c?.sectionId]).toEqual([
      's1',
      's1',
      undefined,
    ])
  })

  it('changes nothing for a locked or empty section', () => {
    const content = board()
    if (content.sections.s1) content.sections.s1.locked = true
    expect(buildFitSectionChanges(content, 's1')).toEqual([])
    const empty = { ...board(), pictures: {}, notes: {} }
    expect(buildFitSectionChanges(empty, 's1')).toEqual([])
  })
})
