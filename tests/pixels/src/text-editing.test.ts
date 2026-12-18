// Consolidated text editing & caret suite: straight & bidi caret/selection/visualStep,
// curved & bounced text caret/selection/compositionLines (ADR-0021, zero skipped),
// and IME composition visual parity & underline bounds.
import { afterAll, describe, expect, it } from 'vitest'

import type { Paragraph } from '@dazbee/canvaskit'
import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import {
  caretAt,
  type CaretPlace,
  caretPosition,
  compositionLines,
  layoutText,
  makeResources,
  rangeEdge,
  selectionBoxes,
  straightLayout,
  type TextLayout,
  visualStep,
} from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { type TextBounce, type TextCurve, TextProps } from '@dazbee/schema'

import { MIXED, SAMPLES, type TextSample } from './text-samples.ts'

const ck = await loadCanvasKit()
const resources = makeResources(ck, { fonts: loadFontFiles(), fallbackFamilies: [...FALLBACK_FAMILIES], images: {} })
afterAll(() => resources.delete())

const ARABIC = /(?=\p{Script=Arabic})\P{Nd}/u
const LATIN_OR_DIGIT = /[\p{Script=Latin}\p{Nd}]/u

function graphemes(text: string) {
  return [...new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(text)].map((s) => ({
    text: s.segment,
    start: s.index,
    end: s.index + s.segment.length,
  }))
}

function laidOut(sample: TextSample, width?: number) {
  return layoutText(
    ck,
    TextProps.parse({
      x: 0,
      y: 0,
      width: width ?? 0,
      height: 0,
      boxMode: width ? 'autoHeight' : 'autoWidth',
      text: sample.text,
      style: { fontFamily: sample.family, fontWeight: sample.weight, fontSize: 48, color: '#000000FF' },
    }),
    resources,
  )
}

function only(laid: TextLayout): Paragraph {
  const [block] = laid.blocks
  if (!block || laid.blocks.length !== 1) throw new Error('not one paragraph')
  return block.paragraph
}

function glyphOrigins(paragraph: Paragraph, text: string) {
  const utf16At = new Map<number, number>()
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    utf16At.set(bytes, i)
    const code = text.codePointAt(i) ?? 0
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
    if (code >= 0x10000) i++
  }
  return paragraph.getShapedLines().flatMap((line) =>
    line.runs.flatMap((run) =>
      [...run.glyphs].map((_, i) => ({
        offset: utf16At.get(run.offsets[i] ?? -1) ?? -1,
        x: run.positions[2 * i] ?? Number.NaN,
        y: run.positions[2 * i + 1] ?? Number.NaN,
        size: run.size,
      })),
    ),
  )
}

// ---------------------------------------------------------------------------
// 1. Caret, selection, and visual arrow-key stepping across scripts & bidi
// ---------------------------------------------------------------------------
const CORE_SAMPLES = [
  ...SAMPLES.filter((s) =>
    ['English', 'Hindi body', 'Hindi conjuncts and matras', 'Arabic body', 'Arabic lam-alef and marks'].includes(
      s.label,
    ),
  ),
  MIXED,
]

