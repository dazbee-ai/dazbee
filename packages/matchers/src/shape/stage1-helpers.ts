// Stage-1 specialised fitters kept separate from `match-shapes.ts`:
//  - `fitHairline`: crisp 1-10 px divider lines
//  - `fitRegularPolygonOrStar`: regular polygons and stars via rotational symmetry + CanvasKit IoU fitting
//  - `extractExactHalfMask`: exact 0.5-alpha loop extraction for small thin-stroke multi-hole icons

import type { CanvasKit } from '@dazbee/canvaskit'
import type { Pixels } from '@dazbee/renderer'
import type { Paint } from '@dazbee/schema'

import type { ShapeLayer } from './draw-layers.ts'
import { fitShape, type ShapeFit } from './fit/fit-shapes.ts'
import { type Point, tracedLoops } from './fit/trace.ts'
import { layerName } from './layer-names.ts'
import { marchingSquares } from './outlines.ts'
import { hexColour } from './parts/colour.ts'
import type { FloatPicture } from './parts/float-picture.ts'
import { distanceTo, fitPrimitives, type Primitive } from './primitives.ts'
import {
  buildPathLayer,
  buildPrimitiveLayer,
  extractBinarySubpixelLoops,
  fastColorDist,
  fitRegionFill,
  isClosePrimitive,
  orderPrimitives,
  primBox,
} from './region-helpers.ts'
import { inpaintHiddenMask } from './rim.ts'

export const REGULAR_FIT = {
  minPixels: 150,
  maxSide: 192,
  draws: 80,
  minIou: 0.95,
} as const

/** Fits a regular polygon or star when a single-loop silhouette repeats symmetrically round its centre. */
export function fitRegularPolygonOrStar(
  ck: CanvasKit,
  mask: Uint8Array,
  box: { x0: number; y0: number; x1: number; y1: number },
  width: number,
): ShapeFit | null {
  const bw = box.x1 - box.x0 + 1
  const bh = box.y1 - box.y0 + 1
  const scale = Math.min(1, REGULAR_FIT.maxSide / Math.max(bw, bh))
  const pad = 3
  const w = Math.ceil(bw * scale) + 2 * pad
  const h = Math.ceil(bh * scale) + 2 * pad
  const fmask = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const xx = Math.floor(box.x0 + (x - pad + 0.5) / scale)
      const yy = Math.floor(box.y0 + (y - pad + 0.5) / scale)
      if (xx < box.x0 || yy < box.y0 || xx > box.x1 || yy > box.y1) continue
      if (mask[yy * width + xx]) fmask[y * w + x] = 1
    }
  }
  const fitted = fitShape(
    ck,
    {
      width: w,
      height: h,
      mask: fmask,
      scale,
      pieceWidth: w / scale,
      pieceHeight: h / scale,
      offsetX: box.x0 - pad / scale,
      offsetY: box.y0 - pad / scale,
    },
    { draws: REGULAR_FIT.draws, kinds: ['polygon', 'star'] },
  )
  return fitted.iou >= REGULAR_FIT.minIou ? fitted.fit : null
}

/**
 * Extracts an unsharpened 0.5-alpha iso-contour directly via marching squares so small multi-hole
 * icons (e.g. spoked wheels, grids) keep 1 px strokes true to width without unsharp-mask bloat.
 */
