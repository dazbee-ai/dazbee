// Helper routines for Stage-2A backdrop peeling: soft cast-shadow recovery on promoted
// backdrop primitives and exact sub-pixel rectilinear grid fitting (e.g. checkerboards).

import type { CanvasKit } from '@dazbee/canvaskit'
import type { Paint } from '@dazbee/schema'

import { drawGraphics, type ShapeLayer } from './draw-layers.ts'
import { pathName } from './layer-names.ts'
import { type FloatPicture, shrinkFloats, toFloatPicture } from './parts/float-picture.ts'
import { fitPrimitives, type Primitive } from './primitives.ts'
import { extractBinarySubpixelLoops, isClosePrimitive, orderPrimitives } from './region-helpers.ts'
import { shadowOf } from './shadow.ts'

/**
 * Attempts a 2 px morphological opening on a non-primitive component so a compact geometric body
 * (e.g. a small circle/sphere) touching a 1-2 px thin arc/wire splits cleanly into an editable
 * primitive plus the remaining thin stroke pixels.
 */
export function splitAttachedPrimitiveCore(
  worked: FloatPicture,
  cMask: Uint8Array,
  pixels: readonly number[],
  col: [number, number, number],
  evBg: (x: number, y: number) => [number, number, number],
): { prim: Primitive; coreMask: Uint8Array; stemMask: Uint8Array; stemCount: number } | null {
  if (pixels.length < 150) return null
  const { width, height } = worked
  const n = width * height
  let bx0 = width
  let by0 = height
  let bx1 = 0
  let by1 = 0
  for (const i of pixels) {
    const x = i % width
    const y = (i - x) / width
    if (x < bx0) bx0 = x
    if (x > bx1) bx1 = x
    if (y < by0) by0 = y
    if (y > by1) by1 = y
  }
  const r = 2
  const eroded = new Uint8Array(n)
  let erodedN = 0
  for (let y = Math.max(r, by0); y <= Math.min(height - 1 - r, by1); y++) {
    for (let x = Math.max(r, bx0); x <= Math.min(width - 1 - r, bx1); x++) {
      const i = y * width + x
      if (!cMask[i]) continue
      let ok = true
      for (let dy = -r; dy <= r && ok; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy <= r * r + 1 && !cMask[(y + dy) * width + (x + dx)]) {
            ok = false
            break
          }
        }
      }
      if (ok) {
        eroded[i] = 1
        erodedN++
      }
    }
  }
  if (erodedN < 60) return null

  const coreMask = new Uint8Array(n)
  let coreN = 0
  for (let y = Math.max(0, by0); y <= Math.min(height - 1, by1); y++) {
    for (let x = Math.max(0, bx0); x <= Math.min(width - 1, bx1); x++) {
      const i = y * width + x
      if (!cMask[i]) continue
      let hit = false
      for (let dy = -r; dy <= r && !hit; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= height) continue
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= width) continue
          if (dx * dx + dy * dy <= r * r + 1 && eroded[yy * width + xx]) {
            hit = true
            break
          }
        }
      }
      if (hit) {
        coreMask[i] = 1
        coreN++
      }
    }
  }
  const stemCount = pixels.length - coreN
  if (coreN < pixels.length * 0.45 || stemCount < 15) return null

  const ext = extractBinarySubpixelLoops(worked, coreMask, col, evBg)
  const firstOuter = ext?.outer[0]
  if (!ext || ext.outer.length !== 1 || ext.holes.length !== 0 || !firstOuter) return null
  const prim = fitPrimitives(firstOuter.points)
    .filter((p) => isClosePrimitive(p))
    .sort((a, b) => orderPrimitives(a, b))[0]
  if (!prim) return null

  const stemMask = new Uint8Array(n)
  for (const i of pixels) if (!coreMask[i]) stemMask[i] = 1
  return { prim, coreMask, stemMask, stemCount }
}

/** Recovers a soft cast drop shadow darkening the backdrop around a promoted foreground primitive. */
export function fitCastShadowOnBackdrop(
  ck: CanvasKit,
  worked: FloatPicture,
  evBg: (x: number, y: number) => [number, number, number],
  layer: ShapeLayer,
  pieceW: number,
  pieceH: number,
) {
  const scale = Math.min(1, 160 / Math.max(pieceW, pieceH))
  const made = toFloatPicture(drawGraphics(ck, [layer], pieceW, pieceH, scale))
  const small = shrinkFloats(worked, made.width, made.height)
  const synth = new Float32Array(made.width * made.height * 4)
  const sx = worked.width / made.width
  const sy = worked.height / made.height
  for (let y = 0; y < made.height; y++) {
    for (let x = 0; x < made.width; x++) {
      const i = y * made.width + x
      const ma = made.data[i * 4 + 3] ?? 0
      if (ma >= 0.5) {
        synth[i * 4] = made.data[i * 4] ?? 0
        synth[i * 4 + 1] = made.data[i * 4 + 1] ?? 0
        synth[i * 4 + 2] = made.data[i * 4 + 2] ?? 0
        synth[i * 4 + 3] = ma
      } else {
        const bg = evBg((x + 0.5) * sx, (y + 0.5) * sy)
        const sr = small.data[i * 4] ?? 0
        const sg = small.data[i * 4 + 1] ?? 0
        const sb = small.data[i * 4 + 2] ?? 0
        const bgLuma = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2]
        const sLuma = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb
        if (bgLuma > 8 && sLuma < bgLuma - 2.5) {
          const darkAlpha = Math.max(0, Math.min(0.85, (bgLuma - sLuma) / bgLuma))
          synth[i * 4 + 3] = darkAlpha
        }
      }
    }
  }
  return shadowOf({ width: made.width, height: made.height, data: synth }, made, scale)
}

