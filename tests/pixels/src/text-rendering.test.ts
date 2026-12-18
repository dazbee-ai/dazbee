// Consolidated text rendering suite: gradient & image-filled text, outline under letters,
// superscript/subscript (#108), letter-by-letter placed text CPU/PDF/SVG parity (ADR-0021),
// and paragraph text styles / lists / OpenType features / wrap styles (#47).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import {
  caretAt,
  caretPosition,
  layerReach,
  layoutText,
  render,
  renderDesign,
  renderVector,
  type ResourceCache,
  resourceCache,
  selectionBoxes,
} from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { parseDesign, TextProps } from '@dazbee/schema'

import { loadFixtures } from './fixtures.ts'
import { ASSETS_DIR, comparePixels, decodePng, fixtureResources, type Pixels, REFERENCE_DIR } from './pixels.ts'
import { placing } from './test-placing.ts'
import {
  overWhite,
  pdfText,
  rasterisePdf,
  rasteriseSvg,
  readVectorBaselines,
  startPdfium,
  vectorDifference,
} from './vector.ts'

type Rgba = [number, number, number, number]

const ck = await loadCanvasKit()
const bytes = fixtureResources()
const cache = resourceCache(ck)
const pdfium = await startPdfium(afterAll)
const baselines = readVectorBaselines()
afterAll(() => cache.delete())

const SWEEP = {
  type: 'linear',
  from: { x: 0, y: 0.5 },
  to: { x: 1, y: 0.5 },
  stops: [
    { offset: 0, color: '#FF0000FF' },
    { offset: 1, color: '#0000FFFF' },
  ],
}

