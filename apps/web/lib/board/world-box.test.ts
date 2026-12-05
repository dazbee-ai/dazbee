import { describe, expect, it } from 'vitest'

import { labelFits, noteInk, worldBoxStyle } from './world-box.ts'

describe('worldBoxStyle', () => {
  it('keeps the box at the world size and scales it with the camera, so text inside shrinks when zoomed out', () => {
    const style = worldBoxStyle({ x: 100, y: 50, zoom: 0.25 }, { x: 400, y: 200, width: 240, height: 180 })
    expect(style).toEqual({
      transform: 'translate3d(200px, 100px, 0) scale(0.25)',
      transformOrigin: '0 0',
      width: 240,
      height: 180,
    })
  })

  it('does not round the position, so the box stays on the picture the canvas draws at a fractional pixel', () => {
    const style = worldBoxStyle({ x: 0.5, y: 0.25, zoom: 1.5 }, { x: 1, y: 1, width: 10, height: 10 })
    expect(style.transform).toBe('translate3d(2px, 1.75px, 0) scale(1.5)')
  })
})

describe('labelFits', () => {
  it('hides the name of an item drawn narrower than the label needs', () => {
    expect(labelFits({ x: 0, y: 0, zoom: 0.1 }, 400)).toBe(false)
    expect(labelFits({ x: 0, y: 0, zoom: 0.12 }, 400)).toBe(true)
  })
})

describe('noteInk', () => {
  it("keeps a note's words in step with its width, so a note made zoomed out reads as one made zoomed in", () => {
    expect(noteInk(220)).toEqual({ fontSize: 12.5, padding: 12 })
    expect(noteInk(880)).toEqual({ fontSize: 50, padding: 48 })
  })
})
