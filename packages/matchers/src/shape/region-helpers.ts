// Shared low-level region helpers for the Editor-First shape matcher:
//  - `fastColorDist`, `fitRegionFill`, `paintEvaluator`, `paintRepresentativeRgb`
//  - `extractSilhouetteLoops`, `extractBinarySubpixelLoops`
//  - `buildPrimitiveLayer`, `isClosePrimitive`, `orderPrimitives`, `primBox`

import type { Paint } from '@dazbee/schema'

import { ciede2000, srgbToLab } from '../looks-same/colour.ts'
import type { ShapeLayer } from './draw-layers.ts'
import type { ShapeFit } from './fit/fit-shapes.ts'
import { fitGradient, gradientPaint, type InnerPixel } from './fit/gradient.ts'
import { FRINGE } from './fringe.ts'
import { layerName, pathName } from './layer-names.ts'
import { type Loop, outlines } from './outlines.ts'
import { hexColour, hexRgb } from './parts/colour.ts'
import type { FloatPicture } from './parts/float-picture.ts'
import type { Primitive } from './primitives.ts'

/** A rectangle thin enough and long enough to be emitted as an editable Dazbee `line`. */
export const LINE_SHAPE = {
  maxThin: 10,
  minAspect: 6,
} as const

/** Fast perceptual Redmean colour distance (~1.0 ≈ 1.0 ΔE00) for tight inner pixel loops. */
export function fastColorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2
  const dg = g1 - g2
  const db = b1 - b2
  const rm = 0.5 * (r1 + r2)
  const d2 = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db
  return Math.sqrt(d2) * 0.145
}

/** Extracts outer and hole sub-pixel loops from a binary silhouette mask using alpha mixing. */
export function extractSilhouetteLoops(
  worked: FloatPicture,
  mask: Uint8Array,
  fringe: Uint8Array | null,
  norm: number,
  hidden?: Uint8Array,
): { outer: Loop[]; holes: Loop[]; area: number; box: { x0: number; y0: number; x1: number; y1: number } } | null {
  const { width, height, data } = worked
  const n = width * height
  const patchOf = new Int32Array(n).fill(-1)
  const near = new Int32Array(n).fill(-1)
  const mix = new Float32Array(n).fill(1)
  let x0 = width
  let y0 = height
  let x1 = -1
  let y1 = -1
  let area = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (mask[i]) {
        patchOf[i] = 0
        area++
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (area < 6) return null
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const own = patchOf[i] ?? -1
      const alpha = hidden?.[i] ? (own === 0 ? 1 : 0) : Math.min(1, (data[i * 4 + 3] ?? 0) * norm)
      let adj = -1
      for (const [dx, dy] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ] as const) {
        const xx = x + dx
        const yy = y + dy
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue
        const j = yy * width + xx
        if (patchOf[j] !== own) {
          adj = j
          break
        }
      }
      if (adj < 0) continue
      near[i] = adj
      if (own < 0) mix[i] = fringe?.[i] ? 1 : 1 - alpha
      else if (fringe?.[adj]) {
        const under = Math.min(1, (data[adj * 4 + 3] ?? 0) * norm)
        mix[i] = alpha >= FRINGE.solid ? 1 : Math.max(0, Math.min(1, (alpha - under) / Math.max(1e-3, 1 - under)))
      } else {
        mix[i] = alpha
      }
    }
  }
  const target = { id: 0, box: { x0, y0, x1, y1 }, loops: [] as Loop[], outline: 0 }
  outlines(target, patchOf, near, mix, width, height)
  const outer = target.loops.filter((l) => l.area > 3).sort((a, b) => b.area - a.area)
  const holes = target.loops.filter((l) => -l.area > 3)
  return outer.length > 0 ? { outer, holes, area, box: { x0, y0, x1, y1 } } : null
}

