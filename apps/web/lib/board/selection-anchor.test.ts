import { describe, expect, it } from 'vitest'

import { barPlace, unionRect } from './selection-anchor.ts'

const viewport = { width: 1200, height: 800 }

describe('unionRect', () => {
  it('is null for nothing picked', () => {
    expect(unionRect([])).toBeNull()
  })

  it('covers every rect', () => {
    expect(
      unionRect([
        { x: 10, y: 20, width: 100, height: 50 },
        { x: -5, y: 40, width: 30, height: 100 },
      ]),
    ).toEqual({ x: -5, y: 20, width: 115, height: 120 })
  })
})

describe('barPlace', () => {
  it('sits under the selection, from its start', () => {
    expect(barPlace({ x: 200, y: 100, width: 150, height: 190 }, viewport, 66)).toEqual({
      top: 356,
      left: 200,
      right: null,
    })
  })

  it('stays inside the canvas when the selection runs off its bottom or top', () => {
    expect(barPlace({ x: 200, y: 700, width: 150, height: 190 }, viewport, 66).top).toBe(744)
    expect(barPlace({ x: 200, y: -900, width: 150, height: 190 }, viewport, 66).top).toBe(72)
  })

  it('keeps off the start edge when the selection starts past it', () => {
    expect(barPlace({ x: -300, y: 100, width: 400, height: 100 }, viewport, 12).left).toBe(16)
  })

  it('lines up with the selection end near the end edge', () => {
    expect(barPlace({ x: 900, y: 100, width: 200, height: 100 }, viewport, 12)).toEqual({
      top: 212,
      left: null,
      right: 100,
    })
  })
})
