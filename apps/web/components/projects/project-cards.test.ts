import { describe, expect, it } from 'vitest'

import {
  briefParagraphs,
  CARD_DESIGNS,
  draftShelf,
  kindsIn,
  latestDesignsByProject,
  sizeKindOf,
} from './project-cards.ts'

const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`

describe('sizeKindOf', () => {
  it('calls portrait Social, tall Story, square Ad and wide Banner', () => {
    expect(sizeKindOf(1080, 1350)).toBe('social')
    expect(sizeKindOf(1080, 1920)).toBe('story')
    expect(sizeKindOf(1080, 1080)).toBe('ad')
    expect(sizeKindOf(1200, 628)).toBe('banner')
    expect(sizeKindOf(1600, 1200)).toBe('banner')
  })
})

describe('kindsIn', () => {
  it('lists each kind the covers hold once, in the filters’ order, skipping designs with no cover', () => {
    expect(
      kindsIn([{ width: 1080, height: 1080 }, null, { width: 1080, height: 1920 }, { width: 1, height: 1 }]),
    ).toEqual(['story', 'ad'])
    expect(kindsIn([])).toEqual([])
  })
})

describe('latestDesignsByProject', () => {
  it('keeps each project’s latest-changed designs, at most four, and leaves drafts out', () => {
    const designs = [
      { id: 'a', projectId: 'p1', updatedAt: at(1) },
      { id: 'b', projectId: 'p1', updatedAt: at(5) },
      { id: 'c', projectId: 'p1', updatedAt: at(3) },
      { id: 'd', projectId: 'p1', updatedAt: at(4) },
      { id: 'e', projectId: 'p1', updatedAt: at(2) },
      { id: 'f', projectId: 'p2', updatedAt: at(1) },
      { id: 'g', projectId: null, updatedAt: at(9) },
      { id: 'h', updatedAt: at(9) },
    ]
    const byProject = latestDesignsByProject(designs)
    expect(byProject.get('p1')?.map((design) => design.id)).toEqual(['b', 'd', 'c', 'e'])
    expect(byProject.get('p1')).toHaveLength(CARD_DESIGNS)
    expect(byProject.get('p2')?.map((design) => design.id)).toEqual(['f'])
    expect([...byProject.keys()].sort()).toEqual(['p1', 'p2'])
  })
})

describe('draftShelf', () => {
  it('puts draft designs and boards in one row, the latest changed first', () => {
    const shelf = draftShelf(
      [
        { id: 'd1', updatedAt: at(2) },
        { id: 'd2', updatedAt: at(6) },
      ],
      [{ id: 'b1', updatedAt: at(4) }],
    )
    expect(shelf.map((entry) => `${entry.kind}:${entry.item.id}`)).toEqual(['design:d2', 'board:b1', 'design:d1'])
  })
})

describe('briefParagraphs', () => {
  it('splits a brief at blank lines and drops empty ones, keeping single line breaks', () => {
    expect(briefParagraphs('First line\nstill first.\n\n  Second.  \n \n\n')).toEqual([
      'First line\nstill first.',
      'Second.',
    ])
    expect(briefParagraphs('   ')).toEqual([])
  })
})
