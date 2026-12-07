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

describe('sizeKindOf & kindsIn', () => {
  it('classifies aspect ratios and deduplicates cover kinds in filter order', () => {
    expect([
      sizeKindOf(1080, 1350),
      sizeKindOf(1080, 1920),
      sizeKindOf(1080, 1080),
      sizeKindOf(1200, 628),
      sizeKindOf(1600, 1200),
    ]).toEqual(['social', 'story', 'ad', 'banner', 'banner'])
    expect(
      kindsIn([{ width: 1080, height: 1080 }, null, { width: 1080, height: 1920 }, { width: 1, height: 1 }]),
    ).toEqual(['story', 'ad'])
    expect(kindsIn([])).toEqual([])
  })
})

describe('latestDesignsByProject, draftShelf & briefParagraphs', () => {
  it('keeps at most CARD_DESIGNS latest per project, merges drafts by recency, and splits brief paragraphs', () => {
    const byProject = latestDesignsByProject([
      { id: 'a', projectId: 'p1', updatedAt: at(1) },
      { id: 'b', projectId: 'p1', updatedAt: at(5) },
      { id: 'c', projectId: 'p1', updatedAt: at(3) },
      { id: 'd', projectId: 'p1', updatedAt: at(4) },
      { id: 'e', projectId: 'p1', updatedAt: at(2) },
      { id: 'f', projectId: 'p2', updatedAt: at(1) },
      { id: 'g', projectId: null, updatedAt: at(9) },
      { id: 'h', updatedAt: at(9) },
    ])
    expect(byProject.get('p1')?.map((d) => d.id)).toEqual(['b', 'd', 'c', 'e'])
    expect(byProject.get('p1')).toHaveLength(CARD_DESIGNS)
    expect([...byProject.keys()].sort()).toEqual(['p1', 'p2'])

    const shelf = draftShelf(
      [
        { id: 'd1', updatedAt: at(2) },
        { id: 'd2', updatedAt: at(6) },
      ],
      [{ id: 'b1', updatedAt: at(4) }],
    )
    expect(shelf.map((e) => `${e.kind}:${e.item.id}`)).toEqual(['design:d2', 'board:b1', 'design:d1'])

    expect(briefParagraphs('First line\nstill first.\n\n  Second.  \n \n\n')).toEqual([
      'First line\nstill first.',
      'Second.',
    ])
    expect(briefParagraphs('   ')).toEqual([])
  })
})