/** Extracts sub-pixel loops for an opaque foreground region over a known background colour evaluator. */
export function extractBinarySubpixelLoops(
  worked: FloatPicture,
  mask: Uint8Array,
  fgRgb: [number, number, number],
  evBg: (x: number, y: number) => [number, number, number],
): { outer: Loop[]; holes: Loop[] } | null {
  const { width, height, data } = worked
  const n = width * height
  const patchOf = new Int32Array(n).fill(-1)
  const near = new Int32Array(n).fill(-1)
  const mix = new Float32Array(n).fill(1)
  let x0 = width
  let y0 = height
  let x1 = -1
  let y1 = -1
  let area = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (mask[i]) {
        patchOf[i] = 0
        area++
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (area < 6) return null
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const own = patchOf[i] ?? -1
      let adj = -1
      for (const [dx, dy] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ] as const) {
        const xx = x + dx
        const yy = y + dy
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue
        const j = yy * width + xx
        if (patchOf[j] !== own) {
          adj = j
          break
        }
      }
      if (adj < 0) continue
      near[i] = adj
      const alpha = data[i * 4 + 3] ?? 1
      const adjAlpha = data[adj * 4 + 3] ?? 1
      if (alpha < 0.5 || adjAlpha < 0.5) {
        mix[i] = own === 0 ? alpha : 1 - alpha
        continue
      }
      const bg = evBg((own === 0 ? adj % width : x) + 0.5, (own === 0 ? Math.floor(adj / width) : y) + 0.5)
      const dr = fgRgb[0] - bg[0]
      const dg = fgRgb[1] - bg[1]
      const db = fgRgb[2] - bg[2]
      const len2 = dr * dr + dg * dg + db * db
      if (len2 > 16) {
        const t = Math.max(
          0,
          Math.min(
            1,
            (((data[i * 4] ?? 0) - bg[0]) * dr +
              ((data[i * 4 + 1] ?? 0) - bg[1]) * dg +
              ((data[i * 4 + 2] ?? 0) - bg[2]) * db) /
              len2,
          ),
        )
        mix[i] = own === 0 ? t : 1 - t
      }
    }
  }
  const target = { id: 0, box: { x0, y0, x1, y1 }, loops: [] as Loop[], outline: 0 }
  outlines(target, patchOf, near, mix, width, height)
  const outer = target.loops.filter((l) => l.area > 3).sort((a, b) => b.area - a.area)
  const holes = target.loops.filter((l) => -l.area > 3)
  return outer.length > 0 ? { outer, holes } : null
}

/** Evaluates a solid, linear, or radial Paint at worked-image pixel coordinates `(wx, wy)`. */
export function paintEvaluator(
  paint: Paint,
  box: { x: number; y: number; width: number; height: number },
  grow: number,
): (wx: number, wy: number) => [number, number, number] {
  if (paint.type === 'solid') {
    const rgb = hexRgb(paint.color)
    return () => rgb
  }
  if (paint.type === 'linear') {
    const stops = paint.stops.map((s) => ({ at: s.offset, rgb: hexRgb(s.color) }))
    const x0 = box.x + paint.from.x * box.width
    const y0 = box.y + paint.from.y * box.height
    const x1 = box.x + paint.to.x * box.width
    const y1 = box.y + paint.to.y * box.height
    const dx = x1 - x0
    const dy = y1 - y0
    const len2 = Math.max(1e-6, dx * dx + dy * dy)
    return (wx, wy) => sampleStops(stops, ((wx * grow - x0) * dx + (wy * grow - y0) * dy) / len2)
  }
  if (paint.type === 'radial') {
    const stops = paint.stops.map((s) => ({ at: s.offset, rgb: hexRgb(s.color) }))
    const cx = box.x + paint.center.x * box.width
    const cy = box.y + paint.center.y * box.height
    const rad = Math.max(1e-3, paint.radius * Math.min(box.width, box.height))
    return (wx, wy) => sampleStops(stops, Math.hypot(wx * grow - cx, wy * grow - cy) / rad)
  }
  return () => [128, 128, 128]
}

function sampleStops(stops: { at: number; rgb: [number, number, number] }[], tRaw: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, tRaw))
  const first = stops[0]
  if (!first) return [128, 128, 128]
  if (t <= first.at) return first.rgb
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i] ?? first
    const b = stops[i + 1] ?? first
    if (t <= b.at) {
      const f = (t - a.at) / Math.max(1e-6, b.at - a.at)
      return [
        a.rgb[0] + (b.rgb[0] - a.rgb[0]) * f,
        a.rgb[1] + (b.rgb[1] - a.rgb[1]) * f,
        a.rgb[2] + (b.rgb[2] - a.rgb[2]) * f,
      ]
    }
  }
  return (stops[stops.length - 1] ?? first).rgb
}

/** Representative RGB of a solid or gradient Paint for designer-friendly layer naming. */
export function paintRepresentativeRgb(paint: Paint | undefined): [number, number, number] {
  if (!paint) return [128, 128, 128]
  if (paint.type === 'solid') return hexRgb(paint.color)
  if (paint.type === 'linear' || paint.type === 'radial' || paint.type === 'angular') {
    const mid = paint.stops[Math.floor(paint.stops.length / 2)] ?? paint.stops[0]
    return mid ? hexRgb(mid.color) : [128, 128, 128]
  }
  return [128, 128, 128]
}

