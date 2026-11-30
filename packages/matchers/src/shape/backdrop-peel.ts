// Stage-2A sharp-boundary backdrop peeling: fits a dominant flat or smooth gradient backdrop and peels ONLY
// crisp geometric foreground shapes (enforcing boundary sharpness to reject soft 3D spheres and glowing skies).
// Promotes crisp geometric shapes (e.g. circles) to editable primitives and emits crisp rectilinear grids as
// exact H/V compound paths.

import type { CanvasKit } from '@dazbee/canvaskit'
import type { Paint } from '@dazbee/schema'

import { ciede2000, srgbToLab } from '../looks-same/colour.ts'
import type { ShapeLayer } from './draw-layers.ts'
import { localGrad } from './edge-audit.ts'
import { type Point, tracedLoops } from './fit/trace.ts'
import { layerName } from './layer-names.ts'
import { hexColour } from './parts/colour.ts'
import type { FloatPicture } from './parts/float-picture.ts'
import { fitCastShadowOnBackdrop, splitAttachedPrimitiveCore, tryRectilinearGrid } from './peel-helpers.ts'
import { fitPrimitives } from './primitives.ts'
import {
  buildPathLayer,
  buildPrimitiveLayer,
  extractBinarySubpixelLoops,
  fastColorDist,
  fitRegionFill,
  isClosePrimitive,
  orderPrimitives,
  paintEvaluator,
  paintRepresentativeRgb,
  primBox,
} from './region-helpers.ts'

export interface BackdropPeelCandidate {
  tag: string
  layers: ShapeLayer[]
}

/**
 * Fits a solid mode backdrop and an optional IRLS-refined gradient backdrop, then peels crisp geometric
 * foreground shapes off each candidate.
 */
export function tryBackdropPeels(
  ck: CanvasKit,
  worked: FloatPicture,
  grow: number,
  hidden?: Uint8Array,
): BackdropPeelCandidate[] {
  const out: BackdropPeelCandidate[] = []
  const { width, height, data } = worked
  const n = width * height
  const fullBox = { x: 0, y: 0, width: width * grow, height: height * grow }

  const counts = new Map<number, { n: number; r: number; g: number; b: number }>()
  const step = Math.max(1, Math.floor(Math.sqrt(n / 16000)))
  let sampled = 0
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const idx = y * width + x
      if (hidden?.[idx]) continue
      const i = idx * 4
      if ((data[i + 3] ?? 0) < 0.9) continue
      const r = data[i] ?? 0
      const g = data[i + 1] ?? 0
      const b = data[i + 2] ?? 0
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
      let e = counts.get(key)
      if (!e) {
        e = { n: 0, r: 0, g: 0, b: 0 }
        counts.set(key, e)
      }
      e.n++
      e.r += r
      e.g += g
      e.b += b
      sampled++
    }
  }
  const topBins = [...counts.values()].sort((a, b) => b.n - a.n)
  const top = topBins[0]
  if (!top || top.n < sampled * 0.12) return out
  const modeRgb: [number, number, number] = [top.r / top.n, top.g / top.n, top.b / top.n]

  const solidBg: Paint = { type: 'solid', color: hexColour(...modeRgb) }
  const bgCandidates: Paint[] = [solidBg]
  {
    let gradBg: Paint = solidBg
    for (let iter = 0; iter < 2; iter++) {
      const ev = paintEvaluator(gradBg, fullBox, grow)
      const thresh = iter === 0 ? 10 : 6.5
      const next = fitRegionFill(
        worked,
        (x, y) => {
          const i = (y * width + x) * 4
          if ((data[i + 3] ?? 0) < 0.9) return false
          const base = ev(x + 0.5, y + 0.5)
          return fastColorDist(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0, base[0], base[1], base[2]) <= thresh
        },
        fullBox,
        grow,
        1.4,
        hidden,
      )
      if (next) gradBg = next
    }
    if (gradBg.type !== 'solid') bgCandidates.push(gradBg)
  }

  const rgbBuf = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    rgbBuf[i * 3] = data[i * 4] ?? 0
    rgbBuf[i * 3 + 1] = data[i * 4 + 1] ?? 0
    rgbBuf[i * 3 + 2] = data[i * 4 + 2] ?? 0
  }

  for (const bgPaint of bgCandidates) {
    // Pass 1: sensitive peel (4.2 ΔE) catches subtle geometric shapes like pale-yellow circles
    const sensitive = peelOverBackdrop(ck, worked, rgbBuf, bgPaint, fullBox, grow, 4.2, hidden)
    if (sensitive) out.push(sensitive)
    // Pass 2: high-contrast peel (12 ΔE) ignores soft cast shadows / subtle vignettes around crisp foreground objects
    const crisp = peelOverBackdrop(ck, worked, rgbBuf, bgPaint, fullBox, grow, 12, hidden)
    if (crisp) out.push(crisp)
  }
  return out
}