// ---------------------------------------------------------------------------
// 1. Text paint: gradients, image-filled text, outlines under letters, sups/subs (#108)
// ---------------------------------------------------------------------------
describe('text paint (#108)', () => {
  const WIDTH = 760
  const HEIGHT = 160
  const RED = '#FF0000FF'
  const BLUE = '#0000FFFF'
  const GREEN = '#00A000FF'
  const TEXT = 'IIIIIIIIIIII'

  const design = (style: Record<string, unknown>, props: Record<string, unknown> = {}, x = 20) => ({
    meta: { designId: 'text-paint', name: 'Text paint' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      f: {
        pageId: 'p1',
        name: 'Frame',
        width: WIDTH,
        height: HEIGHT,
        x: 0,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a0',
      },
    },
    nodes: {
      t: {
        type: 'text',
        parentId: 'f',
        link: 't',
        index: 'a0',
        name: 'Text',
        props: {
          x,
          y: 20,
          width: 600,
          height: 120,
          boxMode: 'fixed',
          text: TEXT,
          style: { fontFamily: 'Noto Sans', fontSize: 96, fontWeight: 900, color: GREEN, ...style },
          ...props,
        },
      },
    },
  })

  const drawn = (json: unknown) => renderDesign(ck, json, 'f', bytes, cache).pixels
  const at = (pixels: Uint8Array, x: number, y: number): Rgba => {
    const i = (y * WIDTH + x) * 4
    return [pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0, pixels[i + 3] ?? 0]
  }
  const white = ([r, g, b]: Rgba) => r > 250 && g > 250 && b > 250
  const inked = (pixels: Uint8Array, y: number) =>
    Array.from({ length: WIDTH }, (_, x) => x).filter((x) => !white(at(pixels, x, y)))
  const greenish = ([r, g, b]: Rgba) => g > r && g > b
  const near = (pixel: Rgba, hex: string) =>
    [1, 3, 5].every((c, i) => Math.abs((pixel[i] ?? 0) - Number.parseInt(hex.slice(c, c + 2), 16)) <= 2)

  it('paints gradient text across its box (whole, moved, runs, overrides, underlines) and exports to PDF/SVG', async () => {
    const whole = drawn(design({ gradient: SWEEP }))
    const ink = inked(whole, 80)
    expect(at(whole, ink[1] ?? 0, 80)[0]).toBeGreaterThan(200)
    expect(at(whole, ink.at(-2) ?? 0, 80)[2]).toBeGreaterThan(160)
    expect(ink.some((x) => near(at(whole, x, 80), GREEN))).toBe(false)

    const moved = drawn(design({ gradient: SWEEP }, {}, 120))
    for (const x of ink) expect(at(moved, x + 100, 80)).toEqual(at(whole, x, 80))

    const run = drawn(design({}, { runs: [{ start: 3, end: 9, style: { gradient: SWEEP } }] }))
    const swept = inked(run, 80).filter((x) => !greenish(at(run, x, 80)))
    expect(swept.length).toBeGreaterThan(inked(run, 80).length / 3)
    for (const x of swept) expect(at(run, x, 80)).toEqual(at(whole, x, 80))

    const coloured = drawn(design({ gradient: SWEEP }, { runs: [{ start: 0, end: 4, style: { color: GREEN } }] }))
    expect(near(at(coloured, inked(coloured, 80)[1] ?? 0, 80), GREEN)).toBe(true)
    const hidden = drawn(design({ gradient: { ...SWEEP, visible: false } }))
    expect(inked(hidden, 80).some((x) => near(at(hidden, x, 80), GREEN))).toBe(true)

    const underlined = drawn(design({ gradient: SWEEP, underline: true }, { text: '____________' }))
    const row = Array.from({ length: HEIGHT }, (_, y) => y).find((y) => inked(underlined, y).length > 400) ?? 0
    const uInk = inked(underlined, row)
    expect(at(underlined, uInk[2] ?? 0, row)[0]).toBeGreaterThan(200)
    expect(at(underlined, uInk.at(-3) ?? 0, row)[2]).toBeGreaterThan(160)

    const svgStr = (runs: unknown[]) =>
      new TextDecoder().decode(renderVector(ck, design({}, { runs }), 'f', bytes, 'svg', cache))
    expect(svgStr([{ start: 0, end: 6, style: { gradient: SWEEP } }])).not.toContain('<image')
    expect(
      svgStr([
        { start: 0, end: 6, style: { gradient: SWEEP } },
        { start: 3, end: 9, style: { underline: true } },
      ]),
    ).toContain('<image')

    const pdf = renderVector(ck, design({ gradient: SWEEP }), 'f', bytes, 'pdf', cache)
    expect((await pdfText(pdfium, pdf)).replaceAll(/\s/g, '')).toBe(TEXT)
    for (const pixels of [
      (await rasterisePdf(pdfium, pdf)).pixels,
      rasteriseSvg(renderVector(ck, design({ gradient: SWEEP }), 'f', bytes, 'svg', cache)).pixels,
    ]) {
      expect(at(pixels, ink[1] ?? 0, 80)[0]).toBeGreaterThan(200)
      expect(at(pixels, ink.at(-2) ?? 0, 80)[2]).toBeGreaterThan(160)
    }
  })

  it('draws image-filled text markers and fallback regions in the text colour on CPU and PDF', async () => {
    const tile = { type: 'image', assetId: 'tile', fit: 'tile', tileScale: 0.5 }
    const listed = drawn(design({ image: tile }, { list: 'bullet', text: 'III' }))
    const gutter = Array.from({ length: HEIGHT }, (_, y) => y).flatMap((y) =>
      inked(listed, y)
        .filter((x) => x < 60)
        .map((x) => at(listed, x, y)),
    )
    expect(gutter.some((pixel) => near(pixel, GREEN))).toBe(true)

    const fitted = design({ image: { type: 'image', assetId: 'card-2', fit: 'fit' } })
    const cpu = drawn(fitted)
    const pdf = (await rasterisePdf(pdfium, renderVector(ck, fitted, 'f', bytes, 'pdf', cache))).pixels
    for (const pixels of [cpu, pdf]) {
      const ink = inked(pixels, 80)
      expect(near(at(pixels, ink[1] ?? 0, 80), GREEN)).toBe(true)
      expect(near(at(pixels, ink.at(-2) ?? 0, 80), GREEN)).toBe(true)
      expect(ink.filter((x) => x > 260 && x < 380).some((x) => !greenish(at(pixels, x, 80)))).toBe(true)
    }
  })

  it('draws outline under letters preserving fill, reach, and PDF/SVG parity', async () => {
    const outline = (width: number, under: boolean) => ({
      outline: { width, color: BLUE, ...(under ? { under } : {}) },
    })
    const plain = drawn(design({ color: RED }))
    const under = drawn(design({ color: RED, ...outline(8, true) }))
    const over = drawn(design({ color: RED, ...outline(8, false) }))
    const filled = Array.from({ length: WIDTH * HEIGHT }, (_, i) => i).filter((i) =>
      near(at(plain, i % WIDTH, Math.floor(i / WIDTH)), RED),
    )
    const kept = (pixels: Uint8Array) =>
      filled.filter((i) => near(at(pixels, i % WIDTH, Math.floor(i / WIDTH)), RED)).length
    expect(kept(under)).toBe(filled.length)
    expect(kept(over)).toBeLessThan(filled.length * 0.9)

    const overDouble = drawn(design({ color: RED, ...outline(16, false) }))
    expect(Math.abs((inked(under, 80)[0] ?? 0) - (inked(overDouble, 80)[0] ?? 0))).toBeLessThanOrEqual(1)

    const reach = (style: Record<string, unknown>) => {
      const parsed = parseDesign(design(style))
      if (!parsed.success) throw new Error(parsed.errors.join('\n'))
      const layer = render(parsed.design, 'f').layers[0]
      if (!layer) throw new Error('no layer')
      return layerReach(ck, layer, cache.resources(bytes))
    }
    expect(reach(outline(8, false)).x - reach(outline(8, true)).x).toBeCloseTo(4, 5)

    const gradOutline = design({ gradient: SWEEP, ...outline(8, true) })
    const cpu = drawn(gradOutline)
    const [left] = inked(cpu, 80)
    for (const pixels of [
      (await rasterisePdf(pdfium, renderVector(ck, gradOutline, 'f', bytes, 'pdf', cache))).pixels,
      rasteriseSvg(renderVector(ck, gradOutline, 'f', bytes, 'svg', cache)).pixels,
    ]) {
      expect(Math.abs((inked(pixels, 80)[0] ?? 0) - (left ?? 0))).toBeLessThanOrEqual(1)
    }
  })

  it('draws native and synthetic superscripts/subscripts consistently across CPU, PDF, and SVG', async () => {
    const inkRows = (pixels: Uint8Array) => {
      const rows = Array.from({ length: HEIGHT }, (_, y) => y).filter((y) => inked(pixels, y).length > 0)
      return { top: rows[0] ?? -1, bottom: rows.at(-1) ?? -1 }
    }
    const scripted = (text: string, fontFamily: string, features: Record<string, boolean> = {}) =>
      design({ fontFamily, fontWeight: 400, features }, { text })

    const plain = inkRows(drawn(scripted('xxxx', 'Noto Sans')))
    const raised = inkRows(drawn(scripted('xxxx', 'Noto Sans', { sups: true })))
    expect(plain.bottom - raised.bottom).toBeGreaterThanOrEqual(33)
    expect(plain.bottom - raised.bottom).toBeLessThanOrEqual(35)
    expect((raised.bottom - raised.top) / (plain.bottom - plain.top)).toBeCloseTo(0.6, 1)

    const lowered = inkRows(drawn(scripted('xxxx', 'Noto Sans', { subs: true })))
    expect(lowered.bottom - plain.bottom).toBeGreaterThanOrEqual(6)
    expect(lowered.bottom - plain.bottom).toBeLessThanOrEqual(8)

    const accentStyle = { fontFamily: 'Noto Sans', fontWeight: 400, features: { sups: true } }
    expect(
      inkRows(drawn(design(accentStyle, { text: 'xe\u0301', runs: [{ start: 2, end: 3, style: { color: RED } }] })))
        .top,
    ).toBe(inkRows(drawn(design(accentStyle, { text: 'xe\u0301' }))).top)

    for (const [text, family, features, read] of [
      ['2222', 'Noto Sans', { sups: true }, '²²²²'],
      ['xxxx', 'Noto Sans', { sups: true }, 'xxxx'],
      ['ااااا', 'Noto Naskh Arabic', { subs: true }, 'ااااا'],
    ] as const) {
      const json = scripted(text, family, features)
      const cpu = inkRows(drawn(json))
      const pdf = renderVector(ck, json, 'f', bytes, 'pdf', cache)
      expect((await pdfText(pdfium, pdf)).replaceAll(/\s/g, '')).toBe(read)
      for (const pixels of [
        (await rasterisePdf(pdfium, pdf)).pixels,
        rasteriseSvg(renderVector(ck, json, 'f', bytes, 'svg', cache)).pixels,
      ]) {
        const rows = inkRows(pixels)
        expect(Math.abs(rows.top - cpu.top)).toBeLessThanOrEqual(1)
        expect(Math.abs(rows.bottom - cpu.bottom)).toBeLessThanOrEqual(1)
      }
    }
  })
})

