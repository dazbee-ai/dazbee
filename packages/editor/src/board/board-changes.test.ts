import { describe, expect, it } from 'vitest'

import { blankBoardContent, type BoardContent, type BoardTake } from '@dazbee/schema'

import { buildStarChanges } from './board-changes.ts'

function take(name: string, starred = false): BoardTake {
  return {
    name,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    order: 'a0',
    state: 'ready',
    versions: [],
    ...(starred ? { starred: true as const } : {}),
  }
}

function fixture(): BoardContent {
  return {
    ...blankBoardContent(),
    takes: { a: take('A', true), b: take('B'), c: take('C', true) },
    notes: { n: { x: 0, y: 0, width: 220, height: 180, order: 'a0', text: 'note' } },
  }
}

describe('buildStarChanges', () => {
  it('stars the unstarred takes when any picked take has no star', () => {
    expect(buildStarChanges(fixture(), ['a', 'b', 'n'])).toEqual([
      { op: 'set', value: { part: 'take', id: 'b', key: 'starred' }, to: true },
    ])
  })

  it('takes the star off every picked take when all have one', () => {
    expect(buildStarChanges(fixture(), ['a', 'c'])).toEqual([
      { op: 'set', value: { part: 'take', id: 'a', key: 'starred' }, to: undefined },
      { op: 'set', value: { part: 'take', id: 'c', key: 'starred' }, to: undefined },
    ])
  })

  it('changes nothing when no take is picked', () => {
    expect(buildStarChanges(fixture(), ['n'])).toEqual([])
  })
})
