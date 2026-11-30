// Unified Flush-Border and Inset-Concentric-Border detection for fitted primitives.
//  - Flush borders (depth = 0..w): emits 1 primitive with `fills` + `strokes: [{ align: 'inside' }]`,
//    plus a 2-rect framed candidate when an axis-aligned card has slightly asymmetric crop edges.
//  - Inset borders (depth = d_mid > 1.5 px): emits 2 concentric editable primitives—outer filled/gradient
//    card + inner stroked frame—with independent 4-side sub-pixel centroid refinement and rich high-contrast
//    colour sampling so thin 1.5-2 px frames stay razor-sharp and never wash out.

import type { Paint } from '@dazbee/schema'

import { ciede2000, srgbToLab } from '../looks-same/colour.ts'
import type { ShapeLayer } from './draw-layers.ts'
import { hexColour } from './parts/colour.ts'
import type { FloatPicture } from './parts/float-picture.ts'
import { distanceTo, type Primitive } from './primitives.ts'
import { buildPrimitiveLayer, fastColorDist, fitRegionFill, paintEvaluator, primBox } from './region-helpers.ts'
import { tryNestedCorePrimitive } from './stage1-helpers.ts'

export interface BorderCandidate {
  tag: string
  layers: ShapeLayer[]
}

/**
 * Probes the radial signed-distance profile inside `prim` for either a flush perimeter border
 * or a concentric inset border ring, returning ordered editor-friendly layer candidates.
 */