export function extractExactHalfMask(worked: FloatPicture, hidden?: Uint8Array) {
  const { width, height, data } = worked
  const n = width * height
  const raw = new Uint8Array(n)
  for (let i = 0; i < n; i++) if ((data[i * 4 + 3] ?? 0) >= 0.5) raw[i] = 1
  const mask = inpaintHiddenMask(raw, hidden, width, height)
  const w = width + 2
  const h = height + 2
  const field = new Float32Array(w * h)
  let x0 = width
  let y0 = height
  let x1 = -1
  let y1 = -1
  let area = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      field[(y + 1) * w + (x + 1)] = hidden?.[i] ? (mask[i] ? 1 : 0) : (data[i * 4 + 3] ?? 0)
      if (mask[i]) {
        area++
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (area < 6) return null
  const loops = marchingSquares(field, w, h, -0.5, -0.5)
  const minHole = Math.max(width, height) <= 128 ? 1.5 : 3
  const outer = loops.filter((l) => l.area > 3).sort((a, b) => b.area - a.area)
  const holes = loops.filter((l) => -l.area > minHole)
  return outer.length > 0 ? { outer, holes, area, box: { x0, y0, x1, y1 }, mask } : null
}

/** Fits an editable Dazbee `line` graphic to a thin horizontal or vertical hairline piece. */
export function fitHairline(piece: Pixels, hidden?: Uint8Array): ShapeLayer | null {
  const { width, height, pixels } = piece
  const horizontal = width >= height
  let rSum = 0
  let gSum = 0
  let bSum = 0
  let aSum = 0
  let wSum = 0
  let maxAlpha = 0
  let minAlong = Infinity
  let maxAlong = -1
  let crossSum = 0
  let crossW = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x
      if (hidden?.[idx]) continue
      const i = idx * 4
      const a = (pixels[i + 3] ?? 0) / 255
      if (a < 0.03) continue
      if (a > maxAlpha) maxAlpha = a
      rSum += (pixels[i] ?? 0) * a
      gSum += (pixels[i + 1] ?? 0) * a
      bSum += (pixels[i + 2] ?? 0) * a
      aSum += a
      wSum += a
      const along = horizontal ? x : y
      const cross = horizontal ? y + 0.5 : x + 0.5
      if (along < minAlong) minAlong = along
      if (along > maxAlong) maxAlong = along
      crossSum += cross * a
      crossW += a
    }
  }
  if (wSum < 1 || maxAlong <= minAlong) return null
  const rgb: [number, number, number] = [rSum / wSum, gSum / wSum, bSum / wSum]
  const length = maxAlong - minAlong + 1
  const opacity = Math.min(1, maxAlpha)
  const thickness = Math.max(0.75, Math.min(Math.min(width, height), aSum / (length * Math.max(0.05, opacity))))
  const centerCross = crossSum / crossW
  const centerAlong = (minAlong + maxAlong + 1) / 2
  const paint: Paint =
    opacity < 0.97
      ? { type: 'solid', color: hexColour(...rgb), opacity: Math.round(opacity * 1000) / 1000 }
      : { type: 'solid', color: hexColour(...rgb) }
  const fit: ShapeFit = {
    kind: 'line',
    cx: horizontal ? centerAlong : centerCross,
    cy: horizontal ? centerCross : centerAlong,
    width: length,
    height: thickness,
    rotation: horizontal ? 0 : 90,
    radius: 0,
    count: 0,
    innerRadius: 0.5,
    stroke: thickness,
    strokeOnly: false,
  }
  return {
    type: 'graphic',
    name: layerName(rgb, fit),
    props: {
      x: horizontal ? minAlong : centerCross - length / 2,
      y: horizontal ? centerCross - thickness / 2 : centerAlong - thickness / 2,
      width: length,
      height: thickness,
      rotation: horizontal ? 0 : 90,
      shape: { kind: 'line', start: 'none', end: 'none' },
      fills: [],
      strokes: [{ paint, width: thickness, align: 'center', cap: 'butt' }],
    },
  }
}

/**
 * Fits 2 clean nested primitives (outer rim primitive + inner core primitive) when an outer
 * `rect`/`ellipse` has an asymmetric perimeter lip or bevel (e.g. a black pill with a 1-2 px white
 * bottom rim), avoiding jagged multi-color path slivers around the edges.
 */