describe('caret, selection, and arrow keys across scripts', () => {
  it.each(CORE_SAMPLES)('places selection boxes, click carets, and grapheme edges cleanly in $label', (sample) => {
    const laid = laidOut(sample)
    try {
      const paragraph = only(laid)
      const cases = graphemes(sample.text).filter((g) => g.text.trim() !== '')
      const [line] = paragraph.getLineMetrics()
      if (!line) throw new Error('no line')
      const lineTop = line.baseline - line.ascent
      const allOrigins = glyphOrigins(paragraph, sample.text)

      for (const g of cases) {
        const boxes = selectionBoxes(ck, laid, g.start, g.end)
        expect(boxes).toHaveLength(1)
        const [box] = boxes
        if (!box) continue
        expect(box.width).toBeGreaterThan(0)
        if (ARABIC.test(g.text)) expect(box.rtl).toBe(true)
        if (LATIN_OR_DIGIT.test(g.text)) expect(box.rtl).toBe(false)
        const origins = allOrigins.filter((o) => o.offset >= g.start && o.offset < g.end)
        if (origins.length === 0) expect(allOrigins.some((o) => o.offset < g.start)).toBe(true)
        for (const o of origins) {
          expect(o.x).toBeGreaterThanOrEqual(box.x - 1)
          expect(o.x).toBeLessThanOrEqual(box.x + box.width + 1)
        }
        const leading = box.rtl ? box.x + box.width * 0.75 : box.x + box.width * 0.25
        const trailing = box.rtl ? box.x + box.width * 0.25 : box.x + box.width * 0.75
        for (const share of [0.1, 0.5, 0.9]) {
          const y = lineTop + line.height * share
          expect(caretAt(ck, laid, leading, y)).toBe(g.start)
          expect(caretAt(ck, laid, trailing, y)).toBe(g.end)
        }
        for (const offset of [g.start, g.end]) {
          const at = caretPosition(ck, laid, offset)
          expect(caretPosition(ck, laid, caretAt(ck, laid, at.x, at.y + at.height / 2)).x).toBeCloseTo(at.x, 3)
        }
      }
      const edges = new Set(graphemes(sample.text).flatMap((g) => [g.start, g.end]))
      for (let x = -10; x <= paragraph.getMaxWidth() + 10; x += 4)
        expect(edges).toContain(caretAt(ck, laid, x, lineTop + line.height / 2))
    } finally {
      laid.delete()
    }
  })

  it('handles superscripts, raised characters (straight & curved), mixed bidi ranges, and wrapped lines', () => {
    const sup = layoutText(
      ck,
      TextProps.parse({
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        boxMode: 'autoWidth',
        text: '1st place',
        runs: [{ start: 1, end: 3, style: { features: { sups: true } } }],
        style: { fontFamily: 'Noto Sans', fontSize: 48, color: '#000000FF' },
      }),
      resources,
    )
    const origins = glyphOrigins(only(sup), '1st place')
    for (const o of origins.filter((g) => g.offset >= 1 && g.offset < 3)) {
      expect(o.size).toBeCloseTo(28.8, 3)
      expect(Math.abs((origins[0]?.y ?? 0) - o.y - 16.8)).toBeLessThanOrEqual(1)
    }
    const [sBox] = selectionBoxes(ck, sup, 1, 2)
    expect(sBox && caretAt(ck, sup, sBox.x + sBox.width * 0.25, sBox.y + sBox.height / 2)).toBe(1)
    sup.delete()

    for (const curved of [false, true]) {
      const make = (raise: number) =>
        layoutText(
          ck,
          TextProps.parse({
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            boxMode: 'autoWidth',
            text: '$99',
            runs: [{ start: 0, end: 1, style: { raise } }],
            style: { fontFamily: 'Noto Sans', fontSize: 48, color: '#000000FF' },
            ...(curved && { curve: { shape: 'arcUp', amount: 40 } }),
          }),
          resources,
        )
      const [flat, raised] = [make(0), make(40)]
      const [was, now] = [selectionBoxes(ck, flat, 0, 1)[0], selectionBoxes(ck, raised, 0, 1)[0]]
      if (!was || !now) throw new Error('no box')
      const turn = ((now.turn ?? 0) * Math.PI) / 180
      const [upX, upY] = [19.2 * Math.sin(turn), -19.2 * Math.cos(turn)]
      const [nineWas, nineNow] = [selectionBoxes(ck, flat, 1, 2)[0], selectionBoxes(ck, raised, 1, 2)[0]]
      const [dx, dy] = curved ? [(nineNow?.x ?? 0) - (nineWas?.x ?? 0), (nineNow?.y ?? 0) - (nineWas?.y ?? 0)] : [0, 0]
      expect(now.x - dx).toBeCloseTo(was.x + upX, 1)
      expect(now.y - dy).toBeCloseTo(was.y + upY, 1)
      flat.delete()
      raised.delete()
    }

    const mixed = laidOut(MIXED)
    const range = selectionBoxes(ck, mixed, 10, 17)
    expect(range).toHaveLength(2)
    const latin = range.find((b) => !b.rtl)
    const arabic = range.find((b) => b.rtl)
    expect(latin && arabic && latin.x + latin.width <= arabic.x + 0.5).toBe(true)
    mixed.delete()

    const hindi = SAMPLES.find((s) => s.label === 'Hindi body')
    if (!hindi) throw new Error('no Hindi body')
    const wrapped = laidOut(hindi, 300)
    const lines = only(wrapped).getLineMetrics()
    expect(lines.length).toBeGreaterThan(1)
    expect(caretAt(ck, wrapped, 5, -100)).toBe(lines[0]?.startIndex)
    expect(caretAt(ck, wrapped, 1000, only(wrapped).getHeight() + 100)).toBeGreaterThanOrEqual(
      lines.at(-1)?.startIndex ?? 0,
    )
    wrapped.delete()
  })

  it('steps visual arrow keys cleanly across bidi runs, wrapped Arabic, paragraphs, Pretty wrap, maxLines, and rangeEdge', () => {
    const xOf = (laid: TextLayout, place: CaretPlace) => caretPosition(ck, laid, place.offset, place.after).x
    const places = (laid: TextLayout, text: string) => {
      const round = (n: number) => Math.round(n * 100) / 100
      const edges = [...new Set([0, ...graphemes(text).map((g) => g.end)])]
      return edges.flatMap((offset) =>
        [false, true].map((after) => {
          const at = caretPosition(ck, laid, offset, after)
          return { offset, after, x: round(at.x), y: round(at.y) }
        }),
      )
    }
    const walk = (laid: TextLayout, from: CaretPlace, right: boolean) => {
      const steps = [from]
      for (let i = 0; i < 200; i++) {
        const last = steps.at(-1) ?? from
        const next = visualStep(ck, laid, last, right)
        if (next === null || (next.offset === last.offset && next.after === last.after)) return steps
        steps.push(next)
      }
      throw new Error('the caret never stopped')
    }
    const leftmost = <T extends { x: number }>(all: T[]) => all.reduce((a, b) => (b.x < a.x ? b : a))
    const rightmost = <T extends { x: number }>(all: T[]) => all.reduce((a, b) => (b.x > a.x ? b : a))
    const laidArabic = (text: string, width?: number) =>
      laidOut({ label: text, text, family: 'Noto Naskh Arabic', weight: 400 }, width)

    const mixed = laidOut(MIXED)
    const allMixed = places(mixed, MIXED.text)
    const rightSteps = walk(mixed, leftmost(allMixed), true)
    expect(rightSteps.map((s) => s.offset).filter((o) => o > 14 && o < 18)).toEqual([15, 16, 17])
    const leftSteps = walk(mixed, rightmost(allMixed), false)
    expect(leftSteps.map((s) => s.offset).filter((o) => o > 14 && o < 18)).toEqual([17, 16, 15])
    mixed.delete()

    const emptyPara = laidArabic('خصم\n\nاليوم')
    expect(walk(emptyPara, { offset: 0, after: false }, false).map((p) => p.offset)).toContain(4)
    emptyPara.delete()

    const arabicSample = SAMPLES.find((s) => s.label === 'Arabic body')
    if (!arabicSample) throw new Error('no Arabic body')
    const wrappedArabic = laidOut(arabicSample, 260)
    const wPlaces = places(wrappedArabic, arabicSample.text)
    const tops = [...new Set(wPlaces.map((e) => e.y))].sort((a, b) => a - b)
    expect(tops.length).toBeGreaterThan(2)
    const onLine = (top: number | undefined) => wPlaces.filter((e) => e.y === top)
    const nextLine = visualStep(ck, wrappedArabic, leftmost(onLine(tops[0])), false)
    expect(
      nextLine && Math.round(caretPosition(ck, wrappedArabic, nextLine.offset, nextLine.after).y * 100) / 100,
    ).toBe(tops[1])
    wrappedArabic.delete()

    const prettyText = 'مرحبا\nتخفيضات الصيف الكبيرة على كل السترات والقمصان في المتجر'
    const pretty = layoutText(
      ck,
      TextProps.parse({
        x: 0,
        y: 0,
        width: 260,
        height: 0,
        text: prettyText,
        wrapStyle: 'pretty',
        style: { fontFamily: 'Noto Naskh Arabic', fontSize: 32, color: '#000000FF' },
      }),
      resources,
    )
    expect(pretty.blocks[1]?.text).toContain('\u2028')
    expect(visualStep(ck, pretty, { offset: 6, after: false }, true)?.offset).toBe(5)
    pretty.delete()

    const cut = layoutText(
      ck,
      TextProps.parse({
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        boxMode: 'autoWidth',
        maxLines: 1,
        text: 'abc خصم\nhidden',
        style: { fontFamily: 'Noto Naskh Arabic', fontSize: 48, color: '#000000FF' },
      }),
      resources,
    )
    expect(visualStep(ck, cut, { offset: 12, after: false }, true)).toBeNull()
    cut.delete()

    const sel = laidArabic('خصم Ab كل')
    const boxes = selectionBoxes(ck, sel, 4, 6)
    const lEdge = rangeEdge(ck, sel, 4, 6, false)
    const rEdge = rangeEdge(ck, sel, 4, 6, true)
    expect(lEdge && xOf(sel, lEdge)).toBeCloseTo(Math.min(...boxes.map((b) => b.x)), 1)
    expect(rEdge && xOf(sel, rEdge)).toBeCloseTo(Math.max(...boxes.map((b) => b.x + b.width)), 1)
    sel.delete()
  })
})

