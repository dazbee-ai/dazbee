import { describe, expect, it } from 'vitest'

import { briefParagraphs, kindsIn, sizeKindOf } from './project-cards.ts'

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

describe('briefParagraphs', () => {
  it('splits a brief at blank lines', () => {
    expect(briefParagraphs('First line\nstill first.\n\n  Second.  \n \n\n')).toEqual([
      'First line\nstill first.',
      'Second.',
    ])
    expect(briefParagraphs('   ')).toEqual([])
  })
})
