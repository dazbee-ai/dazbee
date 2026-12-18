// IME composition rendering parity & compositionLines placement across Latin, CJK, bold runs, Arabic, and Devanagari.
import { afterAll, afterEach, describe, expect, it } from 'vitest'

import type { SkPicture } from '@dazbee/canvaskit'
import { type TestEditor, testEditor } from '@dazbee/editor/test-editor'
import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { compositionLines, layoutText, makeResources, selectionBoxes } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { type DesignInput, type RunStyle, TextProps } from '@dazbee/schema'

import { comparePixels, type Pixels } from './pixels.ts'

const ck = await loadCanvasKit()
const resources = makeResources(ck, { fonts: loadFontFiles(), fallbackFamilies: [...FALLBACK_FAMILIES], images: {} })
afterAll(() => resources.delete())

describe('IME composition', () => {
  const editors: TestEditor[] = []
  afterEach(() => {
    for (const e of editors.splice(0)) e.end()
  })
  const FRAME = { id: 'sq', width: 600, height: 400 }

  interface Case {
    text: string
    boxMode: 'autoWidth' | 'fixed'
    width: number
    fontFamily: string
    runs?: { start: number; end: number; style: RunStyle }[]
    range: { start: number; end: number }
    composed: string[]
  }

  function framePixels(e: TestEditor): Pixels {
    let drawn: Pixels | null = null
    e.core.redraw((pictures) => {
      const picture: SkPicture | undefined = pictures.find((p) => p.frame.id === FRAME.id)?.picture
      if (!picture) return true
      const surface = ck.MakeSurface(FRAME.width, FRAME.height)
      if (!surface) throw new Error('no surface')
      try {
        surface.getCanvas().drawPicture(picture)
        const image = surface.makeImageSnapshot()
        const pixels = image.readPixels(0, 0, {
          width: FRAME.width,
          height: FRAME.height,
          colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul,
          colorSpace: ck.ColorSpace.SRGB,
        })
        image.delete()
        if (pixels instanceof Uint8Array) drawn = { width: FRAME.width, height: FRAME.height, pixels }
      } finally {
        surface.dispose()
      }
      return true
    })
    if (!drawn) throw new Error('the frame was not drawn')
    return drawn
  }

  async function drawComposed(c: Case, commit: boolean): Promise<Pixels> {
    const design: DesignInput = {
      meta: { designId: 'd', name: 'D' },
      pages: { p1: { name: 'One', order: 'a0' } },
      frames: {
        sq: { pageId: 'p1', name: 'Square', width: FRAME.width, height: FRAME.height, x: 0, y: 0, order: 'a0' },
      },
      nodes: {
        words: {
          type: 'text',
          parentId: 'sq',
          link: 'words',
          index: 'a0',
          name: 'Words',
          props: {
            x: 40,
            y: 40,
            width: c.width,
            height: 300,
            text: c.text,
            boxMode: c.boxMode,
            runs: c.runs ?? [],
            style: { fontFamily: c.fontFamily, fontSize: 48, color: '#000000FF' },
          },
        },
      },
    }
    const e = await testEditor(design)
    editors.push(e)
    e.core.select(['words'])
    e.press('goIn')
    e.modules.typing.selectText(c.range)
    const state = (value: string) => ({ value, start: value.length, end: value.length })
    for (const typed of c.composed) e.core.input.fieldChanged(state(typed), typed)
    if (commit) e.core.input.fieldChanged(state(c.composed.at(-1) ?? ''), null)
    framePixels(e)
    await new Promise((resolve) => setTimeout(resolve, 0))
    return framePixels(e)
  }

  it('draws active compositions pixel-identically to committed text across Latin, CJK wrap, bold runs, Arabic, and Devanagari', async () => {
    const cases: Case[] = [
      {
        text: 'Fresh',
        boxMode: 'autoWidth',
        width: 100,
        fontFamily: 'Noto Sans',
        range: { start: 5, end: 5 },
        composed: [' r', ' roast'],
      },
      {
        text: 'セール',
        boxMode: 'fixed',
        width: 260,
        fontFamily: 'Noto Sans',
        range: { start: 3, end: 3 },
        composed: ['き', 'きょうはとてもいいてんき'],
      },
      {
        text: 'Hello there',
        boxMode: 'fixed',
        width: 500,
        fontFamily: 'Noto Sans',
        runs: [{ start: 6, end: 11, style: { fontWeight: 700 } }],
        range: { start: 6, end: 11 },
        composed: ['world'],
      },
      {
        text: 'بب',
        boxMode: 'autoWidth',
        width: 100,
        fontFamily: 'Noto Naskh Arabic',
        range: { start: 1, end: 1 },
        composed: ['ي'],
      },
      {
        text: 'क',
        boxMode: 'autoWidth',
        width: 100,
        fontFamily: 'Noto Sans Devanagari',
        range: { start: 1, end: 1 },
        composed: ['ि'],
      },
    ]
    for (const c of cases) {
      const composing = await drawComposed(c, false)
      const committed = await drawComposed(c, true)
      const before = await drawComposed({ ...c, composed: [] }, false)
      expect(comparePixels(before, composing).differing, c.text).toBeGreaterThan(0)
      expect(comparePixels(committed, composing).differing, c.text).toBe(0)
    }
  })

  it('places compositionLines under single-line, wrapped, multi-paragraph, Arabic, and empty ranges', () => {
    const laidOut = (text: string, fontFamily: string, width?: number) =>
      layoutText(
        ck,
        TextProps.parse({
          x: 0,
          y: 0,
          width: width ?? 0,
          height: 0,
          boxMode: width ? 'autoHeight' : 'autoWidth',
          text,
          style: { fontFamily, fontSize: 48, color: '#000000FF' },
        }),
        resources,
      )
    const check = (text: string, family: string, start: number, end: number, expectedLines: number, width?: number) => {
      const laid = laidOut(text, family, width)
      const under = compositionLines(ck, laid, start, end)
      const boxes = selectionBoxes(ck, laid, start, end)
      expect(under).toHaveLength(expectedLines)
      for (const [i, box] of boxes.entries()) {
        expect(under[i]?.x).toBeCloseTo(box.x, 3)
        expect(under[i]?.width).toBeCloseTo(box.width, 3)
        expect(under[i]?.y).toBeGreaterThan(box.y + box.height / 2)
      }
      laid.delete()
    }
    check('Fresh roast daily', 'Noto Sans', 6, 11, 1)
    check('one two three four five six', 'Noto Sans', 4, 18, 3, 200)
    check('one two\nthree four', 'Noto Sans', 4, 13, 2)
    check('بيب مرحبا', 'Noto Naskh Arabic', 1, 2, 1)
    const empty = laidOut('Fresh', 'Noto Sans')
    expect(compositionLines(ck, empty, 2, 2)).toEqual([])
    empty.delete()
  })
})