// ---------------------------------------------------------------------------
// 2. Curved & bounced text caret, click, selection, compositionLines (ADR-0021)
// ---------------------------------------------------------------------------
describe('caret and selection on curved and bounced text', () => {
  type Pt = readonly [number, number]
  interface Letter {
    start: number
    end: number
    corners: [Pt, Pt, Pt, Pt]
  }
  interface Effect {
    name: string
    curve?: TextCurve
    bounce?: TextBounce
  }

  const EFFECTS: Effect[] = [
    { name: 'arcUp', curve: { shape: 'arcUp', amount: 60 } },
    { name: 'circle', curve: { shape: 'circle', amount: 50 } },
    { name: 'wave', curve: { shape: 'wave', amount: 40 } },
    { name: 'wavy bounce', bounce: { style: 'wavy', amount: 80, seed: 1 } },
    { name: 'bounced arcUp', curve: { shape: 'arcUp', amount: 40 }, bounce: { style: 'random', amount: 50, seed: 2 } },
  ]
  const curvedLaid = (text: string, family: string, effect: Omit<Effect, 'name'> = {}) =>
    layoutText(
      ck,
      TextProps.parse({
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        boxMode: 'autoWidth',
        text,
        ...effect,
        style: { fontFamily: family, fontSize: 48, color: '#000000FF' },
      }),
      resources,
    )
  const pointIn = ([tl, tr, , bl]: Letter['corners'], along: number, down: number): Pt => [
    tl[0] + (tr[0] - tl[0]) * along + (bl[0] - tl[0]) * down,
    tl[1] + (tr[1] - tl[1]) * along + (bl[1] - tl[1]) * down,
  ]
  const offLine = (p: Pt, a: Pt, b: Pt) =>
    Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1])
  const downOf = ([tl, , , bl]: Letter['corners']): Pt => {
    const len = Math.hypot(bl[0] - tl[0], bl[1] - tl[1])
    return [(bl[0] - tl[0]) / len, (bl[1] - tl[1]) / len]
  }
  const turnedDown = (turn = 0): Pt => [-Math.sin((turn * Math.PI) / 180), Math.cos((turn * Math.PI) / 180)]
  const inTurned = (
    p: Pt,
    box: { x: number; y: number; width: number; height: number; turn?: number },
    slack = 0.5,
  ) => {
    const angle = ((box.turn ?? 0) * Math.PI) / 180
    const [dx, dy] = [p[0] - box.x, p[1] - box.y]
    const along = Math.cos(angle) * dx + Math.sin(angle) * dy
    const down = Math.cos(angle) * dy - Math.sin(angle) * dx
    return along >= -slack && along <= box.width + slack && down >= -slack && down <= box.height + slack
  }
  function lettersOf(laid: TextLayout, text: string): Letter[] {
    const straight = straightLayout(laid)
    const glyphs = (laid.placed?.runs ?? []).flatMap((run) =>
      [...run.advances].map((advance, i) => {
        const at = (c: number): Pt => [run.boxes[8 * i + 2 * c] ?? 0, run.boxes[8 * i + 2 * c + 1] ?? 0]
        return {
          x: run.origins[2 * i] ?? 0,
          y: run.origins[2 * i + 1] ?? 0,
          advance,
          corners: [at(0), at(1), at(2), at(3)] as Letter['corners'],
        }
      }),
    )
    const letters = glyphs.filter((g) => g.advance > 0)
    return [...new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(text)].flatMap(({ segment, index }) => {
      const end = index + segment.length
      const [box, ...more] = selectionBoxes(ck, straight, index, end)
      if (!box || more.length > 0 || segment.trim() === '') return []
      const inside = letters.filter(
        (g) => g.x >= box.x - 0.5 && g.x < box.x + box.width - 0.5 && g.y > box.y && g.y < box.y + box.height,
      )
      const [glyph] = inside
      if (!glyph || inside.length !== 1 || Math.abs(glyph.advance - box.width) > 0.5) return []
      return [{ start: index, end, corners: glyph.corners }]
    })
  }

  it.each([
    { label: 'English', text: 'Fresh baked daily', family: 'Noto Sans', rtl: false },
    { label: 'Arabic', text: 'تخفيضات الصيف', family: 'Noto Naskh Arabic', rtl: true },
  ])(
    'tracks turned carets, clicks, selection boxes, and composition lines for $label across curve & bounce effects',
    ({ text, family, rtl }) => {
      for (const effect of EFFECTS) {
        const laid = curvedLaid(text, family, effect)
        const letters = lettersOf(laid, text)
        expect(letters.length, effect.name).toBeGreaterThanOrEqual(5)
        const boxes = selectionBoxes(ck, laid, 0, text.length)
        expect(
          boxes.every((b) => b.turn !== undefined),
          effect.name,
        ).toBe(true)
        const lines = compositionLines(ck, laid, 0, text.length)
        for (const letter of letters) {
          const [tl, tr, br, bl] = letter.corners
          const caret = caretPosition(ck, laid, letter.end, false)
          const [dx, dy] = turnedDown(caret.turn)
          expect(offLine([caret.x, caret.y], rtl ? tl : tr, rtl ? bl : br)).toBeLessThan(0.05)
          const [ex, ey] = downOf(letter.corners)
          expect(dx * ex + dy * ey).toBeCloseTo(1, 4)

          const [lx, ly] = pointIn(letter.corners, 0.25, 0.5)
          const [rx, ry] = pointIn(letter.corners, 0.75, 0.5)
          expect(caretAt(ck, laid, lx, ly)).toBe(rtl ? letter.end : letter.start)
          expect(caretAt(ck, laid, rx, ry)).toBe(rtl ? letter.start : letter.end)
          expect(boxes.some((b) => inTurned(pointIn(letter.corners, 0.5, 0.5), b))).toBe(true)
          expect(
            lines.some((line) =>
              inTurned([line.x, line.y], {
                x: tl[0],
                y: tl[1],
                width: Math.hypot(tr[0] - tl[0], tr[1] - tl[1]),
                height: Math.hypot(bl[0] - tl[0], bl[1] - tl[1]),
                turn: (Math.atan2(tr[1] - tl[1], tr[0] - tl[0]) * 180) / Math.PI,
              }),
            ),
          ).toBe(true)
        }
        laid.delete()
      }
    },
  )

  it('handles two-line curved text, empty trailing paragraph on a curve, and leaves straight text unturned', () => {
    const twoLine = curvedLaid('Fresh baked\ndaily bread', 'Noto Sans', { curve: { shape: 'arcUp', amount: 60 } })
    expect(selectionBoxes(ck, twoLine, 0, 23).every((b) => b.turn !== undefined)).toBe(true)
    twoLine.delete()

    const trailing = curvedLaid('Fresh\n', 'Noto Sans', { curve: { shape: 'arcUp', amount: 60 } })
    const [f] = lettersOf(trailing, 'Fresh\n')
    if (!f) throw new Error('no letters')
    const caret = caretPosition(ck, trailing, 6)
    const [ex, ey] = downOf(f.corners)
    const [dx, dy] = turnedDown(caret.turn)
    expect(dx * ex + dy * ey).toBeCloseTo(1, 4)
    expect(offLine([caret.x, caret.y], f.corners[0], f.corners[3])).toBeLessThan(0.05)
    trailing.delete()

    const straight = curvedLaid('Fresh baked daily', 'Noto Sans')
    expect(straightLayout(straight)).toBe(straight)
    expect('turn' in caretPosition(ck, straight, 3)).toBe(false)
    expect(selectionBoxes(ck, straight, 0, 5).some((b) => 'turn' in b)).toBe(false)
    straight.delete()
  })
})