// ---------------------------------------------------------------------------
// 2. Placed text letter-by-letter rendering (ADR-0021)
// ---------------------------------------------------------------------------
describe('placed text (ADR-0021)', () => {
  const share = (a: Pixels, b: Pixels) => (100 * comparePixels(a, b).differing) / (a.width * a.height)
  const fixtures = loadFixtures()
  const oneText = (text: string, style: Record<string, unknown>) => ({
    meta: { designId: 'one-text', name: 'One text' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      f: {
        pageId: 'p1',
        name: 'Frame',
        width: 640,
        height: 160,
        x: 0,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a0',
      },
    },
    nodes: {
      t: {
        type: 'text',
        parentId: 'f',
        link: 't',
        index: 'a0',
        name: 'Words',
        props: {
          x: 20,
          y: 20,
          width: 600,
          height: 120,
          boxMode: 'fixed',
          text,
          style: { color: '#15121AFF', ...style },
        },
      },
    },
  })

  it('draws text-paint/pt and text-styles/pt letter-by-letter matching CPU reference and vector baselines', async () => {
    const placedCache = placing(ck)
    try {
      for (const [name, frameId] of [
        ['text-paint', 'pt'],
        ['text-styles', 'pt'],
      ] as const) {
        const fixture = fixtures.find((f) => f.name === name)
        if (!fixture) throw new Error(`missing ${name}`)
        const placed = renderDesign(ck, fixture.json, frameId, bytes, placedCache)
        const again = renderDesign(ck, fixture.json, frameId, bytes, placedCache)
        expect(comparePixels(placed, again).differing).toBe(0)
        const reference = decodePng(ck, new Uint8Array(readFileSync(join(REFERENCE_DIR, name, `${frameId}.png`))))
        expect(share(reference, placed), `${name}/${frameId}`).toBeLessThan(0.5)

        const cpu = overWhite(placed)
        const pdf = renderVector(ck, fixture.json, frameId, bytes, 'pdf', placedCache)
        const svg = renderVector(ck, fixture.json, frameId, bytes, 'svg', placedCache)
        const pdfStr = (await pdfText(pdfium, pdf)).replaceAll(/\s/gu, '')
        expect(pdfStr.replaceAll(/[•.]|(?<!\d)[1-9](?!\d)/gu, '')).toBe('')
        expect(new TextDecoder().decode(svg)).not.toContain('<text')
        const baseline = baselines[`${name} ${frameId}`]
        if (!baseline) throw new Error(`no vector baseline for ${name} ${frameId}`)
        expect(vectorDifference(cpu, await rasterisePdf(pdfium, pdf)), `${name} pdf`).toBeLessThanOrEqual(
          baseline.pdf.limit,
        )
        expect(vectorDifference(cpu, rasteriseSvg(svg)), `${name} svg`).toBeLessThanOrEqual(baseline.svg.limit)
      }
    } finally {
      placedCache.delete()
    }
  })

  it('handles faux bold/italic, underline/strikethrough in colour & gradient, and translucent overlap darkening', async () => {
    const anton = {
      family: 'Anton',
      bytes: new Uint8Array(readFileSync(join(ASSETS_DIR, 'fonts', 'Anton-Regular.ttf'))),
    }
    const withAnton = { ...bytes, fonts: [...bytes.fonts, anton] }
    const faux = oneText('Faux style', { fontFamily: 'Anton', fontSize: 96, fontWeight: 900, fontStyle: 'italic' })
    const pCache = placing(ck)
    const placed = renderDesign(ck, faux, 'f', withAnton, pCache)
    pCache.delete()
    const antonCache = resourceCache(ck)
    const paragraph = renderDesign(ck, faux, 'f', withAnton, antonCache)
    const upright = renderDesign(
      ck,
      oneText('Faux style', { fontFamily: 'Anton', fontSize: 96 }),
      'f',
      withAnton,
      antonCache,
    )
    antonCache.delete()
    expect(share(paragraph, upright)).toBeGreaterThan(5)
    expect(share(paragraph, placed)).toBeLessThan(1)

    const lineRows = (bare: Pixels, lined: Pixels): number[] => {
      const rows: number[] = []
      for (let y = 0; y < bare.height; y++) {
        let diff = 0
        for (let x = 0; x < bare.width; x++) {
          const i = (y * bare.width + x) * 4
          if ([0, 1, 2].some((c) => bare.pixels[i + c] !== lined.pixels[i + c])) diff++
        }
        if (diff > 250) rows.push(y)
      }
      const bands: number[][] = []
      for (const y of rows) {
        const band = bands.at(-1)
        if (band && band.at(-1) === y - 1) band.push(y)
        else bands.push([y])
      }
      return bands.map((b) => ((b[0] ?? 0) + (b.at(-1) ?? 0)) / 2)
    }
    const drawLine = (style: Record<string, unknown>, c: ResourceCache) =>
      renderDesign(ck, oneText('Lines under', style), 'f', bytes, c)
    const ulCache = placing(ck)
    for (const paint of [{ color: '#C0182BFF' }, { gradient: SWEEP }]) {
      const lined = { fontFamily: 'Noto Sans', fontSize: 64, underline: true, strikethrough: true, ...paint }
      const unlined = { ...lined, underline: false, strikethrough: false }
      const pRows = lineRows(drawLine(unlined, ulCache), drawLine(lined, ulCache))
      const rRows = lineRows(drawLine(unlined, cache), drawLine(lined, cache))
      expect(pRows).toHaveLength(2)
      pRows.forEach((row, i) => expect(Math.abs(row - (rRows[i] ?? 0))).toBeLessThanOrEqual(1))
    }
    ulCache.delete()

    const overlap = oneText('OOOO', { fontFamily: 'Noto Sans', fontSize: 96, fontWeight: 800, color: '#0000FF80' })
    const turn = (20 * Math.PI) / 180
    const ovCache = placing(ck, (line, along, _advance, offset) => [
      Math.cos(turn),
      Math.sin(turn),
      line.left + (along - line.left) / 2,
      line.baseline + offset,
    ])
    const cpu = overWhite(renderDesign(ck, overlap, 'f', bytes, ovCache))
    const pdf = await rasterisePdf(pdfium, renderVector(ck, overlap, 'f', bytes, 'pdf', ovCache))
    const svg = rasteriseSvg(renderVector(ck, overlap, 'f', bytes, 'svg', ovCache))
    ovCache.delete()
    const twice = ({ pixels }: Pixels) => pixels.filter((v, i) => i % 4 === 0 && v < 90).length
    expect(twice(cpu)).toBeGreaterThan(500)
    expect(Math.abs(twice(pdf) / twice(cpu) - 1)).toBeLessThan(0.1)
    expect(Math.abs(twice(svg) / twice(cpu) - 1)).toBeLessThan(0.1)
  })
})

