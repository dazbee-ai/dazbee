import { describe, expect, it } from 'vitest'

import { rovingIndex } from './roving-index.ts'

describe('rovingIndex', () => {
  it('moves to the next item and the one before with the arrows, round from the ends', () => {
    expect(rovingIndex(0, 9, 'ArrowDown')).toBe(1)
    expect(rovingIndex(8, 9, 'ArrowDown')).toBe(0)
    expect(rovingIndex(3, 9, 'ArrowUp')).toBe(2)
    expect(rovingIndex(0, 9, 'ArrowUp')).toBe(8)
  })

  it('starts from the first or the last while no item has the focus', () => {
    expect(rovingIndex(-1, 9, 'ArrowDown')).toBe(0)
    expect(rovingIndex(-1, 9, 'ArrowUp')).toBe(8)
  })

  it('jumps to the ends with Home and End', () => {
    expect(rovingIndex(4, 9, 'Home')).toBe(0)
    expect(rovingIndex(4, 9, 'End')).toBe(8)
  })

  it('leaves other keys and empty lists be', () => {
    expect(rovingIndex(4, 9, 'Enter')).toBeNull()
    expect(rovingIndex(0, 0, 'ArrowDown')).toBeNull()
  })
})
