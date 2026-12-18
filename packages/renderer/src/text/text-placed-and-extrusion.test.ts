import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { beforeAll, describe, expect, it } from 'vitest'

import type { Canvas, CanvasKit, Path, Typeface } from '@dazbee/canvaskit'
import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { framesOf, inOrder, parseDesign, type Point, shownGradient, TextProps, withRunStyle } from '@dazbee/schema'

import { color } from '../color.ts'
import { EVERYWHERE } from '../draw/paths.ts'
import { loadCanvasKit } from '../node.ts'
import { resourceCache, type Resources } from '../resources.ts'
import { render, type SceneLayer } from '../scene.ts'
import { textMeasure } from './cache.ts'
import { EXTRUSION_SHADE, extrusionReach, shadedColour, sweptOutlines } from './extrusion.ts'
import { layoutText } from './layout.ts'
import { inPlace, placedPoint, placeLetters } from './placed.ts'
import { passPaint, type TextPass } from './text-paint.ts'

let ck: CanvasKit
let shipped: Resources

beforeAll(async () => {
  ck = await loadCanvasKit()
  shipped = resourceCache(ck).resources({
    fonts: loadFontFiles(),
    fallbackFamilies: [...FALLBACK_FAMILIES],
    images: {},
  })
})

const FIXTURES = join(import.meta.dirname, '..', '..', '..', '..', 'tests', 'pixels', 'fixtures')
const PASSES: TextPass[] = [{ kind: 'fill' }, { kind: 'outline', under: false }, { kind: 'outline', under: true }]
const BOX = { x: 0, y: 0, width: 400, height: 200 }

const styleAt = (props: TextProps, offset: number) =>
  props.runs.reduce((s, r) => (r.start <= offset && offset < r.end ? withRunStyle(s, r.style) : s), props.style)

const unitsOf = (text: string) =>
  [...text].flatMap((ch, i, all) => {
    const unit = all.slice(0, i).join('').length
    return Array.from({ length: new TextEncoder().encode(ch).length }, () => unit)
  })

const paintOf = (style: TextProps['style'], pass: TextPass) => {
  const paint = passPaint(ck, style, pass, BOX)
  const drawn = paint && {
    color: [...paint.getColor()].map((c) => Math.round(c * 255)),
    stroke: paint.getStrokeWidth(),
    gradient: shownGradient(style),
  }
  paint?.delete()
  return drawn
}

const placedArgs = (text: string, runs: object[] = [], width = 2000) => {
  const props = TextProps.parse({
    x: 0,
    y: 0,
    width,
    height: 400,
    text,
    runs,
    style: { fontFamily: 'Noto Sans', fontSize: 40, color: '#000000FF' },
  })
  const laid = layoutText(ck, props, shipped)
  const args: { line: number; baseline: number; along: number; advance: number; offset: number }[] = []
  const placement = placeLetters(ck, laid, (line, along, advance, offset) => {
    args.push({ line: line.index, baseline: line.baseline, along, advance, offset })
    return inPlace(line, along, advance, offset)
  })
  const glyphs = placement.runs.flatMap((r) => [...r.glyphs])
  const advances = placement.runs.flatMap((r) => [...r.advances])
  placement.delete()
  laid.delete()
  return { args, glyphs, advances }
}