// ---------------------------------------------------------------------------
// 3. Paragraph text styles, OpenType features, and wrap styles (#47)
// ---------------------------------------------------------------------------
describe('paragraph text styles, OpenType features, and wrap styles (#47)', () => {
  const layout = (text: string, more: Record<string, unknown> = {}, family = 'Noto Sans') =>
    layoutText(
      ck,
      TextProps.parse({
        x: 0,
        y: 0,
        width: 320,
        height: 200,
        text,
        style: { fontFamily: family, fontSize: 32, color: '#000000FF' },
        ...more,
      }),
      cache.resources(bytes),
    )
  const glyphsOf = (laid: ReturnType<typeof layout>) =>
    laid.blocks[0]?.paragraph
      .getShapedLines()
      .flatMap((line) => line.runs.map((run) => ({ size: run.size, glyphs: [...run.glyphs] }))) ?? []
  const style = (more: Record<string, unknown>, family = 'Noto Sans') => ({
    style: { fontFamily: family, fontSize: 32, color: '#000000FF', ...more },
  })
  const widthOf = (laid: ReturnType<typeof layout>) => laid.blocks[0]?.paragraph.getMaxIntrinsicWidth() ?? NaN
  const linesOf = (laid: ReturnType<typeof layout>) => {
    const block = laid.blocks[0]
    return (block?.paragraph.getLineMetrics() ?? []).map((l) => ({
      text: block?.text.slice(l.startIndex, l.endExcludingWhitespaces) ?? '',
      width: l.width,
      left: (block?.x ?? 0) + l.left,
    }))
  }

  it('lays out paragraph spacing, LTR/RTL lists, maxLines ellipsis, shrinkToFit, case, and empty-para carets', () => {
    const one = layout('Free delivery')
    const three = layout('Free delivery\nTwo-year warranty\nEasy returns', { paragraphSpacing: 10 })
    expect(three.height).toBeCloseTo(3 * one.height + 20, 5)

    const ltr = layout('Free delivery on every order over two thousand\n\nEasy returns', { list: 'number' })
    const [first, empty, last] = ltr.blocks
    expect([first?.marker !== null, empty?.marker, last?.marker !== null]).toEqual([true, null, true])
    expect(first?.x).toBeGreaterThan(first?.marker?.getMaxIntrinsicWidth() ?? 0)
    const rtl = layout('توصيل مجاني\nإرجاع سهل', { list: 'bullet' }, 'Noto Naskh Arabic')
    expect(rtl.blocks[0]?.markerX).toBeGreaterThan(rtl.blocks[0]?.paragraph.getMaxWidth() ?? NaN)

    const cut = layout(
      'Every bean we sell is roasted in the harbour the same morning it ships to you\nSecond paragraph',
      { maxLines: 2 },
    )
    expect(cut.blocks).toHaveLength(1)
    expect(cut.blocks[0]?.paragraph.getLineMetrics()).toHaveLength(2)
    expect(cut.blocks[0]?.paragraph.didExceedMaxLines()).toBe(true)

    const fits = layout('Fresh roast every morning', {
      boxMode: 'fixed',
      height: 60,
      shrinkToFit: { min: 10, max: 80 },
    })
    expect(fits.height).toBeLessThanOrEqual(60)
    expect(fits.scale * 32 * 4).toBeCloseTo(Math.round(fits.scale * 32 * 4), 6)
    const floor = layout('Fresh roast '.repeat(40), { boxMode: 'fixed', height: 60, shrinkToFit: { min: 20, max: 80 } })
    expect(floor.scale * 32).toBe(20)
    const ceiling = layout('Hi', { boxMode: 'fixed', height: 400, shrinkToFit: { min: 10, max: 120 } })
    expect(ceiling.scale * 32).toBe(120)

    const upper = layout('straße sale', { runs: [{ start: 0, end: 11, style: { textCase: 'upper' } }] })
    expect(upper.blocks[0]?.text).toBe('STRAßE SALE')
    const titled = layout("don't miss\nrock ’n’ roll\n80's hits", style({ textCase: 'title' }))
    expect(titled.blocks.map((b) => b.text)).toEqual(["Don't Miss", 'Rock ’N’ Roll', "80's Hits"])

    const paras = layout('One\n\nThree', { paragraphSpacing: 12 })
    expect(caretAt(ck, paras, 5, (paras.blocks[1]?.y ?? 0) + 2)).toBe(4)
    expect(selectionBoxes(ck, paras, 1, 7).map((b) => Math.round(b.y))).toEqual([
      0,
      Math.round(paras.blocks[2]?.y ?? NaN),
    ])
    for (const l of [one, three, ltr, rtl, cut, fits, floor, ceiling, upper, titled, paras]) l.delete()
  })

  it('applies percentage letter spacing and OpenType features (liga, tnum, native & synthetic smcp)', () => {
    const percent = layout('Summer sale', style({ fontSize: 80, letterSpacing: { unit: 'percent', value: 10 } }))
    const pixels = layout('Summer sale', style({ fontSize: 80, letterSpacing: { unit: 'px', value: 8 } }))
    expect(widthOf(percent)).toBeCloseTo(widthOf(pixels), 3)

    const on = layout('office')
    const off = layout('office', style({ features: { liga: false } }))
    expect(glyphsOf(off).flatMap((r) => r.glyphs)).toHaveLength(6)
    expect(glyphsOf(on).flatMap((r) => r.glyphs).length).toBeLessThan(6)

    const prop = style({ features: { pnum: true } })
    const plain = layout('1170 sold', prop)
    const tab = layout('1170 sold', { ...prop, runs: [{ start: 0, end: 4, style: { features: { tnum: true } } }] })
    expect(widthOf(tab)).toBeGreaterThan(widthOf(plain))

    const native = layout('Sale', style({ features: { smcp: true } }))
    expect(glyphsOf(native).map((r) => r.size)).toEqual([32])
    const synthetic = layout('Sale', style({ features: { smcp: true } }, 'Noto Sans Devanagari'))
    expect(synthetic.blocks[0]?.text).toBe('SALE')
    for (const l of [percent, pixels, on, off, plain, tab, native, synthetic]) l.delete()
  })

  it('balances and prettifies wrapped lines in LTR and RTL, keeping caret/selection/shrinkToFit intact', () => {
    const headline = 'Big summer sale on every jacket and shirt in store now'
    const spread = (widths: number[]) => Math.max(...widths) - Math.min(...widths)
    const auto = layout(headline)
    const balanced = layout(headline, { wrapStyle: 'balance' })
    expect(spread(linesOf(balanced).map((l) => l.width))).toBeLessThan(spread(linesOf(auto).map((l) => l.width)) / 2)

    const arabicBal = layout('تخفيضات الصيف الكبيرة على كل السترات والقمصان في المتجر الآن', {
      ...style({}, 'Noto Naskh Arabic'),
      wrapStyle: 'balance',
    })
    expect(arabicBal.rtl).toBe(true)
    for (const line of linesOf(arabicBal)) expect(line.left + line.width).toBeCloseTo(320, 0)

    const prettyText = 'Fresh coffee roasted every morning in small batches for you'
    const pretty = layout(prettyText, { wrapStyle: 'pretty' })
    expect(linesOf(pretty).at(-1)?.text).toBe('for you')
    const forAt = prettyText.indexOf('for')
    const lineTops = pretty.blocks[0]?.paragraph.getLineMetrics().map((l) => l.baseline - l.ascent) ?? []
    expect(caretPosition(ck, pretty, forAt).y).toBeCloseTo(lineTops[3] ?? NaN, 1)
    expect(caretAt(ck, pretty, 1, (lineTops[3] ?? 0) + 5)).toBe(forAt)

    const fit = { boxMode: 'fixed', height: 400, align: 'center', shrinkToFit: { min: 10, max: 120 } }
    const fitAuto = layout(headline, fit)
    const fitBal = layout(headline, { ...fit, wrapStyle: 'balance' })
    expect(fitBal.scale).toBe(fitAuto.scale)
    for (const l of [auto, balanced, arabicBal, pretty, fitAuto, fitBal]) l.delete()
  })
})
