import { describe, expect, it } from 'vitest'

import { rovingIndex } from './roving-index.ts'

describe('rovingIndex', () => {
  it('wraps arrows, handles unfocused start, Home/End, and ignores unrelated keys or empty lists', () => {
    expect([
      rovingIndex(0, 9, 'ArrowDown'),
      rovingIndex(8, 9, 'ArrowDown'),
      rovingIndex(3, 9, 'ArrowUp'),
      rovingIndex(0, 9, 'ArrowUp'),
    ]).toEqual([1, 0, 2, 8])
    expect([
      rovingIndex(-1, 9, 'ArrowDown'),
      rovingIndex(-1, 9, 'ArrowUp'),
      rovingIndex(4, 9, 'Home'),
      rovingIndex(4, 9, 'End'),
    ]).toEqual([0, 8, 0, 8])
    expect([rovingIndex(4, 9, 'Enter'), rovingIndex(0, 0, 'ArrowDown')]).toEqual([null, null])
  })
})
