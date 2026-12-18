import { beforeAll, describe, expect, it } from 'vitest'

import type { CanvasKit, Paragraph } from '@dazbee/canvaskit'
import { scaleText } from '@dazbee/doc'
import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { type TextBounce, type TextCurve, TextProps } from '@dazbee/schema'

import { loadCanvasKit } from '../node.ts'
import { resourceCache, type Resources } from '../resources.ts'
import { bounceMove, movesLetters } from './bounce.ts'
import { paragraphCache, textMeasure } from './cache.ts'
import { curveLetters } from './curve.ts'
import { layoutText, type TextLayout } from './layout.ts'
import { inPlace, placedBounds, placedPoint, placeLetters } from './placed.ts'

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

const textOf = (value: string, more: Record<string, unknown> = {}, family = 'Noto Sans') =>
  TextProps.parse({
    x: 0,
    y: 0,
    width: 2000,
    height: 100,
    text: value,
    style: { fontFamily: family, fontSize: 40, color: '#000000FF' },
    ...more,
  })

describe('layoutText core, balance wrapping, curved text, and image fills', () => {
  const glyphs = (props: TextProps) => {
    const laid = layoutText(ck, props, shipped)
    const out = (laid.blocks[0]?.paragraph.getShapedLines() ?? []).flatMap((line) =>
      line.runs.flatMap((run) =>
        [...run.glyphs].map((id, i) => ({ id, size: run.size, y: run.positions[i * 2 + 1] ?? 0 })),
      ),
    )
    const height = laid.height
    laid.delete()
    return { glyphs: out, height }
  }
  const sups = (start: number, end: number) => [{ start, end, style: { features: { sups: true } } }]
  const subs = (start: number, end: number) => [{ start, end, style: { features: { subs: true } } }]

  it('draws native and synthetic superscripts/subscripts, raises, list markers, and superSubShift', () => {
    const plain = glyphs(textOf('x2'))
    const nativeSup = glyphs(textOf('x2', { runs: sups(1, 2) }))
    expect(nativeSup.glyphs[1]?.id).not.toBe(plain.glyphs[1]?.id)
    expect([nativeSup.glyphs[1]?.size, nativeSup.glyphs[1]?.y]).toEqual([40, plain.glyphs[1]?.y])

    const plainE = glyphs(textOf('E x2'))
    const synthSup = glyphs(textOf('E x2', { runs: sups(2, 4) }))
    expect(synthSup.glyphs.slice(2).map((g) => g.size)).toEqual([24, 24])
    expect((synthSup.glyphs[2]?.y ?? 0) - (plainE.glyphs[2]?.y ?? 0)).toBeCloseTo(-14, 0)
    expect(synthSup.height).toBe(plainE.height)

    // Arabic synthetic subscript
    const plainAr = glyphs(textOf('مرحبا', {}, 'Noto Naskh Arabic'))
    const synthSub = glyphs(textOf('مرحبا', { runs: subs(0, 5) }, 'Noto Naskh Arabic'))
    expect((synthSub.glyphs[0]?.y ?? 0) - (plainAr.glyphs[0]?.y ?? 0)).toBeCloseTo(3, 0)
    expect(synthSub.height).toBe(plainAr.height)

    // List marker unaffected by paragraph superscript
    const marker = (runs: object[]) => {
      const laid = layoutText(ck, textOf('12', { runs, list: 'number' }), shipped)
      const ids = (laid.blocks[0]?.marker?.getShapedLines() ?? []).flatMap((l) => l.runs.flatMap((r) => [...r.glyphs]))
      laid.delete()
      return ids
    }
    expect(marker(sups(0, 2))).toEqual(marker([]))

    // Raise stacks with made-up & native superscripts and reports superSubShift
    const raised = glyphs(
      textOf('E x2', { runs: [{ start: 2, end: 4, style: { features: { sups: true }, raise: 50 } }] }),
    )
    expect((raised.glyphs[2]?.y ?? 0) - (plainE.glyphs[2]?.y ?? 0)).toBeCloseTo(-34, 0)
    const laidShift = layoutText(ck, textOf('$9', { runs: [{ start: 0, end: 1, style: { raise: -60 } }] }), shipped)
    expect(laidShift.superSubShift).toBeCloseTo(24, 6)
    laidShift.delete()
  })

  it('never breaks words under balanced wrapping and caches image-filled text letters', () => {
    const broken: number[] = []
    for (const size of [60, 63, 68, 73, 77, 82, 87, 91, 96, 103, 110]) {
      const props = TextProps.parse({
        x: 0,
        y: 0,
        width: 400,
        height: 100,
        text: 'The Stride Air is here',
        wrapStyle: 'balance',
        style: { fontFamily: 'Noto Sans', fontWeight: 800, fontSize: size, color: '#000000FF', textCase: 'upper' },
      })
      const laid = layoutText(ck, props, shipped)
      const starts = (laid.blocks[0]?.paragraph.getLineMetrics() ?? []).map((line) => line.startIndex)
      laid.delete()
      if (starts.some((start) => start > 0 && props.text[start - 1] !== ' ')) broken.push(size)
    }
    expect(broken).toEqual([])

    // Image fills per block + cached laid.letters() positions
    const img = (assetId: string, visible = true) => ({ type: 'image', assetId, fit: 'fill', opacity: 1, visible })
    const laid = layoutText(
      ck,
      textOf('Gold and wood\nplain', {
        runs: [
          { start: 0, end: 4, style: { image: img('gold') } },
          { start: 9, end: 13, style: { image: img('wood'), underline: true } },
          { start: 5, end: 8, style: { image: img('hidden', false) } },
        ],
      }),
      shipped,
    )
    expect(laid.blocks[0]?.images.map((i) => i.assetId)).toEqual(['gold', 'wood'])
    expect(laid.blocks[1]?.images).toEqual([])
    const letters = laid.letters()
    expect(laid.letters()).toBe(letters)
    const glyphsOf = (p: Paragraph, dy: number) =>
      p
        .getShapedLines()
        .flatMap((l) =>
          l.runs.flatMap((r) =>
            [...r.glyphs].map((g, i) => [g, r.positions[2 * i], (r.positions[2 * i + 1] ?? 0) + dy]),
          ),
        )
    laid.blocks.forEach((b, i) => {
      const placed = letters.runs
        .filter((r) => r.block === i)
        .flatMap((r) => [...r.glyphs].map((g, n) => [g, (r.xforms[4 * n + 2] ?? 0) - b.x, r.xforms[4 * n + 3]]))
      expect(placed).toEqual(glyphsOf(b.paragraph, laid.dy + b.y))
    })
    laid.delete()
  })

  it('lays out curved text on single lines, shrinks to fit with straightBox, and doubles under scaleText(2)', () => {
    const badge = (more: Record<string, unknown> = {}) =>
      TextProps.parse({
        x: 0,
        y: 0,
        width: 120,
        height: 40,
        text: 'Fresh and local produce\nEvery day',
        boxMode: 'fixed',
        align: 'justify',
        wrapStyle: 'balance',
        list: 'bullet',
        maxLines: 1,
        shrinkToFit: { min: 8, max: 40 },
        style: { fontFamily: 'Noto Sans', fontSize: 40, color: '#000000FF' },
        curve: { shape: 'arcUp', amount: 50 },
        ...more,
      })
    const placedOf = (props: TextProps) => {
      const laid = layoutText(ck, props, shipped)
      const out = {
        xforms: (laid.placed?.runs ?? []).flatMap((r) => [...r.xforms]),
        width: laid.width,
        height: laid.height,
        markers: laid.blocks.filter((b) => b.marker).length,
        lineCounts: laid.blocks.map((b) => b.paragraph.getLineMetrics().length),
      }
      laid.delete()
      return out
    }

    const unshrunk = placedOf(badge({ shrinkToFit: undefined }))
    expect(unshrunk.lineCounts).toEqual([1, 1])
    expect(unshrunk.markers).toBe(0)
    expect(unshrunk.width).toBeGreaterThan(300)
    expect(placedOf(badge({ shrinkToFit: undefined, boxMode: 'autoWidth', width: 900 }))).toEqual(unshrunk)

    const shrunk = placedOf(badge({ width: 220, shrinkToFit: { min: 8, max: 40 } }))
    expect(shrunk.width).toBeLessThanOrEqual(220.5)
    const withStraight = placedOf(
      badge({ width: 900, straightBox: { width: 220 / 40, height: 1 }, shrinkToFit: { min: 8, max: 40 } }),
    )
    expect(withStraight.width).toBeCloseTo(shrunk.width, 1)

    for (const shape of ['arcUp', 'circle', 'wave'] as const) {
      const props = badge({ curve: { shape, amount: 70 }, list: undefined, shrinkToFit: undefined })
      const once = placedOf(props)
      const twice = placedOf({ ...props, ...scaleText(props, 2) })
      expect(Math.abs(twice.width - 2 * once.width)).toBeLessThanOrEqual(2)
      expect(Math.abs(twice.height - 2 * once.height)).toBeLessThanOrEqual(2)
    }
  })
})