/** Fits either a flat solid fill or a native linear/radial gradient across sampled unhidden pixels. */
export function fitRegionFill(
  worked: FloatPicture,
  inside: (x: number, y: number) => boolean,
  box: { x: number; y: number; width: number; height: number },
  grow: number,
  minSpread = 2.0,
  hidden?: Uint8Array,
  alphaMode: 'mean' | 'p90' = 'mean',
): Paint | null {
  const { width, height, data } = worked
  const bx0 = Math.max(0, Math.floor(box.x / grow) - 1)
  const by0 = Math.max(0, Math.floor(box.y / grow) - 1)
  const bx1 = Math.min(width - 1, Math.ceil((box.x + box.width) / grow) + 1)
  const by1 = Math.min(height - 1, Math.ceil((box.y + box.height) / grow) + 1)
  const bw = Math.max(1, bx1 - bx0 + 1)
  const bh = Math.max(1, by1 - by0 + 1)
  const step = Math.max(1, Math.floor(Math.sqrt((bw * bh) / 4500)))
  const samples: InnerPixel[] = []
  const alphas: number[] = []
  let rSum = 0
  let gSum = 0
  let bSum = 0
  let aSum = 0
  let rSq = 0
  let gSq = 0
  let bSq = 0
  for (let y = by0; y <= by1; y += step) {
    for (let x = bx0; x <= bx1; x += step) {
      const i = y * width + x
      if (hidden?.[i] || !inside(x, y)) continue
      const a = data[i * 4 + 3] ?? 0
      if (a < 0.1) continue
      const r = data[i * 4] ?? 0
      const g = data[i * 4 + 1] ?? 0
      const b = data[i * 4 + 2] ?? 0
      rSum += r
      gSum += g
      bSum += b
      aSum += a
      if (alphaMode === 'p90') alphas.push(a)
      rSq += r * r
      gSq += g * g
      bSq += b * b
      samples.push({ x: x + 0.5, y: y + 0.5, rgb: [r, g, b] })
    }
  }
  if (samples.length < 4) return null
  const n = samples.length
  const mean: [number, number, number] = [rSum / n, gSum / n, bSum / n]
  let alpha = Math.min(1, aSum / n)
  if (alphaMode === 'p90' && alphas.length > 0) {
    alphas.sort((a, b) => a - b)
    alpha = Math.min(1, alphas[Math.min(alphas.length - 1, Math.floor(alphas.length * 0.9))] ?? alpha)
  }
  const spread = Math.sqrt(Math.max(0, (rSq / n - mean[0] ** 2 + gSq / n - mean[1] ** 2 + bSq / n - mean[2] ** 2) / 3))
  const flatPaint: Paint =
    alpha < 0.97
      ? { type: 'solid', color: hexColour(...mean), opacity: Math.round(alpha * 1000) / 1000 }
      : { type: 'solid', color: hexColour(...mean) }

  if (spread >= minSpread && samples.length >= 30) {
    const flatLab = srgbToLab(...mean)
    let flatErr = 0
    for (const s of samples) flatErr += ciede2000(flatLab, srgbToLab(...s.rgb))
    flatErr /= n
    const grad = fitGradient(samples, 1)
    if (grad && grad.error <= flatErr - 0.35) {
      const scaled = {
        ...grad,
        from: [grad.from[0] * grow, grad.from[1] * grow] as [number, number],
        to: [grad.to[0] * grow, grad.to[1] * grow] as [number, number],
      }
      const gp = gradientPaint(scaled, box)
      return alpha < 0.97 ? { ...gp, opacity: Math.round(alpha * 1000) / 1000 } : gp
    }
  }
  return flatPaint
}

export function isClosePrimitive(p: Primitive): boolean {
  const least = Math.min(p.width, p.height)
  const most = Math.max(p.width, p.height)
  // Reject localized geometric bumps/tabs/tails sticking out of an otherwise tight edge (high max/p95 spike)
  if (p.max > 2.5 && p.max > 3.5 * Math.max(0.5, p.p95)) return false
  return (
    p.mean <= Math.max(0.65, 0.008 * least) &&
    p.p95 <= Math.max(1.6, 0.025 * least) &&
    p.max <= Math.max(2.6, 0.04 * least, 0.015 * most)
  )
}