export function tryNestedCorePrimitive(
  worked: FloatPicture,
  mask: Uint8Array,
  prim: Primitive,
  grow: number,
  hidden?: Uint8Array,
): ShapeLayer[] | null {
  if (Math.min(prim.width, prim.height) < 16) return null
  const { width, height, data } = worked
  const n = width * height
  let cr = 0
  let cg = 0
  let cb = 0
  let cn = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (hidden?.[i] || !mask[i] || (data[i * 4 + 3] ?? 0) < 0.9) continue
      if (-distanceTo(prim, x + 0.5, y + 0.5) < 4) continue
      cr += data[i * 4] ?? 0
      cg += data[i * 4 + 1] ?? 0
      cb += data[i * 4 + 2] ?? 0
      cn++
    }
  }
  if (cn < 40) return null
  const coreRgb: [number, number, number] = [cr / cn, cg / cn, cb / cn]

  let rr = 0
  let rg = 0
  let rb = 0
  let rn = 0
  let edgeN = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (hidden?.[i] || !mask[i] || (data[i * 4 + 3] ?? 0) < 0.55) continue
      const depth = -distanceTo(prim, x + 0.5, y + 0.5)
      if (depth < 0 || depth > 4) continue
      edgeN++
      const r = data[i * 4] ?? 0
      const g = data[i * 4 + 1] ?? 0
      const b = data[i * 4 + 2] ?? 0
      if (fastColorDist(r, g, b, coreRgb[0], coreRgb[1], coreRgb[2]) >= 14) {
        rr += r
        rg += g
        rb += b
        rn++
      }
    }
  }
  if (edgeN < 16 || rn < Math.max(12, edgeN * 0.14)) return null
  const rimRgb: [number, number, number] = [rr / rn, rg / rn, rb / rn]

  const coreMask = new Uint8Array(n)
  let coreN = 0
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue
    const r = data[i * 4] ?? 0
    const g = data[i * 4 + 1] ?? 0
    const b = data[i * 4 + 2] ?? 0
    if (
      fastColorDist(r, g, b, coreRgb[0], coreRgb[1], coreRgb[2]) <=
      fastColorDist(r, g, b, rimRgb[0], rimRgb[1], rimRgb[2])
    ) {
      coreMask[i] = 1
      coreN++
    }
  }
  if (coreN < cn * 0.5) return null

  const ext = extractBinarySubpixelLoops(worked, coreMask, coreRgb, () => rimRgb)
  const firstOuter = ext?.outer[0]
  if (!ext || ext.outer.length !== 1 || ext.holes.length !== 0 || !firstOuter) return null
  const corePrim = fitPrimitives(firstOuter.points)
    .filter((p) => p.kind === prim.kind && isClosePrimitive(p))
    .sort((a, b) => orderPrimitives(a, b))[0]
  if (!corePrim) return null

  // Clamp outer edges that do not extend beyond corePrim by >= 0.45 px so the rim never peeks out on clean sides.
  let outerPrim = prim
  if (prim.kind === 'rect' && Math.abs(prim.rotation) < 0.5 && Math.abs(corePrim.rotation) < 0.5) {
    const oL = prim.cx - prim.width / 2
    const oR = prim.cx + prim.width / 2
    const oT = prim.cy - prim.height / 2
    const oB = prim.cy + prim.height / 2
    const cL = corePrim.cx - corePrim.width / 2
    const cR = corePrim.cx + corePrim.width / 2
    const cT = corePrim.cy - corePrim.height / 2
    const cB = corePrim.cy + corePrim.height / 2
    const nL = cL - oL < 0.45 ? cL : oL
    const nR = oR - cR < 0.45 ? cR : oR
    const nT = cT - oT < 0.45 ? cT : oT
    const nB = oB - cB < 0.45 ? cB : oB
    if (nR > nL + 4 && nB > nT + 4) {
      outerPrim = { ...prim, cx: (nL + nR) / 2, cy: (nT + nB) / 2, width: nR - nL, height: nB - nT }
    }
  }

  const coreFill =
    fitRegionFill(worked, (x, y) => coreMask[y * width + x] === 1, primBox(corePrim, grow), grow, 1.5, hidden) ??
    ({ type: 'solid', color: hexColour(...coreRgb) } as const)
  const rimPaint: Paint = { type: 'solid', color: hexColour(...rimRgb) }
  return [buildPrimitiveLayer(outerPrim, grow, [rimPaint], []), buildPrimitiveLayer(corePrim, grow, [coreFill], [])]
}

