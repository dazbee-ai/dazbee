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

const lineCount = (laid: { blocks: { paragraph: { getShapedLines(): unknown[] } }[] }) =>
  laid.blocks.reduce((n, block) => n + block.paragraph.getShapedLines().length, 0)

describe('noteInk & noteWords', () => {
  it('scales sticky ink with width and text-item ink by style/scale, carrying marks and font families', () => {
    expect(noteInk({ width: 220 })).toEqual({ fontSize: 12.5, padding: 12 })
    expect(noteInk({ width: 880 })).toEqual({ fontSize: 50, padding: 48 })
    expect(noteInk({ width: 220, size: 'large' }).fontSize).toBeCloseTo(17.5)
    expect(noteInk({ width: 220, size: 'small' })).toEqual({ fontSize: 10, padding: 12 })
    expect(noteInk({ width: 400, scale: 1, kind: 'text' })).toEqual({ fontSize: 14, padding: 0 })
    expect(noteInk({ width: 360, scale: 2, kind: 'text', textStyle: 'heading' })).toEqual({ fontSize: 72, padding: 0 })

    expect(noteWords({ text: 'Warm', width: 440 }, INK)).toEqual({
      text: 'Warm',
      size: 25,
      colour: INK,
      width: 440 - 48,
      family: 'Instrument Sans',
    })
    expect(noteWords({ text: 'Hi', width: 220, fontStyle: 'scribbled' }, INK).family).toBe('Caveat')
    expect(
      noteWords(
        { text: 'Hi', width: 320, kind: 'text', bold: true, italic: true, strike: true, list: true, align: 'center' },
        INK,
      ),
    ).toEqual({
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

describe('noteFitHeight & hexColour', () => {
  it('fits stickies (with author & schema cap), link cards (with/without picture), swatches, text items, and formats RGBA hex', () => {
    expect(noteFitHeight({ width: 220 }, 10)).toBe(124)
    expect(noteFitHeight({ width: 220 }, 300)).toBe(324)
    expect(noteFitHeight({ width: 220, author: 'Ravi' }, 300)).toBe(Math.ceil(24 + 300 + 13 + 12))
    expect(noteFitHeight({ width: 220, author: 'Ravi', authorHidden: true }, 300)).toBe(324)
    expect(noteFitHeight({ width: 220 }, 5000)).toBe(2048)

    expect(noteFitHeight({ width: 250, kind: 'link', assetId: 'a' }, 34)).toBe(Math.ceil(131 + 24 + 34 + 6 + 14.365))
    expect(noteFitHeight({ width: 250, kind: 'link' }, 34)).toBe(Math.ceil(24 + 34 + 6 + 14.365))
    expect(noteFitHeight({ width: 72, kind: 'swatch' }, 40)).toBe(72)
    expect(noteFitHeight({ width: 320, kind: 'text', author: 'Ravi' }, 17.2)).toBe(18)
    expect(noteFitHeight({ width: 320, kind: 'text' }, 5000)).toBe(2048)

    expect(hexColour(ck.Color4f(1, 0, 0.2, 1))).toBe('#FF0033FF')
  })
})

describe('boardText', () => {
  it('caches layouts, draws list bullets, and returns null while fonts load', () => {
    const unloaded = boardText(ck, () => null)
    expect(unloaded.layout({ text: 'Summer', size: 16, colour: INK })).toBeNull()
    expect(unloaded.name({ text: 'Summer', size: 16, colour: INK, width: 200, lines: 1 })).toBeNull()

    const text = boardText(ck, () => fonts)
    const first = text.layout({ text: 'Summer picnic', size: 16, colour: INK })
    expect(first).not.toBeNull()
    expect(text.layout({ text: 'Summer picnic', size: 16, colour: INK })).toBe(first)

    const list = text.layout({ text: 'Copy\nArt', size: 14, colour: INK, width: 200, list: true })
    if (!list) throw new Error('not laid out')
    const drawn: number[][] = []
    text.draw({ drawParagraph: (_p, x, y) => drawn.push([x, y]) } as Parameters<typeof text.draw>[0], list, 0, 0)
    expect(drawn).toHaveLength(4)
    text.delete()
  })

  it('truncates 1- and 2-line names to fit and reuses whole-pixel layouts across fractional zoom sizes', () => {
    const text = boardText(ck, () => fonts)
    const fit = text.name({ text: 'Summer', size: 16, colour: INK, width: 400, lines: 1 })
    expect(fit?.scale).toBe(1)
    expect(fit?.laid.width).toBeLessThan(400)
    expect(fit && lineCount(fit.laid)).toBe(1)

    const cut = text.name({ text: LONG, size: 16, colour: INK, width: 120, lines: 1 })
    if (!cut) throw new Error('no name')
    expect(lineCount(cut.laid)).toBe(1)
    expect(cut.laid.width).toBeLessThanOrEqual(120)
    expect(cut.laid.width % NAME_STEP).toBe(0)

    const two = text.name({ text: `${LONG} ${LONG}`, size: 12, colour: INK, width: 160, lines: 2 })
    expect(two && lineCount(two.laid)).toBe(2)

    const a = text.name({ text: 'Summer picnic', size: 12.1, colour: INK, width: 400, lines: 1 })
    const b = text.name({ text: 'Summer picnic', size: 11.9, colour: INK, width: 400, lines: 1 })
    expect(a?.laid).toBe(b?.laid)
    expect(a?.scale).toBeCloseTo(12.1 / 12)
    expect(b?.scale).toBeCloseTo(11.9 / 12)
    text.delete()
  })
})
