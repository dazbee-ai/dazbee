import { describe, expect, it } from 'vitest'

import { noteInk } from './board-text.ts'

describe('noteInk', () => {
  it("keeps a note's words in step with its width, so a note made zoomed out reads as one made zoomed in", () => {
    expect(noteInk(220)).toEqual({ fontSize: 12.5, padding: 12 })
    expect(noteInk(880)).toEqual({ fontSize: 50, padding: 48 })
  })
})
