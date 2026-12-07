import { describe, expect, it } from 'vitest'

import { BoardState } from '@dazbee/doc/board-sync'
import { blankBoardContent, type BoardChange, type BoardContent, sectionBoxAround } from '@dazbee/schema'

import { buildFitSectionChanges, buildTidyChanges, TIDY_GAP, tidyGrid } from './board-tidy.ts'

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
    notes: { n: { x: 400, y: 900, width: 220, height: 180, order: 'a3', text: 'Hi', pageId: 'p1', sectionId: 's1' } },
  }
}

function applied(content: BoardContent, changes: BoardChange[]): BoardContent {
  const state = BoardState.fromRecords(content)
  state.apply(changes, 'strict')
  return state.toContent()
}

describe('tidyGrid', () => {
  it('arranges boxes into a sqrt-column reading-order grid and returns empty for no boxes', () => {
    expect(tidyGrid([]).size).toBe(0)
    const placed = tidyGrid([
      { id: 'top-right', x: 500, y: 10, width: 100, height: 50 },
      { id: 'top-left', x: 20, y: 0, width: 80, height: 120 },
      { id: 'bottom', x: 300, y: 400, width: 60, height: 60 },
      { id: 'middle', x: 100, y: 200, width: 40, height: 40 },
      { id: 'last', x: 0, y: 900, width: 30, height: 30 },
    ])
    expect(Object.fromEntries(placed)).toEqual({
      'top-left': { x: 0, y: 0 },
      middle: { x: 80 + TIDY_GAP, y: 0 },
      'top-right': { x: 80 + TIDY_GAP + 60 + TIDY_GAP, y: 0 },
      last: { x: 0, y: 120 + TIDY_GAP },
      bottom: { x: 80 + TIDY_GAP, y: 120 + TIDY_GAP },
    })
  })
})

describe('buildTidyChanges', () => {
  it('tidies a section’s contents alone, or top-level picked items carrying section children', () => {
    const content = board()
    const inSec = applied(content, buildTidyChanges(content, ['s1']))
    expect([inSec.pictures.a, inSec.pictures.b, inSec.notes.n].map((i) => [i?.x, i?.y])).toEqual([
      [60 + 220 + TIDY_GAP, 90],
      [60, 90],
      [60, 90 + 300 + TIDY_GAP],
    ])
    expect(inSec.pictures.c).toEqual(content.pictures.c)

    const top = applied(content, buildTidyChanges(content, ['c', 's1', 'a']))
    expect([top.sections.s1?.x, top.sections.s1?.y]).toEqual([0, 0])
    expect([top.pictures.c?.x, top.pictures.c?.y]).toEqual([2000 + TIDY_GAP, 0])
    expect(top.pictures.a).toEqual(content.pictures.a)
  })

  it('skips locked items, locked sections, and single-item selections', () => {
    const content = board()
    expect(buildTidyChanges(content, ['c'])).toEqual([])
    if (content.pictures.b) content.pictures.b.locked = true
    const after = applied(content, buildTidyChanges(content, ['s1']))
    expect(after.pictures.b).toEqual(content.pictures.b)
    expect([after.notes.n?.x, after.pictures.a?.x]).toEqual([400, 400 + 220 + TIDY_GAP])

    if (content.sections.s1) content.sections.s1.locked = true
    expect(buildTidyChanges(content, ['s1'])).toEqual([])
  })
})

describe('buildFitSectionChanges', () => {
  it('fits a section round its own items and ignores locked or empty sections', () => {
    const content = board()
    const after = applied(content, buildFitSectionChanges(content, 's1'))
    const held = [content.pictures.a, content.pictures.b, content.notes.n].flatMap((item) => (item ? [item] : []))
    expect(after.sections.s1).toMatchObject(sectionBoxAround(held) ?? {})
    expect(after.pictures.c?.sectionId).toBeUndefined()

    if (content.sections.s1) content.sections.s1.locked = true
    expect(buildFitSectionChanges(content, 's1')).toEqual([])
    expect(buildFitSectionChanges({ ...board(), pictures: {}, notes: {} }, 's1')).toEqual([])
  })
})
