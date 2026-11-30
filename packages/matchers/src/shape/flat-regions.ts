// Stage-2B crisp multi-color flat vectorizer (2-6 flat colours, zero AA rim confetti,
// zero hairline seam cracks via back-to-front closed stacking, full `hidden` occlusion handling).

import type { Paint } from '@dazbee/schema'

import type { ShapeLayer } from './draw-layers.ts'
import { type Point, tracedLoops } from './fit/trace.ts'
import { extractFlatPalette, type PaletteEntry } from './flat-palette.ts'
import { layerName } from './layer-names.ts'
import { hexColour } from './parts/colour.ts'
import type { FloatPicture } from './parts/float-picture.ts'
import { distanceTo, fitPrimitives, type Primitive } from './primitives.ts'
import {
  buildPathLayer,
  buildPrimitiveLayer,
  extractBinarySubpixelLoops,
  extractSilhouetteLoops,
  fastColorDist,
  isClosePrimitive,
  orderPrimitives,
} from './region-helpers.ts'

export interface FlatMultiCandidate {
  tag: string
  layers: ShapeLayer[]
}

/**
 * Segments a piecewise-flat multi-colour shape or graphic into 2-6 crisp, editable layers.
 * Rejects smooth continuous gradients/rainbows whose pixels are poorly explained by discrete flat seeds.
 */
export function tryFlatMultiRegion(
  worked: FloatPicture,
  mask: Uint8Array,
  fullOpaque: boolean,
  grow: number,
  hidden?: Uint8Array,
  options: { promotePrimitives?: boolean } = {},
): FlatMultiCandidate | null {
  const { promotePrimitives = true } = options
  const { width, height, data } = worked
  const n = width * height
  const rgbBuf = new Float32Array(n * 3)
  let visibleMaskN = 0
  for (let i = 0; i < n; i++) {
    rgbBuf[i * 3] = data[i * 4] ?? 0
    rgbBuf[i * 3 + 1] = data[i * 4 + 1] ?? 0
    rgbBuf[i * 3 + 2] = data[i * 4 + 2] ?? 0
    if (mask[i] && !hidden?.[i]) visibleMaskN++
  }
  if (visibleMaskN < 32) return null

  const palette = extractFlatPalette(rgbBuf, data, mask, width, height, visibleMaskN, hidden)
  if (!palette) return null

  const labeled = assignAndCleanLabels(rgbBuf, mask, palette, width, height, visibleMaskN, hidden)
  if (!labeled) return null
  const { label, order } = labeled

  const baseIdx = order[0]
  const baseEntry = baseIdx !== undefined ? palette[baseIdx] : undefined
  if (baseIdx === undefined || !baseEntry) return null
  const baseCol = baseEntry.rgb

  // Close the base layer underneath touching upper layers so adjacent regions never leave hairline
  // cracks, while skipping disjoint components (e.g. floating rays) so base colour never peeks out.
  let touchesBase = false
  for (let y = 1; y < height - 1 && !touchesBase; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      const k = label[i] ?? -1
      if (k < 0 || k === baseIdx) continue
      if (
        label[i - 1] === baseIdx ||
        label[i + 1] === baseIdx ||
        label[i - width] === baseIdx ||
        label[i + width] === baseIdx
      ) {
        touchesBase = true
        break
      }
    }
  }
  const closeUnderBase = touchesBase

  const layers: ShapeLayer[] = []
  for (let idx = 0; idx < order.length; idx++) {
    const k = order[idx]
    const entry = k !== undefined ? palette[k] : undefined
    if (k === undefined || !entry) continue
    const col = entry.rgb
    const fillPaint: Paint = { type: 'solid', color: hexColour(...col) }

    const layerMask = new Uint8Array(n)
    if (idx === 0 && closeUnderBase) {
      floodCloseBaseMask(layerMask, label, baseIdx, width, height)
    } else {
      for (let i = 0; i < n; i++) if (label[i] === k) layerMask[i] = 1
    }

    if (idx === 0 && fullOpaque && closeUnderBase) {
      const bgW = width * grow
      const bgH = height * grow
      layers.push({
        type: 'graphic',
        name: layerName(col, {
          kind: 'rect',
          cx: bgW / 2,
          cy: bgH / 2,
          width: bgW,
          height: bgH,
          rotation: 0,
          radius: 0,
          count: 0,
          innerRadius: 0.5,
          stroke: 0,
          strokeOnly: false,
        }),
        props: {
          x: 0,
          y: 0,
          width: bgW,
          height: bgH,
          rotation: 0,
          shape: { kind: 'rect', cornerRadius: 0 },
          fills: [fillPaint],
          strokes: [],
        },
      })
      continue
    }

    const ext =
      idx === 0 || !closeUnderBase
        ? extractSilhouetteLoops(worked, layerMask, null, 1)
        : extractBinarySubpixelLoops(worked, layerMask, col, (wx, wy) => {
            const xi = Math.max(0, Math.min(width - 1, Math.floor(wx)))
            const yi = Math.max(0, Math.min(height - 1, Math.floor(wy)))
            const i = yi * width + xi
            if ((data[i * 4 + 3] ?? 0) < 0.5) return [0, 0, 0]
            const lbl = label[i] ?? -1
            if (lbl >= 0 && lbl !== k) {
              const other = palette[lbl]
              if (other) return other.rgb
            }
            return baseCol
          })
    if (!ext || ext.outer.length === 0) continue

    const firstOuter = ext.outer[0]
    if (promotePrimitives && ext.outer.length === 1 && ext.holes.length === 0 && firstOuter) {
      const prim = fitPrimitives(firstOuter.points)
        .filter((p) => isClosePrimitive(p))
        .sort((a, b) => orderPrimitives(a, b))[0]
      if (prim) {
        layers.push(buildPrimitiveLayer(prim, grow, [fillPaint], []))
        continue
      }
    }
    if (promotePrimitives && idx === 0 && closeUnderBase) {
      const occluded = fitOccludedBaseRect(worked, label, k, width, height)
      if (occluded) {
        layers.push(buildPrimitiveLayer(occluded, grow, [fillPaint], []))
        continue
      }
    }

    const loops: Point[][] = [...ext.outer, ...ext.holes].map((lp) => {
      const pts: Point[] = []
      for (let m = 0; m < lp.points.length; m += 2) {
        pts.push([(lp.points[m] ?? 0) * grow, (lp.points[m + 1] ?? 0) * grow])
      }
      return pts
    })
    const traced = tracedLoops(loops, 0.4)
    if (!traced) return null
    layers.push(buildPathLayer(traced, fillPaint, col))
  }

  return layers.length >= 2 ? { tag: `multi(${order.length}c)`, layers } : null
}

