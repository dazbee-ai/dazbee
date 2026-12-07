import { describe, expect, it } from 'vitest'

import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { resourceCache } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'

import { boardText, hexColour, NAME_STEP, noteFitHeight, noteInk, noteWords } from './board-text.ts'

const ck = await loadCanvasKit()
const fonts = resourceCache(ck).resources({
  fonts: loadFontFiles(),
  fallbackFamilies: [...FALLBACK_FAMILIES],
  images: {},
})
const LONG = 'Bright outdoors daylight with the can on a picnic blanket'
const INK = '#000000FF'

/** Each line's text of a laid-out name, from its paragraph's shaped lines. */
function lineCount(laid: { blocks: { paragraph: { getShapedLines(): unknown[] } }[] }) {
  return laid.blocks.reduce((n, block) => n + block.paragraph.getShapedLines().length, 0)
}

describe('noteInk', () => {
  it("keeps a note's words in step with its width, so a note made zoomed out reads as one made zoomed in", () => {
    expect(noteInk({ width: 220 })).toEqual({ fontSize: 12.5, padding: 12 })
    expect(noteInk({ width: 880 })).toEqual({ fontSize: 50, padding: 48 })
    expect(noteInk({ width: 220, size: 'large' }).fontSize).toBeCloseTo(17.5)
    expect(noteInk({ width: 220, size: 'small' })).toEqual({ fontSize: 10, padding: 12 })
  })

  it("sizes a text item's words by its text style and scale, decoupled from wrapping width", () => {
    expect(noteInk({ width: 180, kind: 'text' })).toEqual({ fontSize: 14, padding: 0 })
    expect(noteInk({ width: 400, scale: 1, kind: 'text' })).toEqual({ fontSize: 14, padding: 0 })
    expect(noteInk({ width: 360, scale: 2, kind: 'text', textStyle: 'heading' })).toEqual({ fontSize: 72, padding: 0 })
  })
})

describe('noteWords', () => {
  it("lays a note's text out at its ink size, wrapped inside its inset", () => {
    expect(noteWords({ text: 'Warm, not orange', width: 440 }, INK)).toEqual({
      text: 'Warm, not orange',
      size: 25,
      colour: INK,
      width: 440 - 48,
      family: 'Instrument Sans',
    })
    expect(noteWords({ text: 'Hi', width: 220, fontStyle: 'scribbled' }, INK).family).toBe('Caveat')
  })

  it("lays a text item's words out with its marks, across its whole width", () => {
    const note = { text: 'Hi', width: 320, kind: 'text', bold: true, italic: true, strike: true, list: true } as const
    expect(noteWords({ ...note, align: 'center' }, INK)).toEqual({
      text: 'Hi',
      size: 14,
      colour: INK,
      width: 320,
      family: 'Instrument Sans',
      weight: 600,
      italic: true,
      strike: true,
      list: true,
      align: 'center',
    })
  })
})

describe('noteFitHeight', () => {
  it('fits the words and the shown author inside the inset, never shorter than a new note', () => {
    expect(noteFitHeight({ width: 220 }, 10)).toBe(124)
    expect(noteFitHeight({ width: 220 }, 300)).toBe(12 * 2 + 300)
    expect(noteFitHeight({ width: 220, author: 'Ravi' }, 300)).toBe(Math.ceil(12 * 2 + 300 + 10 * 1.3 + 12))
    expect(noteFitHeight({ width: 220, author: 'Ravi', authorHidden: true }, 300)).toBe(12 * 2 + 300)
    // Never past the tallest note the schema stores, so a long note's words are never refused.
    expect(noteFitHeight({ width: 220 }, 5000)).toBe(2048)
  })

  it('fits a link card to its picture, its title and its site line inside its inset', () => {
    // 250 wide: a 131 picture band, 12 inset above and below, the title, half an inset, a 13 × 0.85 × 1.3 site line.
    expect(noteFitHeight({ width: 250, kind: 'link', assetId: 'a' }, 34)).toBe(Math.ceil(131 + 24 + 34 + 6 + 14.365))
    expect(noteFitHeight({ width: 250, kind: 'link' }, 34)).toBe(Math.ceil(24 + 34 + 6 + 14.365))
  })

  it('keeps a swatch as tall as it is wide', () => {
    expect(noteFitHeight({ width: 72, kind: 'swatch' }, 40)).toBe(72)
  })

  it('fits a text item to its words alone, with no inset, author or least height', () => {
    expect(noteFitHeight({ width: 320, kind: 'text', author: 'Ravi' }, 17.2)).toBe(18)
    expect(noteFitHeight({ width: 320, kind: 'text' }, 5000)).toBe(2048)
  })
})