export function tryBorderedPrimitives(
  worked: FloatPicture,
  mask: Uint8Array,
  prim: Primitive,
  grow: number,
  hidden?: Uint8Array,
): BorderCandidate[] {
  const results: BorderCandidate[] = []
  const { width, height, data } = worked
  const minSide = Math.min(prim.width, prim.height)
  const maxD = Math.min(26, Math.floor(minSide * 0.25))
  if (maxD < 3) return results

  const box = primBox(prim, grow)
  const coreStart = Math.min(14, Math.max(4, maxD * 0.55))
  const baseFill = fitRegionFill(
    worked,
    (x, y) => mask[y * width + x] === 1 && -distanceTo(prim, x + 0.5, y + 0.5) >= coreStart,
    box,
    grow,
    1.2,
    hidden,
  )
  if (!baseFill) return results

  const evalBase = paintEvaluator(baseFill, box, grow)

  // 0.5 px radial profile of ΔE00 from the interior baseFill
  const halfBins = maxD * 2
  const diffSum = new Float64Array(halfBins)
  const hitCount = new Int32Array(halfBins)
  const totCount = new Int32Array(halfBins)
  const hitR = new Float64Array(halfBins)
  const hitG = new Float64Array(halfBins)
  const hitB = new Float64Array(halfBins)

  const x0 = Math.max(0, Math.floor(prim.cx - prim.width / 2 - 1))
  const y0 = Math.max(0, Math.floor(prim.cy - prim.height / 2 - 1))
  const x1 = Math.min(width - 1, Math.ceil(prim.cx + prim.width / 2 + 1))
  const y1 = Math.min(height - 1, Math.ceil(prim.cy + prim.height / 2 + 1))
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0 + 1) * (y1 - y0 + 1)) / 24000)))

  for (let y = y0; y <= y1; y += step) {
    for (let x = x0; x <= x1; x += step) {
      const i = y * width + x
      if (hidden?.[i] || !mask[i]) continue
      const depth = -distanceTo(prim, x + 0.5, y + 0.5)
      if (depth < 0 || depth >= maxD) continue
      if ((data[i * 4 + 3] ?? 0) < (depth < 1.5 ? 0.55 : 0.78)) continue
      const bi = Math.min(halfBins - 1, Math.floor(depth * 2))
      const r = data[i * 4] ?? 0
      const g = data[i * 4 + 1] ?? 0
      const b = data[i * 4 + 2] ?? 0
      const baseRgb = evalBase(x + 0.5, y + 0.5)
      const de = ciede2000(srgbToLab(r, g, b), srgbToLab(baseRgb[0], baseRgb[1], baseRgb[2]))
      diffSum[bi] = (diffSum[bi] ?? 0) + de
      totCount[bi] = (totCount[bi] ?? 0) + 1
      if (de >= 8.5) {
        hitCount[bi] = (hitCount[bi] ?? 0) + 1
        hitR[bi] = (hitR[bi] ?? 0) + r
        hitG[bi] = (hitG[bi] ?? 0) + g
        hitB[bi] = (hitB[bi] ?? 0) + b
      }
    }
  }

  const meanDiff = new Float64Array(halfBins)
  const hitShare = new Float64Array(halfBins)
  for (let k = 0; k < halfBins; k++) {
    const cnt = totCount[k] ?? 0
    if (cnt >= 4) {
      meanDiff[k] = (diffSum[k] ?? 0) / cnt
      hitShare[k] = (hitCount[k] ?? 0) / cnt
    }
  }

  let peakBin = -1
  let peakDiff = 0
  for (let k = 0; k < halfBins - 2; k++) {
    if ((totCount[k] ?? 0) < 6) continue
    const md = meanDiff[k] ?? 0
    if ((hitShare[k] ?? 0) >= 0.48 && md >= 9 && md > peakDiff) {
      peakDiff = md
      peakBin = k
    }
  }
  if (peakBin < 0) {
    const nested = tryNestedCorePrimitive(worked, mask, prim, grow, hidden)
    if (nested) results.push({ tag: 'nested-core', layers: nested })
    return results
  }

  const bandThresh = Math.max(5.5, peakDiff * 0.28)
  let bStart = peakBin
  while (
    bStart > 0 &&
    ((meanDiff[bStart - 1] ?? 0) >= bandThresh ||
      ((totCount[bStart - 1] ?? 0) < 4 && bStart - 1 > 0 && (meanDiff[bStart - 2] ?? 0) >= bandThresh))
  ) {
    bStart--
  }
  let bEnd = peakBin
  while (
    bEnd < halfBins - 1 &&
    ((meanDiff[bEnd + 1] ?? 0) >= bandThresh ||
      ((totCount[bEnd + 1] ?? 0) < 4 && bEnd + 1 < halfBins - 1 && (meanDiff[bEnd + 2] ?? 0) >= bandThresh))
  ) {
    bEnd++
  }

  const sampleRichStrokeColor = (targetDepth: number, tol: number): [number, number, number] | null => {
    const pts: { de: number; r: number; g: number; b: number }[] = []
    for (let y = y0; y <= y1; y += step) {
      for (let x = x0; x <= x1; x += step) {
        const i = y * width + x
        if (hidden?.[i] || !mask[i] || (data[i * 4 + 3] ?? 0) < 0.8) continue
        const depth = -distanceTo(prim, x + 0.5, y + 0.5)
        if (Math.abs(depth - targetDepth) > tol) continue
        const r = data[i * 4] ?? 0
        const g = data[i * 4 + 1] ?? 0
        const b = data[i * 4 + 2] ?? 0
        const baseRgb = evalBase(x + 0.5, y + 0.5)
        const de = ciede2000(srgbToLab(r, g, b), srgbToLab(baseRgb[0], baseRgb[1], baseRgb[2]))
        if (de >= peakDiff * 0.65) pts.push({ de, r, g, b })
      }
    }
    if (pts.length < 4) return null
    pts.sort((a, b) => b.de - a.de)
    const keep = Math.max(4, Math.floor(pts.length * 0.3))
    let sr = 0
    let sg = 0
    let sb = 0
    for (let k = 0; k < keep; k++) {
      sr += pts[k]?.r ?? 0
      sg += pts[k]?.g ?? 0
      sb += pts[k]?.b ?? 0
    }
    return [sr / keep, sg / keep, sb / keep]
  }

  const peakFallbackColor = (): [number, number, number] | null => {
    const cnt = hitCount[peakBin] ?? 0
    return cnt > 0 ? [(hitR[peakBin] ?? 0) / cnt, (hitG[peakBin] ?? 0) / cnt, (hitB[peakBin] ?? 0) / cnt] : null
  }

  // Case A: Flush perimeter border (starts within 1 px of the silhouette edge)
  if (bStart <= 2) {
    let rawW = 0
    for (let k = 0; k <= Math.min(halfBins - 1, bEnd + 1); k++) {
      if ((totCount[k] ?? 0) < 4) {
        if (k <= bEnd) rawW += 0.5
        continue
      }
      rawW += 0.5 * Math.min(1, (meanDiff[k] ?? 0) / Math.max(10, peakDiff * 0.85))
    }
    const strokeW = Math.max(1.0, rawW)
    if (strokeW <= maxD - 1) {
      const col =
        sampleRichStrokeColor(Math.min(strokeW * 0.5, (peakBin + 0.5) * 0.5), Math.max(0.75, strokeW * 0.35)) ??
        peakFallbackColor()
      if (col) {
        const innerFill =
          fitRegionFill(
            worked,
            (x, y) => mask[y * width + x] === 1 && -distanceTo(prim, x + 0.5, y + 0.5) >= strokeW + 1.5,
            box,
            grow,
            1.2,
            hidden,
          ) ?? baseFill
        const strokePaint: Paint = { type: 'solid', color: hexColour(...col) }
        results.push({
          tag: 'bordered',
          layers: [
            buildPrimitiveLayer(
              prim,
              grow,
              [innerFill],
              [{ paint: strokePaint, width: strokeW * grow, align: 'inside' }],
            ),
          ],
        })

        if (prim.kind === 'rect' && Math.abs(prim.rotation) < 0.5 && prim.corners.every((c) => c <= 1)) {
          const sides = measureFourFlushWidths(worked, prim, evalBase, maxD, peakDiff, hidden)
          if (sides) {
            const innerW = prim.width - sides.left - sides.right
            const innerH = prim.height - sides.top - sides.bottom
            if (innerW >= 8 && innerH >= 8) {
              const innerPrim: Primitive = {
                ...prim,
                cx: prim.cx - prim.width / 2 + sides.left + innerW / 2,
                cy: prim.cy - prim.height / 2 + sides.top + innerH / 2,
                width: innerW,
                height: innerH,
                corners: [0, 0, 0, 0],
              }
              results.push({
                tag: 'framed',
                layers: [
                  buildPrimitiveLayer(prim, grow, [strokePaint], []),
                  buildPrimitiveLayer(innerPrim, grow, [innerFill], []),
                ],
              })
            }
          }
        }
      }
    }
    const nested = tryNestedCorePrimitive(worked, mask, prim, grow, hidden)
    if (nested) results.push({ tag: 'nested-core', layers: nested })
    return results
  }

  // Case B: Concentric inset border (outer margin matches baseFill; crisp ring sits inside the edge)
  let marginDiffSum = 0
  let marginN = 0
  for (let k = 1; k < Math.max(2, bStart - 1); k++) {
    if ((totCount[k] ?? 0) >= 4) {
      marginDiffSum += meanDiff[k] ?? 0
      marginN++
    }
  }
  if (marginN > 0 && marginDiffSum / marginN > 10) return results

  let wSum = 0
  let dSum = 0
  let mass = 0
  const lo = Math.max(0, bStart - 1)
  const hi = Math.min(halfBins - 1, bEnd + 1)
  for (let k = lo; k <= hi; k++) {
    if ((totCount[k] ?? 0) < 4) continue
    const d = (k + 0.5) * 0.5
    const strength = Math.max(0, (meanDiff[k] ?? 0) - 2.0)
    wSum += strength
    dSum += d * strength
    mass += 0.5 * Math.min(1.0, strength / Math.max(10, peakDiff - 2.0))
  }
  if (wSum <= 0) return results

  const insetCenter = dSum / wSum
  const strokeW = Math.max(1.0, Math.min(12, mass))
  if (insetCenter < strokeW * 0.5 + 1.0) return results
  if (prim.width - 2 * insetCenter < 8 || prim.height - 2 * insetCenter < 8) return results

  const col = sampleRichStrokeColor(insetCenter, Math.max(1.0, strokeW * 0.55)) ?? peakFallbackColor()
  if (!col) return results

  const cardFill =
    fitRegionFill(
      worked,
      (x, y) => {
        if (!mask[y * width + x]) return false
        const d = -distanceTo(prim, x + 0.5, y + 0.5)
        return d >= 1.5 && Math.abs(d - insetCenter) > strokeW * 0.5 + 2.0
      },
      box,
      grow,
      1.0,
      hidden,
    ) ?? baseFill

  const outerLayer = buildPrimitiveLayer(prim, grow, [cardFill], [])
  const strokePaint: Paint = { type: 'solid', color: hexColour(...col) }
  const uniformInnerPrim: Primitive = {
    ...prim,
    width: prim.width - 2 * insetCenter,
    height: prim.height - 2 * insetCenter,
    corners: prim.corners.map((r) => Math.max(0, r - insetCenter)) as [number, number, number, number],
  }

  if (prim.kind === 'rect' && Math.abs(prim.rotation) < 0.5) {
    const refined = measureFourInsetCentroids(worked, mask, prim, evalBase, insetCenter, strokeW, hidden)
    if (refined) {
      const avgInset = (refined.left + refined.right + refined.top + refined.bottom) / 4
      const innerW = prim.width - refined.left - refined.right
      const innerH = prim.height - refined.top - refined.bottom
      if (innerW >= 8 && innerH >= 8) {
        const refinedPrim: Primitive = {
          ...prim,
          cx: prim.cx - prim.width / 2 + refined.left + innerW / 2,
          cy: prim.cy - prim.height / 2 + refined.top + innerH / 2,
          width: innerW,
          height: innerH,
          corners: prim.corners.map((r) => Math.max(0, r - avgInset)) as [number, number, number, number],
        }
        results.push({
          tag: 'inset-bordered',
          layers: [
            outerLayer,
            buildPrimitiveLayer(
              refinedPrim,
              grow,
              [],
              [{ paint: strokePaint, width: strokeW * grow, align: 'center' }],
            ),
          ],
        })
      }
    }
  }

  results.push({
    tag: 'inset-bordered',
    layers: [
      outerLayer,
      buildPrimitiveLayer(uniformInnerPrim, grow, [], [{ paint: strokePaint, width: strokeW * grow, align: 'center' }]),
    ],
  })
  return results
}