/**
 * When an upper layer protrudes past the edge/corner of a sharp base rectangle (e.g. a circle overlapping a card),
 * fits a crisp axis-aligned rect to the base layer's unoccluded boundary points.
 */
function fitOccludedBaseRect(
  worked: FloatPicture,
  label: Int16Array,
  baseIdx: number,
  width: number,
  height: number,
): Primitive | null {
  const n = width * height
  const ownMask = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (label[i] === baseIdx) ownMask[i] = 1
  const ownExt = extractSilhouetteLoops(worked, ownMask, null, 1)
  if (!ownExt || ownExt.outer.length !== 1 || ownExt.holes.length > 0) return null
  const pts = ownExt.outer[0]?.points
  if (!pts || pts.length < 16) return null

  const visiblePts: number[] = []
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let m = 0; m < pts.length; m += 2) {
    const px = pts[m] ?? 0
    const py = pts[m + 1] ?? 0
    const xi = Math.max(0, Math.min(width - 1, Math.floor(px)))
    const yi = Math.max(0, Math.min(height - 1, Math.floor(py)))
    let touchesUpper = false
    for (let dy = -2; dy <= 2 && !touchesUpper; dy++) {
      const yy = yi + dy
      if (yy < 0 || yy >= height) continue
      for (let dx = -2; dx <= 2; dx++) {
        const xx = xi + dx
        if (xx < 0 || xx >= width) continue
        const l = label[yy * width + xx] ?? -1
        if (l >= 0 && l !== baseIdx) {
          touchesUpper = true
          break
        }
      }
    }
    if (!touchesUpper) {
      visiblePts.push(px, py)
      if (px < x0) x0 = px
      if (px > x1) x1 = px
      if (py < y0) y0 = py
      if (py > y1) y1 = py
    }
  }
  const visibleCount = visiblePts.length / 2
  const totalCount = pts.length / 2
  if (visibleCount < totalCount * 0.45 || visibleCount > totalCount * 0.98) return null
  const bw = x1 - x0
  const bh = y1 - y0
  if (bw < 8 || bh < 8) return null
  const cand: Primitive = {
    kind: 'rect',
    cx: (x0 + x1) / 2,
    cy: (y0 + y1) / 2,
    width: bw,
    height: bh,
    rotation: 0,
    corners: [0, 0, 0, 0],
    mean: 0,
    p95: 0,
    max: 0,
  }
  const errs: number[] = []
  let sum = 0
  let maxE = 0
  for (let m = 0; m < visiblePts.length; m += 2) {
    const e = Math.abs(distanceTo(cand, visiblePts[m] ?? 0, visiblePts[m + 1] ?? 0))
    errs.push(e)
    sum += e
    if (e > maxE) maxE = e
  }
  errs.sort((a, b) => a - b)
  cand.mean = sum / errs.length
  cand.p95 = errs[Math.min(errs.length - 1, Math.floor(errs.length * 0.95))] ?? maxE
  cand.max = maxE
  return isClosePrimitive(cand) ? cand : null
}