/**
 * Extracts a clean single-colour foreground silhouette from a bright icon surrounded by a tight
 * opaque/semi-opaque dark shadow (e.g. a white outlined icon with a drop shadow), letting `shadowOf`
 * represent the dark halo as an editable native `dropShadow` instead of ragged black path slivers.
 */
export function extractShadowPeeledPath(worked: FloatPicture, grow: number, hidden?: Uint8Array): ShapeLayer | null {
  const { width, height, data } = worked
  if (Math.max(width, height) > 220) return null
  let brightN = 0
  let pureN = 0
  let darkN = 0
  let fgR = 0
  let fgG = 0
  let fgB = 0
  let pureR = 0
  let pureG = 0
  let pureB = 0
  let darkL = 0
  for (let i = 0; i < width * height; i++) {
    if (hidden?.[i]) continue
    const a = data[i * 4 + 3] ?? 0
    if (a < 0.2) continue
    const r = data[i * 4] ?? 0
    const g = data[i * 4 + 1] ?? 0
    const b = data[i * 4 + 2] ?? 0
    const l = 0.299 * r + 0.587 * g + 0.114 * b
    if (l >= 185 && a >= 0.75) {
      brightN++
      fgR += r
      fgG += g
      fgB += b
      if (l >= 225 && a >= 0.92) {
        pureN++
        pureR += r
        pureG += g
        pureB += b
      }
    } else if (l <= 95) {
      darkN++
      darkL += l
    }
  }
  if (brightN < 40 || darkN < Math.max(20, brightN * 0.12)) return null
  const fgRgb: [number, number, number] =
    pureN >= 20 ? [pureR / pureN, pureG / pureN, pureB / pureN] : [fgR / brightN, fgG / brightN, fgB / brightN]
  const fgL = 0.299 * fgRgb[0] + 0.587 * fgRgb[1] + 0.114 * fgRgb[2]
  const shL = darkL / darkN
  if (fgL - shL < 110) return null

  const w = width + 2
  const h = height + 2
  const field = new Float32Array(w * h)
  const lo = Math.min(shL + 40, fgL - 80)
  const hi = Math.max(lo + 40, fgL - 15)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (hidden?.[i]) continue
      const a = data[i * 4 + 3] ?? 0
      const l = 0.299 * (data[i * 4] ?? 0) + 0.587 * (data[i * 4 + 1] ?? 0) + 0.114 * (data[i * 4 + 2] ?? 0)
      field[(y + 1) * w + (x + 1)] = a * Math.max(0, Math.min(1, (l - lo) / (hi - lo)))
    }
  }
  const rawLoops = marchingSquares(field, w, h, -0.5, -0.5)
  const outer = rawLoops.filter((lp) => lp.area > 3).sort((a, b) => b.area - a.area)
  const holes = rawLoops.filter((lp) => -lp.area > 3)
  if (outer.length === 0 || outer.length > 12) return null
  const loops: Point[][] = [...outer, ...holes].map((lp) => {
    const pts: Point[] = []
    for (let k = 0; k < lp.points.length; k += 2) {
      pts.push([(lp.points[k] ?? 0) * grow, (lp.points[k + 1] ?? 0) * grow])
    }
    return pts
  })
  const traced = tracedLoops(loops, 0.35)
  if (!traced) return null
  return buildPathLayer(traced, { type: 'solid', color: hexColour(...fgRgb) }, fgRgb)
}