function measureFourInsetCentroids(
  worked: FloatPicture,
  mask: Uint8Array,
  prim: Primitive,
  evalBase: (x: number, y: number) => [number, number, number],
  estInset: number,
  estW: number,
  hidden?: Uint8Array,
): { left: number; right: number; top: number; bottom: number } | null {
  const { width, height, data } = worked
  const leftX = prim.cx - prim.width / 2
  const rightX = prim.cx + prim.width / 2
  const topY = prim.cy - prim.height / 2
  const botY = prim.cy + prim.height / 2
  const rMax = Math.max(...prim.corners)
  const searchLo = Math.max(1, Math.floor(estInset - estW - 2.5))
  const searchHi = Math.ceil(estInset + estW + 2.5)

  const scanSide = (
    alongStart: number,
    alongEnd: number,
    sampleAt: (along: number, d: number) => [number, number],
  ): number => {
    if (alongEnd - alongStart < 6) return estInset
    const nAlong = Math.min(48, Math.max(6, Math.floor(alongEnd - alongStart)))
    let wSum = 0
    let dSum = 0
    for (let s = 0; s < nAlong; s++) {
      const a = alongStart + ((s + 0.5) * (alongEnd - alongStart)) / nAlong
      const [originX, originY] = sampleAt(a, 0)
      for (let d = searchLo; d <= searchHi; d++) {
        const [fx, fy] = sampleAt(a, d)
        const x = Math.round(fx - 0.5)
        const y = Math.round(fy - 0.5)
        if (x < 0 || y < 0 || x >= width || y >= height) continue
        const i = y * width + x
        if (hidden?.[i] || !mask[i]) continue
        const base = evalBase(x + 0.5, y + 0.5)
        const de = ciede2000(
          srgbToLab(data[i * 4] ?? 0, data[i * 4 + 1] ?? 0, data[i * 4 + 2] ?? 0),
          srgbToLab(base[0], base[1], base[2]),
        )
        if (de >= 8.5) {
          const trueD = Math.abs(fx - originX) + Math.abs(fy - originY)
          wSum += de * de
          dSum += trueD * de * de
        }
      }
    }
    return wSum > 0 ? dSum / wSum : estInset
  }

  const marginH = Math.min(prim.width * 0.25, rMax + 4)
  const marginV = Math.min(prim.height * 0.25, rMax + 4)
  const top = scanSide(leftX + marginH, rightX - marginH, (x, d) => [x, topY + d + 0.5])
  const bottom = scanSide(leftX + marginH, rightX - marginH, (x, d) => [x, botY - d - 0.5])
  const left = scanSide(topY + marginV, botY - marginV, (y, d) => [leftX + d + 0.5, y])
  const right = scanSide(topY + marginV, botY - marginV, (y, d) => [rightX - d - 0.5, y])
  return { left, right, top, bottom }
}