describe('paragraphCache and textMeasure', () => {
  const freed = (laid: TextLayout) => laid.blocks.every((b) => b.paragraph.isDeleted())

  it('reuses cached layouts, invalidates on wrapStyle/curve/fonts, evicts LRU, and measures curved text width-independently', () => {
    const emptyRes = () => ({ fonts: ck.FontCollection.Make(), fallbackFamilies: [] })
    const cache = paragraphCache(2)
    const fonts = emptyRes()
    const a = cache.layout(ck, textOf('a'), fonts)
    expect(cache.layout(ck, textOf('a'), fonts)).toBe(a)
    expect(cache.layout(ck, textOf('a', { wrapStyle: 'balance' }), fonts)).not.toBe(a)
    const b = cache.layout(ck, textOf('b'), fonts)
    const c = cache.layout(ck, textOf('c', { curve: { shape: 'arcUp', amount: 50 } }), fonts)
    expect([freed(a), freed(b), freed(c)]).toEqual([true, false, false])

    const after = cache.layout(ck, textOf('a'), emptyRes())
    expect([freed(b), freed(c)]).toEqual([true, true])
    cache.delete()
    expect(freed(after)).toBe(true)

    const curvedProps = textOf('Round the badge', { curve: { shape: 'circle', amount: 80 } })
    const laid = layoutText(ck, curvedProps, shipped)
    const bounds = laid.placed && placedBounds(laid.placed.runs)
    laid.delete()
    const size = { width: Math.ceil(bounds?.width ?? 0), height: Math.ceil(bounds?.height ?? 0) }
    const measure = textMeasure(ck, shipped)
    for (const width of [null, 50, 2000]) expect(measure(curvedProps, width)).toEqual(size)
  })
})