/** Emits 12+ rectangular peeled components (e.g. checkerboards) as one exact H/V compound path. */
export function tryRectilinearGrid(
  worked: FloatPicture,
  comps: readonly { pixels: number[] }[],
  col: [number, number, number],
  evBg: (x: number, y: number) => [number, number, number],
  grow: number,
  fillPaint: Paint,
): ShapeLayer | null {
  if (comps.length < 12) return null
  const { width, height, data } = worked
  const rectBlocks: { x0: number; y0: number; x1: number; y1: number }[] = []

  // Refine each block's 4 edges using colour-midpoint coverage (t >= 0.5 between bg and fg)
  // so 1 px AA edges around tiny checkerboard squares never bloat the rectangles.
  const coverageAt = (x: number, y: number): number => {
    const i = (y * width + x) * 4
    const bg = evBg(x + 0.5, y + 0.5)
    const dr = col[0] - bg[0]
    const dg = col[1] - bg[1]
    const db = col[2] - bg[2]
    const len2 = dr * dr + dg * dg + db * db
    if (len2 < 16) return 0
    return Math.max(
      0,
      Math.min(
        1,
        (((data[i] ?? 0) - bg[0]) * dr + ((data[i + 1] ?? 0) - bg[1]) * dg + ((data[i + 2] ?? 0) - bg[2]) * db) / len2,
      ),
    )
  }

  for (const c of comps) {
    let bx0 = width
    let by0 = height
    let bx1 = 0
    let by1 = 0
    for (const i of c.pixels) {
      const x = i % width
      const y = (i - x) / width
      if (x < bx0) bx0 = x
      if (x > bx1) bx1 = x
      if (y < by0) by0 = y
      if (y > by1) by1 = y
    }
    const boxArea = (bx1 - bx0 + 1) * (by1 - by0 + 1)
    if (c.pixels.length / Math.max(1, boxArea) < 0.72) return null

    let rx0 = bx1
    let rx1 = bx0
    let ry0 = by1
    let ry1 = by0
    let coreN = 0
    for (let y = by0; y <= by1; y++) {
      for (let x = bx0; x <= bx1; x++) {
        if (coverageAt(x, y) >= 0.5) {
          if (x < rx0) rx0 = x
          if (x > rx1) rx1 = x
          if (y < ry0) ry0 = y
          if (y > ry1) ry1 = y
          coreN++
        }
      }
    }
    if (coreN < 4) continue

    const colMean = (x: number, yA: number, yB: number) => {
      let s = 0
      for (let y = yA; y <= yB; y++) s += coverageAt(x, y)
      return s / (yB - yA + 1)
    }
    const rowMean = (y: number, xA: number, xB: number) => {
      let s = 0
      for (let x = xA; x <= xB; x++) s += coverageAt(x, y)
      return s / (xB - xA + 1)
    }
    const left = rx0 > 0 ? rx0 - Math.max(0, colMean(rx0 - 1, ry0, ry1)) : rx0
    const right = rx1 + 1 < width ? rx1 + 1 + Math.max(0, colMean(rx1 + 1, ry0, ry1)) : rx1 + 1
    const top = ry0 > 0 ? ry0 - Math.max(0, rowMean(ry0 - 1, rx0, rx1)) : ry0
    const bottom = ry1 + 1 < height ? ry1 + 1 + Math.max(0, rowMean(ry1 + 1, rx0, rx1)) : ry1 + 1
    rectBlocks.push({ x0: left * grow, y0: top * grow, x1: right * grow, y1: bottom * grow })
  }
  if (rectBlocks.length < 12) return null

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const r of rectBlocks) {
    if (r.x0 < minX) minX = r.x0
    if (r.y0 < minY) minY = r.y0
    if (r.x1 > maxX) maxX = r.x1
    if (r.y1 > maxY) maxY = r.y1
  }
  const f = (v: number) => Math.round(v * 100) / 100
  const d = rectBlocks
    .map((r) => `M${f(r.x0 - minX)} ${f(r.y0 - minY)}H${f(r.x1 - minX)}V${f(r.y1 - minY)}H${f(r.x0 - minX)}Z`)
    .join('')
  const pw = Math.max(0.1, maxX - minX)
  const ph = Math.max(0.1, maxY - minY)
  return {
    type: 'graphic',
    name: pathName(col),
    props: {
      x: minX,
      y: minY,
      width: pw,
      height: ph,
      rotation: 0,
      shape: { kind: 'path', d, fillRule: 'evenodd', drawnIn: { width: pw, height: ph } },
      fills: [fillPaint],
      strokes: [],
    },
  }
}
