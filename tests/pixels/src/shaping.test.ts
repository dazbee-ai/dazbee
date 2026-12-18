import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import { FALLBACK_FAMILY, FONT_FACES } from '@dazbee/fonts'
import { FONT_FILES_DIR, loadFontFiles } from '@dazbee/fonts/node'
import { makeResources } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'

import { SAMPLES } from './text-samples.ts'

const SIZE = 1000
const TOLERANCE = 0.05

interface Glyph {
  g: number
  x: number
  y: number
}

const ck = await loadCanvasKit()
const resources = makeResources(ck, { fonts: loadFontFiles(), fallbackFamilies: [], images: {} })
afterAll(() => resources.delete())

function hb(file: string, text: string, direction: 'ltr' | 'rtl') {
  const out = execFileSync(
    'hb-shape',
    [
      '--output-format=json',
      '--no-glyph-names',
      `--font-size=${SIZE}`,
      `--direction=${direction}`,
      join(FONT_FILES_DIR, file),
      text,
    ],
    { env: { ...process.env, LC_ALL: 'C.UTF-8' } },
  ).toString()
  return JSON.parse(out) as { g: number; cl: number; dx: number; dy: number; ax: number }[]
}

function byCoverage(file: string, text: string): { text: string; covered: boolean }[] {
  const missing = new Set(
    hb(file, text, 'ltr')
      .filter((h) => h.g === 0)
      .map((h) => h.cl),
  )
  const pieces: { text: string; covered: boolean }[] = []
  let bytes = 0
  for (const ch of text) {
    const covered = !missing.has(bytes)
    const last = pieces.at(-1)
    if (last && last.covered === covered) last.text += ch
    else pieces.push({ text: ch, covered })
    bytes += Buffer.byteLength(ch)
  }
  return pieces
}

const LTR_RUN = /([A-Za-z](?:[A-Za-z ]*[A-Za-z])?|[0-9\u0660-\u0669](?:[0-9\u0660-\u0669.,]*[0-9\u0660-\u0669])?)/

function hbShape(face: string, fallback: string, text: string, rtl: boolean): Glyph[] {
  const runs = (rtl ? text.split(LTR_RUN) : [text])
    .filter((t) => t !== '')
    .map((t) => ({ text: t, direction: rtl && !LTR_RUN.test(t) ? ('rtl' as const) : ('ltr' as const) }))
  if (rtl) runs.reverse()
  let pen = 0
  return runs.flatMap((run) => {
    const pieces = byCoverage(face, run.text)
    if (run.direction === 'rtl') pieces.reverse()
    return pieces.flatMap((piece) =>
      hb(piece.covered ? face : fallback, piece.text, run.direction).map((h) => {
        const glyph = { g: h.g, x: pen + h.dx, y: -h.dy }
        pen += h.ax
        return glyph
      }),
    )
  })
}

function skiaShape(family: string, weight: number, text: string, rtl: boolean): Glyph[] {
  const builder = ck.ParagraphBuilder.MakeFromFontCollection(
    new ck.ParagraphStyle({
      textDirection: rtl ? ck.TextDirection.RTL : ck.TextDirection.LTR,
      textAlign: ck.TextAlign.Left,
      textStyle: new ck.TextStyle({
        fontFamilies: [family, FALLBACK_FAMILY],
        fontSize: SIZE,
        fontStyle: { weight: { value: weight } },
        color: ck.BLACK,
      }),
    }),
    resources.fonts,
  )
  builder.addText(text)
  const paragraph = builder.build()
  builder.delete()
  paragraph.layout(1e9)
  const lines = paragraph.getShapedLines()
  paragraph.delete()
  expect(lines).toHaveLength(1)
  const line = lines[0]
  if (!line) return []
  return line.runs.flatMap((run) =>
    [...run.glyphs].map((g, i) => ({
      g,
      x: run.positions[2 * i] ?? Number.NaN,
      y: (run.positions[2 * i + 1] ?? Number.NaN) - line.baseline,
    })),
  )
}

/** High-signal shaping samples covering Hindi conjuncts/matras/eyelash-ra, Arabic bidi/marks/ZWNJ/digits, and English ligatures. */
const CORE_SHAPING = SAMPLES.filter((s) =>
  [
    'Hindi conjuncts and matras',
    'Hindi anusvara, chandrabindu, visarga, digits and eyelash ra',
    'Arabic body',
    'Arabic shadda, tatweel, ZWNJ and Arabic-Indic digits',
    'English',
  ].includes(s.label),
)

describe('shaping matches hb-shape', () => {
  it.each(CORE_SHAPING)('$label', ({ text, family, weight, rtl = false }) => {
    const face = FONT_FACES.find((f) => f.family === family && f.weight === weight)
    const fallback = FONT_FACES.find((f) => f.family === FALLBACK_FAMILY && f.weight === weight)
    if (!face || !fallback) throw new Error(`no ${family} or ${FALLBACK_FAMILY} at ${weight}`)
    const expected = hbShape(face.file, fallback.file, text, rtl)
    expect(
      expected.filter((g) => g.g === 0),
      'the fonts cover every character',
    ).toEqual([])
    const actual = skiaShape(family, weight, text, rtl)
    expect(actual.map((g) => g.g)).toEqual(expected.map((g) => g.g))
    for (const [i, g] of actual.entries()) {
      expect(Math.abs(g.x - (expected[i]?.x ?? 0)), `glyph ${i} x`).toBeLessThanOrEqual(TOLERANCE)
      expect(Math.abs(g.y - (expected[i]?.y ?? 0)), `glyph ${i} y`).toBeLessThanOrEqual(TOLERANCE)
    }
  })
})

describe('shaped runs say how SkParagraph made up a style (#225)', () => {
  function runs(family: string, weight: number, italic: boolean, text: string) {
    const builder = ck.ParagraphBuilder.MakeFromFontCollection(
      new ck.ParagraphStyle({
        textStyle: new ck.TextStyle({
          fontFamilies: [family],
          fontSize: 40,
          fontStyle: { weight: { value: weight }, slant: italic ? ck.FontSlant.Italic : ck.FontSlant.Upright },
          color: ck.BLACK,
        }),
      }),
      resources.fonts,
    )
    builder.addText(text)
    const paragraph = builder.build()
    builder.delete()
    paragraph.layout(1e9)
    const found = paragraph.getShapedLines().flatMap((line) => line.runs)
    paragraph.delete()
    return found.map(({ fakeBold, fakeItalic, typeface }) => ({ fakeBold, fakeItalic, typeface: typeface !== null }))
  }

  it('slants a family with no italic face and emboldens weights 200+ past the heaviest face', () => {
    expect(runs('Noto Sans', 400, true, 'Sale')).toEqual([{ fakeBold: false, fakeItalic: true, typeface: true }])
    expect(runs('Noto Sans', 400, false, 'Sale')).toEqual([{ fakeBold: false, fakeItalic: false, typeface: true }])
    expect(runs('Noto Naskh Arabic', 900, false, 'سلام')).toEqual([
      { fakeBold: true, fakeItalic: false, typeface: true },
    ])
    expect(runs('Noto Sans', 900, false, 'Sale')).toEqual([{ fakeBold: false, fakeItalic: false, typeface: true }])
  })
})