describe('curveLetters', () => {
  interface Glyph {
    x: number
    y: number
    angle: number
    advance: number
    straightX: number
    baseline: number
  }
  const curved = (text: string, curve: TextCurve, more: Record<string, unknown> = {}) => {
    const props = textOf(text, { width: 100, height: 100, boxMode: 'autoWidth', ...more })
    const straight = layoutText(ck, props, shipped)
    const lines = straight.blocks.flatMap((b) =>
      b.paragraph.getLineMetrics().map((m) => ({ left: b.x + m.left, width: m.width, baseline: b.y + m.baseline })),
    )
    const flat = placeLetters(ck, straight, inPlace)
    const { placed, width, height } = curveLetters(ck, straight, curve, props.style.fontSize)
    const glyphs: Glyph[] = []
    const ids = {
      curved: placed.runs.flatMap((r) => [...r.glyphs]),
      straight: flat.runs.flatMap((r) => [...r.glyphs]),
    }
    placed.runs.forEach((run, r) => {
      const flatRun = flat.runs[r]
      if (!flatRun) throw new Error('missing flat run')
      for (let i = 0; i < run.glyphs.length; i++) {
        const xform = run.xforms.subarray(4 * i, 4 * i + 4)
        const advance = run.advances[i] ?? 0
        const [x, y] = placedPoint(xform, advance / 2, 0)
        glyphs.push({
          x,
          y,
          angle: Math.atan2(xform[1] ?? 0, xform[0] ?? 1),
          advance,
          straightX: (flatRun.xforms[4 * i + 2] ?? 0) + advance / 2,
          baseline: flatRun.xforms[4 * i + 3] ?? 0,
        })
      }
    })
    const boxes = placed.runs.flatMap((r) => [...r.boxes])
    placed.delete()
    flat.delete()
    straight.delete()
    return { glyphs, lines, width, height, boxes, ids }
  }
  const lineOf = (glyphs: readonly Glyph[], n: number) => {
    const baselines = [...new Set(glyphs.map((g) => g.baseline))].sort((a, b) => a - b)
    return glyphs.filter((g) => g.baseline === baselines[n])
  }
  const centreOf = (g: Glyph, r: number, up: boolean) =>
    up
      ? [g.x - r * Math.sin(g.angle), g.y + r * Math.cos(g.angle)]
      : [g.x + r * Math.sin(g.angle), g.y - r * Math.cos(g.angle)]
  const longestOf = (lines: readonly { width: number }[]) => Math.max(...lines.map((l) => l.width))

  it('sets arcUp, arcDown, circle (no-space and Arabic word-space), and wave geometry accurately', () => {
    const up = curved('CURVED TEXT', { shape: 'arcUp', amount: 100 })
    const rUp = longestOf(up.lines) / Math.PI
    const midUp = (up.lines[0]?.left ?? 0) + longestOf(up.lines) / 2
    const [cx = 0, cy = 0] = centreOf(up.glyphs[0] as Glyph, rUp, true)
    for (const g of up.glyphs) {
      const [x, y] = centreOf(g, rUp, true)
      expect(x).toBeCloseTo(cx, 2)
      expect(y).toBeCloseTo(cy, 2)
      expect(g.angle).toBeCloseTo((g.straightX - midUp) / rUp, 4)
    }

    const down = curved('CURVED TEXT', { shape: 'arcDown', amount: 60 })
    const rDown = longestOf(down.lines) / (0.6 * Math.PI)
    const [dcx = 0, dcy = 0] = centreOf(down.glyphs[0] as Glyph, rDown, false)
    expect(down.glyphs.every((g) => g.y > dcy)).toBe(true)
    expect(centreOf(down.glyphs.at(-1) as Glyph, rDown, false)[0]).toBeCloseTo(dcx, 2)

    // Circle preserving Arabic joining forms by widening spaces between words
    const ar = curved('عروض الصيف الكبرى', { shape: 'circle', amount: 0 })
    expect(ar.ids.curved).toEqual(ar.ids.straight)
    const ring = [...ar.glyphs].sort((a, b) => a.straightX - b.straightX)
    const rAr = (longestOf(ar.lines) * 2) / (2 * Math.PI)
    const extras = ring
      .slice(1)
      .map((g, i) => (g.angle - (ring[i] as Glyph).angle) * rAr - (g.straightX - (ring[i] as Glyph).straightX))
    expect(extras.filter((e) => Math.abs(e) > 0.01)).toHaveLength(2)

    // Wave matches y = -A sin(2*pi*x/lambda) arc-length
    const wave = curved('WAVY OFFER', { shape: 'wave', amount: 80 })
    const [a, k] = [0.8 * 40, (2 * Math.PI) / (6 * 40)]
    const alongSine = (s: number) => {
      const speed = (x: number) => Math.hypot(1, a * k * Math.cos(k * x))
      let [x, run] = [0, 0]
      const h = 0.002
      while (run + speed(x + h / 2) * h < s) {
        run += speed(x + h / 2) * h
        x += h
      }
      x += (s - run) / speed(x)
      return { x, y: -a * Math.sin(k * x), slope: -a * k * Math.cos(k * x) }
    }
    const start = wave.lines[0]?.left ?? 0
    const first = wave.glyphs[0] as Glyph
    const origin = alongSine(first.straightX - start)
    for (const g of wave.glyphs) {
      const on = alongSine(g.straightX - start)
      expect(g.x - first.x).toBeCloseTo(on.x - origin.x, 1)
      expect(g.y - first.y).toBeCloseTo(on.y - origin.y, 1)
      expect(g.angle).toBeCloseTo(Math.atan(on.slope), 2)
    }
  })

  it('handles parallel multi-line curves, alignment, raised normal offset, amount 0, and subnormal amounts', () => {
    const arc = curved('BIG SUMMER SALE\nNOW ON', { shape: 'arcUp', amount: 50 }, { align: 'center' })
    const r = longestOf(arc.lines) / (0.5 * Math.PI)
    const step = (arc.lines[1]?.baseline ?? 0) - (arc.lines[0]?.baseline ?? 0)
    const [cx = 0, cy = 0] = centreOf(lineOf(arc.glyphs, 0)[0] as Glyph, r, true)
    for (const g of lineOf(arc.glyphs, 1)) {
      const [x, y] = centreOf(g, r - step, true)
      expect(x).toBeCloseTo(cx, 2)
      expect(y).toBeCloseTo(cy, 2)
    }

    // Raised glyph offsets along curve normal
    const sups = [{ start: 5, end: 7, style: { features: { sups: true } } }]
    const flat = curved('RAISEx2', { shape: 'arcUp', amount: 0 }, { runs: sups })
    const shift = (flat.glyphs[5]?.y ?? 0) - (flat.glyphs[0]?.y ?? 0)
    const raised = curved('RAISEx2', { shape: 'arcUp', amount: 70 }, { runs: sups })
    const rRaised = longestOf(raised.lines) / (0.7 * Math.PI)
    const [rcx = 0, rcy = 0] = centreOf(raised.glyphs[0] as Glyph, rRaised, true)
    const raisedG = raised.glyphs[5] as Glyph
    expect(Math.hypot(raisedG.x - rcx, raisedG.y - rcy)).toBeCloseTo(rRaised - shift, 1)

    // Amount 0 & subnormal 1e-320 stability and corner origin
    const zero = curved('FLAT\nTEXT', { shape: 'wave', amount: 0 })
    expect(zero.glyphs.every((g) => g.angle === 0)).toBe(true)
    const tiny = curved('Hello\nworld two', { shape: 'arcUp', amount: 1e-320 })
    expect(Number.isFinite(tiny.width) && Number.isFinite(tiny.height)).toBe(true)
    const [t0, t1] = [lineOf(tiny.glyphs, 0)[0] as Glyph, lineOf(tiny.glyphs, 1)[0] as Glyph]
    expect(t1.y - t0.y).toBeCloseTo((tiny.lines[1]?.baseline ?? 0) - (tiny.lines[0]?.baseline ?? 0), 3)
  })
})