function measureFourFlushWidths(
  worked: FloatPicture,
  prim: Primitive,
  evalBase: (x: number, y: number) => [number, number, number],
  maxD: number,
  peakDiff: number,
  hidden?: Uint8Array,
): { left: number; right: number; top: number; bottom: number } | null {
  const { width, height, data } = worked
  const leftX = prim.cx - prim.width / 2
  const rightX = prim.cx + prim.width / 2
  const topY = prim.cy - prim.height / 2
  const botY = prim.cy + prim.height / 2

  const scan = (alongStart: number, alongEnd: number, sampleAt: (a: number, d: number) => [number, number]): number => {
    const nAlong = Math.min(32, Math.max(6, Math.floor(alongEnd - alongStart)))
    let totalW = 0
    let used = 0
    for (let s = 0; s < nAlong; s++) {
      const a = alongStart + ((s + 0.5) * (alongEnd - alongStart)) / nAlong
      let wHere = 0
      let valid = false
      for (let d = 0; d < maxD; d++) {
        const [fx, fy] = sampleAt(a, d)
        const x = Math.max(0, Math.min(width - 1, Math.floor(fx)))
        const y = Math.max(0, Math.min(height - 1, Math.floor(fy)))
        const i = y * width + x
        if (hidden?.[i]) break
        valid = true
        const base = evalBase(x + 0.5, y + 0.5)
        const de = fastColorDist(
          data[i * 4] ?? 0,
          data[i * 4 + 1] ?? 0,
          data[i * 4 + 2] ?? 0,
          base[0],
          base[1],
          base[2],
        )
        const frac = Math.min(1, Math.max(0, de / Math.max(12, peakDiff * 0.85)))
        if (frac < 0.15) break
        wHere += frac
      }
      if (valid) {
        totalW += wHere
        used++
      }
    }
    return used > 0 ? totalW / used : 0
  }

  const mH = prim.width * 0.2
  const mV = prim.height * 0.2
  const top = scan(leftX + mH, rightX - mH, (x, d) => [x, topY + d + 0.5])
  const bottom = scan(leftX + mH, rightX - mH, (x, d) => [x, botY - d - 0.5])
  const left = scan(topY + mV, botY - mV, (y, d) => [leftX + d + 0.5, y])
  const right = scan(topY + mV, botY - mV, (y, d) => [rightX - d - 0.5, y])
  if (Math.min(left, right, top, bottom) < 0.8) return null
  return { left, right, top, bottom }
}
