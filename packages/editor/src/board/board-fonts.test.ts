import { describe, expect, it, vi } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'

import { boardFonts } from './board-fonts.ts'

vi.mock('../vendor.ts', () => ({ shippedFonts: () => Promise.resolve([]) }))
vi.mock('@dazbee/renderer', () => ({ resourceCache: () => ({ resources: () => ({}), delete: () => {} }) }))

describe('boardFonts', () => {
  it('waits while loading and falls back to shipped fonts when a family is missing from the catalog', async () => {
    const pending = boardFonts({
      ck: {} as CanvasKit,
      sources: { fontFaces: () => new Promise(() => {}), fontFile: () => Promise.resolve(new Uint8Array()) },
      signal: new AbortController().signal,
      arrived: () => {},
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(pending.has('Newsreader')).toBe(false)

    const loaded = boardFonts({
      ck: {} as CanvasKit,
      sources: { fontFaces: () => Promise.resolve([]), fontFile: () => Promise.resolve(new Uint8Array()) },
      signal: new AbortController().signal,
      arrived: vi.fn(),
    })
    await vi.waitFor(() => expect(loaded.has('Newsreader')).toBe(true))
    expect(loaded.has('Caveat')).toBe(true)
  })
})