describe('bounce and letter turns', () => {
  function u(n: number): number {
    let a = n >>> 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 31 - 1
  }
  function expected(straight: number[], advance: number, raise: number, turn: number): number[] {
    const [, , x = 0, y = 0] = straight
    const angle = (turn * Math.PI) / 180
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    return [cos, sin, x + advance / 2 - (cos * advance) / 2, y - (sin * advance) / 2 - raise]
  }
  function moved(props: TextProps) {
    const laid = layoutText(ck, props, shipped)
    const plain = {
      ...props,
      style: { ...props.style },
      runs: props.runs.map((r) => ({ ...r, style: { ...r.style } })),
    }
    delete plain.bounce
    delete plain.style.turn
    for (const run of plain.runs) delete run.style.turn
    const straightLaid = layoutText(ck, plain, shipped)
    const straight = placeLetters(ck, straightLaid, inPlace)
    if (!laid.placed) throw new Error('not placed')
    const glyphs = laid.placed.runs.flatMap((run) =>
      [...run.offsets].map((offset, i) => ({
        offset,
        advance: run.advances[i] ?? 0,
        xform: [...run.xforms.subarray(4 * i, 4 * i + 4)],
      })),
    )
    const flat = straight.runs.flatMap((run) =>
      [...run.offsets].map((_, i) => [...run.xforms.subarray(4 * i, 4 * i + 4)]),
    )
    straight.delete()
    straightLaid.delete()
    laid.delete()
    return glyphs.map((g, i) => ({ ...g, straight: flat[i] ?? [] }))
  }

  it('evaluates movesLetters, bounceMove wavy/random formulas, and autoWidth/autoHeight/fixed box growth', () => {
    expect(movesLetters(textOf('Hi'))).toBe(false)
    expect(movesLetters(textOf('Hi', { bounce: { style: 'wavy', amount: 0, seed: 1 } }))).toBe(true)
    expect(movesLetters(textOf('Hi', { runs: [{ start: 1, end: 2, style: { turn: 5 } }] }))).toBe(true)

    const wavy: TextBounce = { style: 'wavy', amount: 50, seed: 1 }
    expect(bounceMove(wavy, 1, 40)).toEqual({ raise: expect.closeTo(Math.sin(Math.PI / 3) * 10, 9), turn: 0 })
    const rnd: TextBounce = { style: 'random', amount: 80, seed: 7 }
    expect(bounceMove(rnd, 2, 30).raise).toBeCloseTo(u((7 * 65537 + 4) % 2 ** 32) * 0.8 * 15, 9)

    const box = (more: Record<string, unknown>) => {
      const laid = layoutText(
        ck,
        textOf('Up and down\nwe go', { width: 1000, height: 200, boxMode: 'fixed', ...more }),
        shipped,
      )
      const placed = laid.placed ?? placeLetters(ck, laid, inPlace)
      const size = { width: laid.width, height: laid.height, bounds: placedBounds(placed.runs) }
      if (placed !== laid.placed) placed.delete()
      laid.delete()
      return size
    }
    const bounce = { style: 'wavy', amount: 100, seed: 1 } as const
    const awPlain = box({ boxMode: 'autoWidth' })
    const awBounced = box({ boxMode: 'autoWidth', bounce })
    expect(awBounced.height).toBeGreaterThan(awPlain.height + 10)
    expect(awBounced.bounds?.y ?? -1).toBeGreaterThanOrEqual(-0.01)

    const ahPlain = box({ boxMode: 'autoHeight', width: 300 })
    const ahBounced = box({ boxMode: 'autoHeight', width: 300, bounce })
    expect(ahBounced.width).toBe(300)
    expect(ahBounced.height).toBeGreaterThan(ahPlain.height + 10)
    expect(box({ boxMode: 'autoHeight', width: 300, bounce: { ...bounce, amount: 0 } }).height).toBe(ahPlain.height)
    expect(box({ bounce }).height).toBe(box({}).height)
  })

  it('moves straight/grapheme/curved letters by bounce and per-run turn deterministically', () => {
    const glyphs = moved(
      textOf('Wow', {
        width: 1000,
        height: 200,
        boxMode: 'fixed',
        bounce: { style: 'wavy', amount: 100, seed: 1 },
        runs: [{ start: 1, end: 2, style: { turn: -30, fontSize: 60 } }],
      }),
    )
    const o = glyphs[1]
    if (!o) throw new Error('missing glyph')
    expected(o.straight, o.advance, Math.sin(Math.PI / 3) * 30, -30).forEach((v, k) =>
      expect(o.xform[k]).toBeCloseTo(v, 3),
    )

    // Devanagari grapheme cluster moves together
    const dev = moved(
      textOf('क्षमा', { width: 1000, height: 200, boxMode: 'fixed', bounce: { style: 'wavy', amount: 100, seed: 1 } }),
    )
    for (const g of dev) {
      const dy = placedPoint(g.xform, 0, 0)[1] - placedPoint(g.straight, 0, 0)[1]
      expect(dy).toBeCloseTo(g.offset < 3 ? 0 : -Math.sin(Math.PI / 3) * 20, 3)
    }

    // Curved text bounces along normal
    const props = textOf('ARCH', {
      width: 1000,
      height: 200,
      curve: { shape: 'arcUp', amount: 60 },
      bounce: { style: 'wavy', amount: 100, seed: 1 },
    })
    const bounced = layoutText(ck, props, shipped)
    const flatProps = { ...props }
    delete flatProps.bounce
    const flatCurved = layoutText(ck, flatProps, shipped)
    const bRun = bounced.placed?.runs[0]
    const fRun = flatCurved.placed?.runs[0]
    if (!bRun || !fRun) throw new Error('missing curved runs')
    const moves = [...bRun.offsets].map((offset, i) => {
      const adv = bRun.advances[i] ?? 0
      const a = bRun.xforms.subarray(4 * i, 4 * i + 4)
      const b = fRun.xforms.subarray(4 * i, 4 * i + 4)
      const [ax, ay] = placedPoint(a, adv / 2, 0)
      const [bx, by] = placedPoint(b, adv / 2, 0)
      return { offset, dx: ax - bx, dy: ay - by, cos: b[0] ?? 1, sin: b[1] ?? 0 }
    })
    bounced.delete()
    flatCurved.delete()
    const corner = moves[0]
    if (!corner) throw new Error('missing corner')
    for (const m of moves) {
      expect((m.dx - corner.dx) * m.sin - (m.dy - corner.dy) * m.cos).toBeCloseTo(
        Math.sin((m.offset * Math.PI) / 3) * 20,
        2,
      )
    }
  })
})