/** Closes the base layer underneath only those foreground components that connect to `baseIdx`. */
function floodCloseBaseMask(
  layerMask: Uint8Array,
  label: Int16Array,
  baseIdx: number,
  width: number,
  height: number,
): void {
  const n = width * height
  const queue = new Int32Array(n)
  let head = 0
  let tail = 0
  for (let i = 0; i < n; i++) {
    if (label[i] === baseIdx) {
      layerMask[i] = 1
      queue[tail++] = i
    }
  }
  while (head < tail) {
    const i = queue[head++] ?? 0
    const x = i % width
    const y = (i - x) / width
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
      if (!layerMask[j] && (label[j] ?? -1) >= 0) {
        layerMask[j] = 1
        queue[tail++] = j
      }
    }
  }
}

function assignAndCleanLabels(
  rgbBuf: Float32Array,
  mask: Uint8Array,
  palette: PaletteEntry[],
  width: number,
  height: number,
  visibleMaskN: number,
  hidden?: Uint8Array,
): { label: Int16Array; order: number[] } | null {
  const n = width * height
  const label = new Int16Array(n).fill(-1)
  const needsFill = new Uint8Array(n)
  const counts = new Int32Array(palette.length)
  let fitDistSum = 0
  let fitNearCount = 0
  let fitFlatCount = 0

  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue
    const r = rgbBuf[i * 3] ?? 0
    const g = rgbBuf[i * 3 + 1] ?? 0
    const b = rgbBuf[i * 3 + 2] ?? 0
    let best = 0
    let bestD = Infinity
    for (let k = 0; k < palette.length; k++) {
      const pr = palette[k]?.rgb
      if (!pr) continue
      const d = fastColorDist(r, g, b, pr[0], pr[1], pr[2])
      if (d < bestD) {
        bestD = d
        best = k
      }
    }
    if (hidden?.[i] && bestD > 10) {
      needsFill[i] = 1
      continue
    }
    // Check continuous-gradient rejection ONLY on 2D low-gradient interior pixels (not 1 px AA transitions on tiny icons)
    const x = i % width
    const y = (i - x) / width
    if (
      !hidden?.[i] &&
      x > 0 &&
      y > 0 &&
      x < width - 1 &&
      y < height - 1 &&
      mask[i - 1] &&
      mask[i + 1] &&
      mask[i - width] &&
      mask[i + width]
    ) {
      const gx =
        Math.abs((rgbBuf[(i + 1) * 3] ?? 0) - (rgbBuf[(i - 1) * 3] ?? 0)) +
        Math.abs((rgbBuf[(i + 1) * 3 + 1] ?? 0) - (rgbBuf[(i - 1) * 3 + 1] ?? 0)) +
        Math.abs((rgbBuf[(i + 1) * 3 + 2] ?? 0) - (rgbBuf[(i - 1) * 3 + 2] ?? 0))
      const gy =
        Math.abs((rgbBuf[(i + width) * 3] ?? 0) - (rgbBuf[(i - width) * 3] ?? 0)) +
        Math.abs((rgbBuf[(i + width) * 3 + 1] ?? 0) - (rgbBuf[(i - width) * 3 + 1] ?? 0)) +
        Math.abs((rgbBuf[(i + width) * 3 + 2] ?? 0) - (rgbBuf[(i - width) * 3 + 2] ?? 0))
      if (gx <= 28 && gy <= 28) {
        fitFlatCount++
        fitDistSum += bestD
        if (bestD <= 9) fitNearCount++
      }
    }
    label[i] = best
    counts[best] = (counts[best] ?? 0) + 1
  }

  if (fitFlatCount >= 200 && (fitDistSum / fitFlatCount > 5.5 || fitNearCount / fitFlatCount < 0.78)) return null

  if (hidden) {
    const queue = new Int32Array(n)
    let head = 0
    let tail = 0
    for (let i = 0; i < n; i++) {
      if (mask[i] && !needsFill[i] && (label[i] ?? -1) >= 0) queue[tail++] = i
    }
    while (head < tail) {
      const i = queue[head++] ?? 0
      const lbl = label[i] ?? -1
      const x = i % width
      const y = (i - x) / width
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
        if (needsFill[j]) {
          needsFill[j] = 0
          label[j] = lbl
          counts[lbl] = (counts[lbl] ?? 0) + 1
          queue[tail++] = j
        }
      }
    }
  }

  const minSpeckle = Math.max(4, Math.floor(visibleMaskN * 0.0002))
  const seen = new Uint8Array(n)
  const stack: number[] = []
  for (let s = 0; s < n; s++) {
    if ((label[s] ?? -1) < 0 || seen[s]) continue
    const own = label[s] ?? 0
    seen[s] = 1
    stack.push(s)
    const comp: number[] = []
    const neighborVotes = new Int32Array(palette.length)
    while (stack.length) {
      const i = stack.pop() ?? 0
      comp.push(i)
      const x = i % width
      const y = (i - x) / width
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
        const lj = label[j] ?? -1
        if (lj === own && !seen[j]) {
          seen[j] = 1
          stack.push(j)
        } else if (lj >= 0 && lj !== own) {
          neighborVotes[lj] = (neighborVotes[lj] ?? 0) + 1
        }
      }
    }
    if (comp.length < minSpeckle) {
      let bestN = -1
      let bestV = 0
      for (let k = 0; k < palette.length; k++) {
        if ((neighborVotes[k] ?? 0) > bestV) {
          bestV = neighborVotes[k] ?? 0
          bestN = k
        }
      }
      if (bestN >= 0) {
        for (const i of comp) {
          label[i] = bestN
          counts[own] = (counts[own] ?? 0) - 1
          counts[bestN] = (counts[bestN] ?? 0) + 1
        }
      }
    }
  }

  const sumR = new Float64Array(palette.length)
  const sumG = new Float64Array(palette.length)
  const sumB = new Float64Array(palette.length)
  const sumN = new Int32Array(palette.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const k = label[i] ?? -1
      if (k < 0 || hidden?.[i]) continue
      const interior = x > 0 && y > 0 && x < width - 1 && y < height - 1
      const isCore =
        interior && label[i - 1] === k && label[i + 1] === k && label[i - width] === k && label[i + width] === k
      if (!isCore && (counts[k] ?? 0) >= 80) continue
      sumR[k] = (sumR[k] ?? 0) + (rgbBuf[i * 3] ?? 0)
      sumG[k] = (sumG[k] ?? 0) + (rgbBuf[i * 3 + 1] ?? 0)
      sumB[k] = (sumB[k] ?? 0) + (rgbBuf[i * 3 + 2] ?? 0)
      sumN[k] = (sumN[k] ?? 0) + 1
    }
  }
  for (let k = 0; k < palette.length; k++) {
    const sn = sumN[k] ?? 0
    const entry = palette[k]
    if (sn > 0 && entry) entry.rgb = [(sumR[k] ?? 0) / sn, (sumG[k] ?? 0) / sn, (sumB[k] ?? 0) / sn]
  }

  const order = palette
    .map((_, k) => k)
    .filter((k) => (counts[k] ?? 0) >= Math.max(6, minSpeckle))
    .sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0))
  return order.length >= 2 ? { label, order } : null
}
