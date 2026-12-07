import { describe, expect, it, vi } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'

import { BOARD_USES, boardFonts } from './board-fonts.ts'
import { BOARD_WEIGHTS, FONT_STYLE_FAMILIES } from './board-text.ts'

vi.mock('../vendor.ts', () => ({ shippedFonts: () => Promise.resolve([]) }))
vi.mock('@dazbee/renderer', () => ({ resourceCache: () => ({ resources: () => ({}), delete: () => {} }) }))

describe('BOARD_USES', () => {
  it('asks for each font style family at each weight, upright and italic, so marks draw', () => {
    for (const family of Object.values(FONT_STYLE_FAMILIES))
      for (const weight of BOARD_WEIGHTS)
        for (const style of ['normal', 'italic']) expect(BOARD_USES).toContainEqual({ family, weight, style })
  })
})

describe('boardFonts', () => {
  it('lays out words in a family the catalog lacks once its load is over, in the fonts we ship', async () => {
    const arrived = vi.fn()
    const fonts = boardFonts({
      ck: {} as CanvasKit,
      sources: { fontFaces: () => Promise.resolve([]), fontFile: () => Promise.resolve(new Uint8Array()) },
      signal: new AbortController().signal,
      arrived,
    })
    await vi.waitFor(() => expect(fonts.has('Newsreader')).toBe(true))
    expect(fonts.has('Caveat')).toBe(true)
  })

  it('waits while a family is on its way', async () => {
    const fonts = boardFonts({
      ck: {} as CanvasKit,
      sources: { fontFaces: () => new Promise(() => {}), fontFile: () => Promise.resolve(new Uint8Array()) },
      signal: new AbortController().signal,
      arrived: () => {},
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(fonts.has('Newsreader')).toBe(false)
  })
})