describe('placeLetters and placedPoint', () => {
  it('matches SkParagraph glyphs, typefaces, positions, and pass paints across Latin, Devanagari, and Arabic fixtures', () => {
    const allTexts = ['text-paint', 'text-styles'].flatMap((name) => {
      const parsed = parseDesign(JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), 'utf8')))
      if (!parsed.success) throw new Error(parsed.errors.join('\n'))
      const textsOf = (layers: readonly SceneLayer[]): SceneLayer[] =>
        layers.flatMap((l) => [...(l.type === 'text' ? [l] : []), ...textsOf(l.children)])
      return inOrder(parsed.design.pages).flatMap(([pageId]) =>
        framesOf(parsed.design, pageId).flatMap(([frameId]) =>
          textsOf(render(parsed.design, frameId, undefined, textMeasure(ck, shipped)).layers).map((layer) => ({
            label: `${name} ${frameId} ${layer.id}`,
            props: layer.props as TextProps,
          })),
        ),
      )
    })
    // Sample up to 4 representative texts per script family (covering runs, gradients, outlines, RTL, Devanagari).
    const byFamily = new Map<string, typeof allTexts>()
    for (const item of allTexts) {
      const list = byFamily.get(item.props.style.fontFamily) ?? []
      if (list.length < 4) list.push(item)
      byFamily.set(item.props.style.fontFamily, list)
    }
    expect(new Set(byFamily.keys())).toEqual(new Set(['Noto Sans', 'Noto Sans Devanagari', 'Noto Naskh Arabic']))

    for (const { props } of [...byFamily.values()].flat()) {
      const laid = layoutText(ck, props, shipped)
      laid.placed = placeLetters(ck, laid, inPlace)
      const expected: { block: number; glyph: number; x: number; y: number; typeface: Typeface; offset: number }[] = []
      for (const [block, b] of laid.blocks.entries()) {
        const units = unitsOf(b.text)
        const seen: { glyph: number; cluster: number; x: number; y: number }[] = []
        for (const line of b.paragraph.getShapedLines())
          for (const run of line.runs)
            run.glyphs.forEach((glyph, i) => {
              const x = b.x + (run.positions[2 * i] ?? 0)
              const y = laid.dy + b.y + (run.positions[2 * i + 1] ?? 0)
              const cluster = run.offsets[i] ?? 0
              if (
                seen.some(
                  (s) =>
                    s.glyph === glyph && s.cluster === cluster && Math.abs(s.x - x) < 0.5 && Math.abs(s.y - y) < 0.5,
                )
              )
                return
              seen.push({ glyph, cluster, x, y })
              const offset = b.start + Math.min(units[cluster] ?? b.text.length, b.text.length - 1)
              expected.push({ block, glyph, x, y, typeface: run.typeface, offset })
            })
      }
      const actual = laid.placed.runs.flatMap((run) =>
        [...run.glyphs].map((glyph, i) => ({ run, glyph, xform: [...run.xforms.subarray(4 * i, 4 * i + 4)] })),
      )
      expect(actual.map((a) => [a.run.block, a.glyph])).toEqual(expected.map((e) => [e.block, e.glyph]))
      actual.forEach(({ run, xform }, i) => {
        const e = expected[i]
        if (!e) throw new Error('a glyph too many')
        expect([xform[0], xform[1]]).toEqual([1, 0])
        expect(xform[2]).toBeCloseTo(e.x, 3)
        expect(xform[3]).toBeCloseTo(e.y, 3)
        const typeface = run.font.getTypeface()
        expect(typeface?.isAliasOf(e.typeface)).toBe(true)
        typeface?.delete()
        for (const pass of PASSES) expect(paintOf(run.style, pass)).toEqual(paintOf(styleAt(props, e.offset), pass))
      })
      for (const typeface of new Set(expected.map((e) => e.typeface))) typeface.delete()
      laid.delete()
    }
  })

  it('handles synthetic bold/italic, rotated glyph boxes, raised/sups offsets, wrapped lines, and split ligatures', () => {
    expect(
      inPlace({ block: 0, index: 0, baseline: 50, left: 0, width: 100, ascent: 40, descent: 10 }, 12, 20, -3),
    ).toEqual([1, 0, 12, 47])
    expect(placedPoint([1, 0, 10, 20], 3, -4)).toEqual([13, 16])
    expect(placedPoint([0, 1, 10, 20], 3, -4)).toEqual([14, 23])

    // Synthetic embolden & oblique on Arabic
    const ar = TextProps.parse({
      x: 0,
      y: 0,
      width: 400,
      height: 100,
      text: 'مرحبا',
      style: {
        fontFamily: 'Noto Naskh Arabic',
        fontSize: 40,
        fontWeight: 900,
        fontStyle: 'italic',
        color: '#000000FF',
      },
    })
    const laidAr = layoutText(ck, ar, shipped)
    laidAr.placed = placeLetters(ck, laidAr, inPlace)
    expect(laidAr.placed.runs.every((r) => r.font.isEmbolden() && r.font.getSkewX() === -0.25)).toBe(true)
    laidAr.delete()

    // Rotated glyph box
    const hi = TextProps.parse({
      x: 0,
      y: 0,
      width: 400,
      height: 100,
      text: 'HI',
      style: { fontFamily: 'Noto Sans', fontSize: 40, color: '#000000FF' },
    })
    const laidHi = layoutText(ck, hi, shipped)
    const quarter = placeLetters(ck, laidHi, (line, along, _adv, offset) => [0, 1, along, line.baseline + offset])
    const flat = placeLetters(ck, laidHi, inPlace)
    const metrics = laidHi.blocks[0]?.paragraph.getLineMetrics()[0]
    const [turned, straight] = [quarter.runs[0], flat.runs[0]]
    if (!metrics || !turned || !straight) throw new Error('missing runs')
    const [ox = 0, oy = 0] = [straight.xforms[2], straight.xforms[3]]
    const advance = straight.advances[0] ?? 0
    expect([...turned.boxes.subarray(0, 4)].map((v) => +v.toFixed(3))).toEqual(
      [ox + metrics.ascent, oy, ox + metrics.ascent, oy + advance].map((v) => +v.toFixed(3)),
    )
    quarter.delete()
    flat.delete()
    laidHi.delete()

    // Raised & superscript baseline offsets, wrapped lines, and split ligature cluster
    expect(placedArgs('$99', [{ start: 0, end: 1, style: { raise: 30 } }]).args.map((a) => a.offset)).toEqual([
      -12, 0, 0,
    ])
    expect(placedArgs('E x2', [{ start: 2, end: 4, style: { features: { sups: true } } }]).args[2]?.offset).toBeCloseTo(
      -14,
      0,
    )
    const wrapped = placedArgs('aaaa bbbb', [], 120)
    expect(wrapped.args.slice(0, 4).map((a) => a.line)).toEqual([0, 0, 0, 0])
    expect(wrapped.args.slice(-4).map((a) => a.line)).toEqual([1, 1, 1, 1])

    const whole = placedArgs('office')
    const split = placedArgs('office', [{ start: 2, end: 3, style: { color: '#FF0000FF' } }])
    expect(split.glyphs).toEqual(whole.glyphs)
    split.advances.forEach((adv, i) => expect(adv).toBeCloseTo(whole.advances[i] ?? 0, 2))
  })
})