function peelOverBackdrop(
  ck: CanvasKit,
  worked: FloatPicture,
  rgbBuf: Float32Array,
  bgPaint: Paint,
  fullBox: { x: number; y: number; width: number; height: number },
  grow: number,
  minThresh: number,
  hidden?: Uint8Array,
): BackdropPeelCandidate | null {
  const { width, height, data } = worked
  const n = width * height
  const evBg = paintEvaluator(bgPaint, fullBox, grow)
  const resDist = new Float32Array(n)
  let fgLo = 0
  let fgHi = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (hidden?.[i] || (data[i * 4 + 3] ?? 0) < 0.5) continue
      const base = evBg(x + 0.5, y + 0.5)
      const d = fastColorDist(
        rgbBuf[i * 3] ?? 0,
        rgbBuf[i * 3 + 1] ?? 0,
        rgbBuf[i * 3 + 2] ?? 0,
        base[0],
        base[1],
        base[2],
      )
      resDist[i] = d
      if (d >= minThresh) fgLo++
      if (d >= Math.max(10, minThresh)) fgHi++
    }
  }

  const thresh = fgHi >= n * 0.004 && fgLo > n * 0.62 ? Math.max(10, minThresh) : minThresh
  const fgMask = new Uint8Array(n)
  let fgTotal = 0
  for (let i = 0; i < n; i++) {
    if ((resDist[i] ?? 0) >= thresh) {
      fgMask[i] = 1
      fgTotal++
    }
  }
  if (fgTotal < 25 || fgTotal > n * 0.65) return null

  const compId = new Int32Array(n).fill(-1)
  interface Comp {
    id: number
    pixels: number[]
    rSum: number
    gSum: number
    bSum: number
  }
  const comps: Comp[] = []
  const stack: number[] = []
  const minCompArea = Math.max(12, Math.floor(n * 0.00012))

  for (let s = 0; s < n; s++) {
    if (!fgMask[s] || (compId[s] ?? -1) >= 0) continue
    const id = comps.length
    compId[s] = id
    stack.push(s)
    const pixels: number[] = []
    let rSum = 0
    let gSum = 0
    let bSum = 0
    while (stack.length) {
      const i = stack.pop() ?? 0
      pixels.push(i)
      rSum += rgbBuf[i * 3] ?? 0
      gSum += rgbBuf[i * 3 + 1] ?? 0
      bSum += rgbBuf[i * 3 + 2] ?? 0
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
        if (fgMask[j] && (compId[j] ?? -1) < 0) {
          compId[j] = id
          stack.push(j)
        }
      }
    }
    if (pixels.length < minCompArea) continue

    const bGrads: number[] = []
    const jumps: number[] = []
    const meanR = rSum / pixels.length
    const meanG = gSum / pixels.length
    const meanB = bSum / pixels.length
    for (const i of pixels) {
      const x = i % width
      const y = (i - x) / width
      if (x <= 1 || y <= 1 || x >= width - 2 || y >= height - 2) continue
      const isEdge = !fgMask[i - 1] || !fgMask[i + 1] || !fgMask[i - width] || !fgMask[i + width]
      if (!isEdge) continue
      bGrads.push(localGrad(rgbBuf, i, width))
      const base = evBg(x + 0.5, y + 0.5)
      jumps.push(Math.sqrt(((meanR - base[0]) ** 2 + (meanG - base[1]) ** 2 + (meanB - base[2]) ** 2) / 3))
    }
    if (bGrads.length < 8) continue
    bGrads.sort((a, b) => a - b)
    jumps.sort((a, b) => a - b)
    const medGrad = bGrads[bGrads.length >> 1] ?? 0
    const medJump = Math.max(4, jumps[jumps.length >> 1] ?? 4)
    if (medGrad / medJump < 0.18) return null

    comps.push({ id, pixels, rSum, gSum, bSum })
  }

  if (comps.length === 0 || comps.length > 450) return null

  interface ColorGroup {
    rgb: [number, number, number]
    lab: [number, number, number]
    comps: Comp[]
    area: number
  }
  const groups: ColorGroup[] = []
  for (const c of comps) {
    let cr = 0
    let cg = 0
    let cb = 0
    let cn = 0
    for (const i of c.pixels) {
      const x = i % width
      const y = (i - x) / width
      if (
        x > 0 &&
        y > 0 &&
        x < width - 1 &&
        y < height - 1 &&
        fgMask[i - 1] &&
        fgMask[i + 1] &&
        fgMask[i - width] &&
        fgMask[i + width]
      ) {
        cr += rgbBuf[i * 3] ?? 0
        cg += rgbBuf[i * 3 + 1] ?? 0
        cb += rgbBuf[i * 3 + 2] ?? 0
        cn++
      }
    }
    const rgb: [number, number, number] =
      cn >= 4
        ? [cr / cn, cg / cn, cb / cn]
        : [c.rSum / c.pixels.length, c.gSum / c.pixels.length, c.bSum / c.pixels.length]
    const lab = srgbToLab(...rgb)
    let matched = groups.find((g) => ciede2000(g.lab, lab) <= 12)
    if (!matched) {
      matched = { rgb, lab, comps: [], area: 0 }
      groups.push(matched)
    }
    matched.comps.push(c)
    matched.area += c.pixels.length
  }
  if (groups.length > 6) return null

  const bgW = width * grow
  const bgH = height * grow
  const layers: ShapeLayer[] = [
    {
      type: 'graphic',
      name: layerName(paintRepresentativeRgb(bgPaint), {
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
        fills: [bgPaint],
        strokes: [],
      },
    },
  ]
  groups.sort((a, b) => b.area - a.area)

  for (const g of groups) {
    let gr = 0
    let gg = 0
    let gb = 0
    let gn = 0
    for (const c of g.comps) {
      for (const i of c.pixels) {
        const x = i % width
        const y = (i - x) / width
        const inner =
          x > 0 &&
          y > 0 &&
          x < width - 1 &&
          y < height - 1 &&
          compId[i - 1] === c.id &&
          compId[i + 1] === c.id &&
          compId[i - width] === c.id &&
          compId[i + width] === c.id
        if (inner || c.pixels.length < 40) {
          gr += rgbBuf[i * 3] ?? 0
          gg += rgbBuf[i * 3 + 1] ?? 0
          gb += rgbBuf[i * 3 + 2] ?? 0
          gn++
        }
      }
    }
    const col: [number, number, number] = gn > 0 ? [gr / gn, gg / gn, gb / gn] : g.rgb
    const fillPaint: Paint = { type: 'solid', color: hexColour(...col) }

    const gridLayer = tryRectilinearGrid(worked, g.comps, col, evBg, grow, fillPaint)
    if (gridLayer) {
      layers.push(gridLayer)
      continue
    }

    const remainingLoops: Point[][] = []
    for (const c of g.comps) {
      const cMask = new Uint8Array(n)
      for (const i of c.pixels) cMask[i] = 1
      const ext = extractBinarySubpixelLoops(worked, cMask, col, evBg)
      if (!ext) continue

      const firstOuter = ext.outer[0]
      if (
        ext.outer.length === 1 &&
        ext.holes.length === 0 &&
        firstOuter &&
        g.comps.length <= 4 &&
        c.pixels.length >= 100
      ) {
        const prim = fitPrimitives(firstOuter.points)
          .filter((p) => isClosePrimitive(p))
          .sort((a, b) => orderPrimitives(a, b))[0]
        if (prim) {
          // Fit smooth linear/radial gradient inside promoted circles/panels (e.g. shaded discs on backdrops)
          const pBox = primBox(prim, grow)
          const primFill =
            fitRegionFill(worked, (x, y) => cMask[y * width + x] === 1, pBox, grow, 1.4, hidden) ?? fillPaint
          let layer = buildPrimitiveLayer(prim, grow, [primFill], [])
          // For large promoted primitives peeled at high contrast, recover any soft cast shadow underneath
          if (minThresh >= 10 && c.pixels.length >= n * 0.03) {
            const shadow = fitCastShadowOnBackdrop(ck, worked, evBg, layer, width * grow, height * grow)
            if (shadow) layer = { ...layer, props: { ...layer.props, effects: [shadow] } }
          }
          layers.push(layer)
          continue
        }
      }

      // Separate a compact primitive (e.g. small metallic sphere) fused to a 1-2 px thin arc/wire
      if (g.comps.length <= 8 && c.pixels.length >= 150) {
        const split = splitAttachedPrimitiveCore(worked, cMask, c.pixels, col, evBg)
        if (split) {
          const pBox = primBox(split.prim, grow)
          const coreFill =
            fitRegionFill(worked, (x, y) => split.coreMask[y * width + x] === 1, pBox, grow, 1.4, hidden) ?? fillPaint
          layers.push(buildPrimitiveLayer(split.prim, grow, [coreFill], []))
          const stemExt = extractBinarySubpixelLoops(worked, split.stemMask, col, evBg)
          if (stemExt) {
            const stemLoops: Point[][] = []
            for (const lp of [...stemExt.outer, ...stemExt.holes]) {
              const pts: Point[] = []
              for (let k = 0; k < lp.points.length; k += 2) {
                pts.push([(lp.points[k] ?? 0) * grow, (lp.points[k + 1] ?? 0) * grow])
              }
              if (pts.length >= 3) stemLoops.push(pts)
            }
            if (stemLoops.length > 0) {
              const tracedStem = tracedLoops(stemLoops, 0.5)
              if (tracedStem) {
                const stemFill =
                  fitRegionFill(
                    worked,
                    (x, y) => split.stemMask[y * width + x] === 1,
                    tracedStem.box,
                    grow,
                    3.0,
                    hidden,
                  ) ?? fillPaint
                layers.push(buildPathLayer(tracedStem, stemFill))
              }
            }
          }
          continue
        }
      }
      const compLoops: Point[][] = []
      for (const lp of [...ext.outer, ...ext.holes]) {
        const pts: Point[] = []
        for (let k = 0; k < lp.points.length; k += 2) {
          pts.push([(lp.points[k] ?? 0) * grow, (lp.points[k + 1] ?? 0) * grow])
        }
        if (pts.length >= 3) compLoops.push(pts)
      }
      if (compLoops.length === 0) continue

      // When a non-primitive component has genuine internal shading (e.g. a small metallic sphere or
      // gradient-lit arc), emit it as its own native gradient layer instead of flattening it into the group.
      if (g.comps.length <= 8 && c.pixels.length >= 60) {
        const tracedComp = tracedLoops(compLoops, 0.5)
        if (tracedComp) {
          const gradFill = fitRegionFill(
            worked,
            (x, y) => cMask[y * width + x] === 1,
            tracedComp.box,
            grow,
            4.0,
            hidden,
          )
          if (gradFill && gradFill.type !== 'solid') {
            layers.push(buildPathLayer(tracedComp, gradFill))
            continue
          }
        }
      }
      for (const pts of compLoops) remainingLoops.push(pts)
    }

    if (remainingLoops.length > 0) {
      const traced = tracedLoops(remainingLoops, g.comps.length > 20 ? 0.35 : 0.5)
      if (!traced) return null
      layers.push(buildPathLayer(traced, fillPaint, col))
    }
  }

  return layers.length >= 2 ? { tag: `${bgPaint.type}-${groups.length}g`, layers } : null
}