export function orderPrimitives(a: Primitive, b: Primitive): number {
  const isRoundRect = (p: Primitive) =>
    p.kind === 'rect' &&
    Math.abs(p.width - p.height) <= 0.03 * Math.max(p.width, p.height) &&
    Math.min(...p.corners) >= 0.9 * (Math.min(p.width, p.height) / 2)
  const tie = (p: Primitive, other: Primitive) => (p.kind === 'ellipse' ? (isRoundRect(other) ? 0.3 : 0.05) : 0)
  return a.mean - tie(a, b) - (b.mean - tie(b, a))
}

export function primBox(p: Primitive, grow: number) {
  const w = p.width * grow
  const h = p.height * grow
  return { x: p.cx * grow - w / 2, y: p.cy * grow - h / 2, width: w, height: h }
}

/**
 * Builds a Dazbee graphic layer from a fitted `rect` or `ellipse` primitive (promoting thin bars to `line`)
 * with designer-friendly naming from `layer-names.ts`.
 */
export function buildPrimitiveLayer(
  p: Primitive,
  grow: number,
  fills: Paint[],
  strokes: ShapeLayer['props']['strokes'],
  name?: string,
): ShapeLayer {
  const box = primBox(p, grow)
  const firstFill = fills[0]
  const primaryRgb = paintRepresentativeRgb(firstFill ?? strokes[0]?.paint)

  if (p.kind === 'rect' && strokes.length === 0 && fills.length === 1 && firstFill) {
    const thin = Math.min(box.width, box.height)
    const long = Math.max(box.width, box.height)
    const roundEnds = Math.min(...p.corners) * grow >= thin * 0.4
    // Keep round-capped pills as rounded rects (a Dazbee `line` with `cap: 'round'` adds stroke/2 past each end).
    if (!roundEnds && thin <= LINE_SHAPE.maxThin && long >= LINE_SHAPE.minAspect * thin) {
      const turned = box.height > box.width
      const rotation = p.rotation + (turned ? 90 : 0)
      const cx = p.cx * grow
      const cy = p.cy * grow
      const fit: ShapeFit = {
        kind: 'line',
        cx,
        cy,
        width: long,
        height: thin,
        rotation,
        radius: 0,
        count: 0,
        innerRadius: 0.5,
        stroke: thin,
        strokeOnly: false,
      }
      return {
        type: 'graphic',
        name: name ?? layerName(primaryRgb, fit),
        props: {
          x: cx - long / 2,
          y: cy - thin / 2,
          width: long,
          height: thin,
          rotation,
          shape: { kind: 'line', start: 'none', end: 'none' },
          fills: [],
          strokes: [{ paint: firstFill, width: thin, align: 'center', cap: 'butt' }],
        },
      }
    }
  }

  const corners = p.corners.map((r) => Math.round(r * grow * 100) / 100) as [number, number, number, number]
  const oneRadius = corners.every((r) => r === corners[0])
  const strokeOnly = fills.length === 0 && strokes.length > 0
  const fit: ShapeFit = {
    kind: p.kind,
    cx: p.cx * grow,
    cy: p.cy * grow,
    width: box.width,
    height: box.height,
    rotation: p.rotation,
    radius: Math.max(...corners),
    count: 0,
    innerRadius: 0.5,
    stroke: strokes[0]?.width ?? 0,
    strokeOnly,
  }

  return {
    type: 'graphic',
    name: name ?? layerName(primaryRgb, fit),
    props: {
      ...box,
      rotation: p.rotation,
      shape:
        p.kind === 'ellipse'
          ? { kind: 'ellipse' }
          : oneRadius
            ? { kind: 'rect', cornerRadius: corners[0] }
            : { kind: 'rect', cornerRadius: 0, corners },
      fills,
      strokes,
    },
  }
}

/** Wraps a traced SVG path (`d`, `box`) and fill `Paint` into a standard Dazbee graphic layer. */
export function buildPathLayer(
  traced: { d: string; box: { x: number; y: number; width: number; height: number } },
  fill: Paint,
  rgb: [number, number, number] = paintRepresentativeRgb(fill),
): ShapeLayer {
  return {
    type: 'graphic',
    name: pathName(rgb),
    props: {
      x: traced.box.x,
      y: traced.box.y,
      width: traced.box.width,
      height: traced.box.height,
      rotation: 0,
      shape: {
        kind: 'path',
        d: traced.d,
        fillRule: 'evenodd',
        drawnIn: { width: traced.box.width, height: traced.box.height },
      },
      fills: [fill],
      strokes: [],
    },
  }
}