describe('text extrusion', () => {
  const SAMPLES = 120
  const rgba = (width: number, height: number) => ({
    width,
    height,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  })
  const textOf = (text: string, props: Record<string, unknown> = {}, style: Record<string, unknown> = {}) =>
    TextProps.parse({
      x: 0,
      y: 0,
      width: 600,
      height: 100,
      boxMode: 'autoWidth',
      text,
      style: { fontFamily: 'Noto Sans', fontWeight: 800, fontSize: 80, color: '#000000FF', ...style },
      ...props,
    })

  function outlinesOf(draw: (canvas: Canvas) => void): Path {
    const recorder = new ck.PictureRecorder()
    draw(recorder.beginRecording(EVERYWHERE))
    const picture = recorder.finishRecordingAsPicture()
    recorder.delete()
    const outlines = ck.GlyphOutlines(picture)
    picture.delete()
    return outlines
  }
  function letterOutlines(props: TextProps): Path {
    const laid = layoutText(ck, { ...props, extrusion: undefined }, shipped)
    const outlines = outlinesOf((canvas) => {
      for (const b of laid.blocks) {
        canvas.drawParagraph(b.paragraph, b.x, laid.dy + b.y)
        if (b.marker) canvas.drawParagraph(b.marker, b.markerX, laid.dy + b.y + b.markerY)
      }
    })
    laid.delete()
    return outlines
  }
  function sampledSweep(path: Path, reach: Point): Path {
    const builder = new ck.PathBuilder()
    for (let i = 0; i <= SAMPLES; i++)
      builder.addPath(path, ck.Matrix.translated((reach.x * i) / SAMPLES, (reach.y * i) / SAMPLES))
    return builder.detachAndDelete()
  }
  function coverage(path: Path, width: number, height: number, dx = 0, dy = 0): Uint8Array {
    const surface = ck.MakeSurface(width, height)
    if (!surface) throw new Error('no surface')
    const canvas = surface.getCanvas()
    const paint = new ck.Paint()
    canvas.translate(dx, dy)
    canvas.drawPath(path, paint)
    const pixels = canvas.readPixels(0, 0, rgba(width, height)) as Uint8Array
    paint.delete()
    surface.dispose()
    return pixels.filter((_, i) => i % 4 === 3)
  }
  function inSweep(letters: Path, reach: Point, x: number, y: number): boolean {
    const steps = 1920
    for (let i = 0; i <= steps; i++)
      if (letters.contains(x - (reach.x * i) / steps, y - (reach.y * i) / steps)) return true
    return false
  }
  function compared(a: Path, b: Path, width: number, height: number, holds: (x: number, y: number) => boolean) {
    const [first, second] = [coverage(a, width, height, 20, 20), coverage(b, width, height, 20, 20)]
    let differing = 0
    const wrong: string[] = []
    for (let i = 0; i < first.length; i++) {
      if (first[i] === second[i]) continue
      differing++
      const [x, y] = [(i % width) - 20 + 0.5, Math.floor(i / width) - 20 + 0.5]
      if (a.contains(x, y) !== holds(x, y)) wrong.push(`(${x}, ${y})`)
    }
    return { differing, wrong, covered: first.filter((v) => v > 0).length }
  }
  function reversedContours(path: Path): Path {
    const cmds = path.toCmds()
    const contours: number[][][] = []
    for (let i = 0; i < cmds.length;) {
      const verb = cmds[i] ?? 0
      const count = { [ck.MOVE_VERB]: 1, [ck.LINE_VERB]: 1, [ck.QUAD_VERB]: 2, [ck.CUBIC_VERB]: 3 }[verb] ?? 0
      if (verb === ck.MOVE_VERB) contours.push([[...cmds.subarray(i + 1, i + 3)]])
      else if (count > 0) contours.at(-1)?.push([...cmds.subarray(i + 1, i + 1 + 2 * count)])
      i += 1 + 2 * count
    }
    const out: number[] = []
    for (const contour of contours) {
      const [start = [0, 0], ...pieces] = contour
      out.push(ck.MOVE_VERB, ...(pieces.at(-1)?.slice(-2) ?? start))
      for (let p = pieces.length - 1; p >= 0; p--) {
        const piece = pieces[p] ?? []
        const before = (p > 0 ? pieces[p - 1]?.slice(-2) : start) ?? start
        const controls: number[] = []
        for (let k = piece.length - 4; k >= 0; k -= 2) controls.push(piece[k] ?? 0, piece[k + 1] ?? 0)
        const verb = [ck.LINE_VERB, ck.QUAD_VERB, ck.CUBIC_VERB][piece.length / 2 - 1] ?? ck.LINE_VERB
        out.push(verb, ...controls, ...before)
      }
      out.push(ck.CLOSE_VERB)
    }
    const reversed = ck.Path.MakeFromCmds(out)
    if (!reversed) throw new Error('could not reverse path')
    return reversed
  }

  it('computes extrusionReach, shadedColour, box growth (autoWidth/autoHeight/fixed/curved/empty), and sides caching', () => {
    expect(extrusionReach({ depth: 25, angle: 0 }, 80)).toEqual({ x: 20, y: 0 })
    expect(extrusionReach({ depth: 10, angle: 45 }, 100)).toEqual({ x: 7.071, y: 7.071 })
    expect(extrusionReach({ depth: 0, angle: 45 }, 80)).toBeNull()
    expect(shadedColour('#FF0000FF')).toBe('#A60000FF')
    for (const hex of ['#E53935FF', '#1E88E580']) {
      const surface = ck.MakeSurface(1, 1)
      if (!surface) throw new Error('no surface')
      surface.getCanvas().drawColor(color(ck, hex), ck.BlendMode.Src)
      surface.getCanvas().drawColor(color(ck, EXTRUSION_SHADE))
      const drawn = [...(surface.getCanvas().readPixels(0, 0, rgba(1, 1)) as Uint8Array)]
      surface.dispose()
      const shaded = shadedColour(hex)
      const exp = [1, 3, 5, 7].map((at) => Number.parseInt(shaded.slice(at, at + 2), 16))
      drawn.forEach((v, i) => expect(Math.abs(v - (exp[i] ?? 0))).toBeLessThanOrEqual(1))
    }

    const box = (props: TextProps) => {
      const laid = layoutText(ck, props, shipped)
      const out = { width: laid.width, height: laid.height, x: laid.blocks[0]?.x ?? 0, y: laid.blocks[0]?.y ?? 0 }
      laid.delete()
      return out
    }
    const plain = box(textOf('SALE', {}, { fontSize: 120 }))
    expect(box(textOf('SALE', { extrusion: { depth: 20, angle: 225 } }, { fontSize: 120 }))).toEqual({
      width: Math.ceil(plain.width + 24 * Math.SQRT1_2),
      height: Math.ceil(plain.height + 24 * Math.SQRT1_2),
      x: 16.971,
      y: 16.971,
    })
    const empty = layoutText(ck, textOf('   ', { extrusion: { depth: 100, angle: 200 } }), shipped)
    expect(empty.sidesReach).toBeNull()
    empty.delete()

    const autoH = { boxMode: 'autoHeight', width: 300 }
    const plainH = box(textOf('Big summer sale', autoH, { fontSize: 120 }))
    expect(
      box(textOf('Big summer sale', { ...autoH, extrusion: { depth: 15, angle: 135 } }, { fontSize: 120 })).height,
    ).toBe(Math.ceil(plainH.height + 18 * Math.SQRT1_2))

    // Sides memoized until layout.delete()
    const laid = layoutText(ck, textOf('Deep', { extrusion: { depth: 20, angle: 45 } }), shipped)
    const made = laid.sides()
    expect(made).not.toBeNull()
    expect(laid.sides()).toBe(made)
    laid.delete()
    expect(made?.isDeleted()).toBe(true)
  })

  it('sweeps letters, list markers, counters, reversed contours, and overlapping opposite-winding contours without backtracking', () => {
    // List markers + letters swept along angle
    const listProps = textOf('Big\nsale', { list: 'number', extrusion: { depth: 12, angle: 60 } }, { fontWeight: 400 })
    const laidList = layoutText(ck, listProps, shipped)
    const listReach = laidList.sidesReach
    const listSides = laidList.sides()?.copy() ?? null
    laidList.delete()
    if (!listReach || !listSides) throw new Error('no sides')
    const listLetters = letterOutlines(listProps)
    const listSampled = sampledSweep(listLetters, listReach)
    const listCmp = compared(listSides, listSampled, 360, 280, (x, y) => inSweep(listLetters, listReach, x, y))
    for (const p of [listSides, listLetters, listSampled]) p.delete()
    expect(listCmp.covered).toBeGreaterThan(2_000)
    expect(listCmp.wrong).toEqual([])
    expect(listCmp.differing).toBeLessThan(listCmp.covered / 500)

    // Swept outlines across diagonal, negative, and axis-aligned vectors
    const letters = letterOutlines(textOf('SALE 50% Og&', {}, { fontWeight: 400 }))
    for (const by of [
      { x: 16.4, y: 11.2 },
      { x: -10, y: -12 },
      { x: 20, y: 0 },
    ]) {
      const sides = sweptOutlines(ck, [letters], by)
      const sampled = sampledSweep(letters, by)
      const cmp = compared(sides, sampled, 600, 160, (x, y) => inSweep(letters, by, x, y))
      sides.delete()
      sampled.delete()
      expect(cmp.covered).toBeGreaterThan(8_000)
      expect(cmp.wrong).toEqual([])
      expect(cmp.differing).toBeLessThan(cmp.covered / 500)
    }
    letters.delete()

    // Counter stays open except inner wall band
    const reach = { x: 16, y: 12 }
    const bigO = letterOutlines(textOf('O', {}, { fontSize: 180 }))
    const oSides = sweptOutlines(ck, [bigO], reach)
    const [left = 0, top = 0, right = 0, bottom = 0] = bigO.computeTightBounds()
    const [w, h] = [Math.ceil(right) + 50, Math.ceil(bottom) + 50]
    const [shown, swept] = [coverage(bigO, w, h), coverage(oSides, w, h)]
    const at = (px: Uint8Array, x: number, y: number) => px[Math.round(y) * w + Math.round(x)] ?? 0
    const mid = { x: (left + right) / 2, y: (top + bottom) / 2 }
    let edge = Math.round(mid.x)
    while (edge > left && at(shown, edge - 1, mid.y) === 0) edge--
    bigO.delete()
    oSides.delete()
    expect([at(shown, mid.x, mid.y), at(swept, mid.x, mid.y)]).toEqual([0, 0])
    expect(at(swept, edge + reach.x / 2, mid.y + reach.y / 2)).toBe(255)

    // Reversed contour winding parity & opposite-winding union
    const windingLetters = letterOutlines(textOf('Og8 ब', {}, { fontWeight: 700 }))
    const reversed = reversedContours(windingLetters)
    const s1 = sweptOutlines(ck, [windingLetters], reach)
    const s2 = sweptOutlines(ck, [reversed], reach)
    const wCmp = compared(s1, s2, 540, 160, (x, y) => s2.contains(x, y))
    for (const p of [windingLetters, reversed, s1, s2]) p.delete()
    expect(wCmp.differing).toBe(0)
    expect(wCmp.wrong).toEqual([])

    // No collinear backtracking on step polygon
    const step = new ck.PathBuilder().addPolygon([0, 10, 5, 10, 5, 0, 10, 0, 10, 20, 0, 20], true).detachAndDelete()
    const stepSides = sweptOutlines(ck, [step], { x: 10, y: 0 })
    const cmds = stepSides.toCmds()
    const pts: [number, number][] = []
    for (let i = 0; i < cmds.length; i += cmds[i] === ck.CLOSE_VERB ? 1 : 3)
      if (cmds[i] !== ck.CLOSE_VERB) pts.push([cmds[i + 1] ?? 0, cmds[i + 2] ?? 0])
    const turnsBack = pts.some(([x, y], i) => {
      const [px, py] = pts[i - 1] ?? [x, y]
      const [nx, ny] = pts[i + 1] ?? [x, y]
      return (px - x) * (nx - x) + (py - y) * (ny - y) > 0 && (px - x) * (ny - y) === (py - y) * (nx - x)
    })
    step.delete()
    stepSides.delete()
    expect(pts.length).toBeGreaterThan(4)
    expect(turnsBack).toBe(false)
  })
})