describe('hexColour', () => {
  it('writes a CanvasKit colour as a text style holds it', () => {
    expect(hexColour(ck.Color4f(1, 0, 0.2, 1))).toBe('#FF0033FF')
  })
})

describe('boardText', () => {
  it("draws each list paragraph's bullet beside its words", () => {
    const text = boardText(ck, () => fonts)
    const laid = text.layout({ text: 'Copy\nArt', size: 14, colour: INK, width: 200, list: true })
    if (!laid) throw new Error('not laid out')
    const drawn: number[][] = []
    text.draw({ drawParagraph: (_p, x, y) => drawn.push([x, y]) } as Parameters<typeof text.draw>[0], laid, 0, 0)
    expect(drawn).toHaveLength(4)
    text.delete()
  })

  it('lays a text out once and draws it from the cache after', () => {
    const text = boardText(ck, () => fonts)
    const first = text.layout({ text: 'Summer picnic', size: 16, colour: INK })
    expect(first).not.toBeNull()
    expect(text.layout({ text: 'Summer picnic', size: 16, colour: INK })).toBe(first)
    text.delete()
  })

  it('lays nothing out while the fonts load', () => {
    const text = boardText(ck, () => null)
    expect(text.layout({ text: 'Summer picnic', size: 16, colour: INK })).toBeNull()
    expect(text.name({ text: 'Summer picnic', size: 16, colour: INK, width: 200, lines: 1 })).toBeNull()
  })

  it('shows a name that fits on one line as wide as its words', () => {
    const text = boardText(ck, () => fonts)
    const name = text.name({ text: 'Summer', size: 16, colour: INK, width: 400, lines: 1 })
    expect(name?.scale).toBe(1)
    expect(name?.laid.width).toBeLessThan(400)
    expect(name && lineCount(name.laid)).toBe(1)
    expect(name?.laid.blocks[0]?.text).toBe('Summer')
    text.delete()
  })

  it('cuts a long name to one line ending in "…" in its room', () => {
    const text = boardText(ck, () => fonts)
    const name = text.name({ text: LONG, size: 16, colour: INK, width: 120, lines: 1 })
    if (!name) throw new Error('no name')
    expect(lineCount(name.laid)).toBe(1)
    expect(name.laid.width).toBeLessThanOrEqual(120)
    expect(name.laid.width % NAME_STEP).toBe(0)
    text.delete()
  })

  it('shows a picked name on up to 2 lines', () => {
    const text = boardText(ck, () => fonts)
    const short = text.name({ text: 'Picnic, yuzu and pear', size: 12, colour: INK, width: 400, lines: 2 })
    const long = text.name({ text: `${LONG} ${LONG}`, size: 12, colour: INK, width: 160, lines: 2 })
    if (!short || !long) throw new Error('no name')
    expect(lineCount(short.laid)).toBe(1)
    expect(lineCount(long.laid)).toBe(2)
    text.delete()
  })

  it('lays a name out at its whole pixel size and draws it scaled between, so zooming reuses the layout', () => {
    const text = boardText(ck, () => fonts)
    const at = (size: number) => text.name({ text: 'Summer picnic', size, colour: INK, width: 400, lines: 1 })
    const a = at(12.1)
    const b = at(11.9)
    expect(a?.laid).toBe(b?.laid)
    expect(a?.scale).toBeCloseTo(12.1 / 12)
    expect(b?.scale).toBeCloseTo(11.9 / 12)
    text.delete()
  })
})
