// Palette extraction for Stage-2B flat multi-colour segmentation (`flat-regions.ts`):
//   1. Quantized 4-bit flat-pixel histogram (2D interior + 1D straight-edge pixels)
//   2. Geometric collinear anti-aliasing blend pruner
//   3. Compact uniform residual-accent discovery for small high-contrast details that straddled
//      a 4-bit bin boundary or touched the image edge.

import { ciede2000, srgbToLab } from '../looks-same/colour.ts'
import { fastColorDist } from './region-helpers.ts'

export interface PaletteEntry {
  rgb: [number, number, number]
  lab: [number, number, number]
  weight: number
  flat2D: number
}

const MAX_PALETTE = 6

/**
 * Extracts 2-6 flat colour seeds from low-gradient mask pixels, pruning collinear AA blend bands
 * and recovering compact uniform accents missed by fixed 4-bit binning.
 */
export function extractFlatPalette(
  rgbBuf: Float32Array,
  data: Float32Array,
  mask: Uint8Array,
  width: number,
  height: number,
  visibleMaskN: number,
  hidden?: Uint8Array,
): PaletteEntry[] | null {
  const bins = new Map<number, { n: number; r: number; g: number; b: number; flat2D: number }>()
  let interiorN = 0
  let flatOrEdgeN = 0

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      if (hidden?.[i] || !mask[i] || (data[i * 4 + 3] ?? 0) < 0.55) continue
      const in2D = Boolean(mask[i - 1] && mask[i + 1] && mask[i - width] && mask[i + width])
      if (in2D) interiorN++

      const gx =
        mask[i - 1] && mask[i + 1] && !hidden?.[i - 1] && !hidden?.[i + 1]
          ? Math.hypot(
              (rgbBuf[(i + 1) * 3] ?? 0) - (rgbBuf[(i - 1) * 3] ?? 0),
              (rgbBuf[(i + 1) * 3 + 1] ?? 0) - (rgbBuf[(i - 1) * 3 + 1] ?? 0),
              (rgbBuf[(i + 1) * 3 + 2] ?? 0) - (rgbBuf[(i - 1) * 3 + 2] ?? 0),
            ) * 0.29
          : 999
      const gy =
        mask[i - width] && mask[i + width] && !hidden?.[i - width] && !hidden?.[i + width]
          ? Math.hypot(
              (rgbBuf[(i + width) * 3] ?? 0) - (rgbBuf[(i - width) * 3] ?? 0),
              (rgbBuf[(i + width) * 3 + 1] ?? 0) - (rgbBuf[(i - width) * 3 + 1] ?? 0),
              (rgbBuf[(i + width) * 3 + 2] ?? 0) - (rgbBuf[(i - width) * 3 + 2] ?? 0),
            ) * 0.29
          : 999

      const isFlat2D = gx <= 5.5 && gy <= 5.5
      const isFlat1D = Math.min(gx, gy) <= 4.0
      if (in2D && (isFlat2D || isFlat1D)) flatOrEdgeN++
      if (!isFlat2D && !isFlat1D) continue

      const r = rgbBuf[i * 3] ?? 0
      const g = rgbBuf[i * 3 + 1] ?? 0
      const b = rgbBuf[i * 3 + 2] ?? 0
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
      let e = bins.get(key)
      if (!e) {
        e = { n: 0, r: 0, g: 0, b: 0, flat2D: 0 }
        bins.set(key, e)
      }
      e.n++
      e.r += r
      e.g += g
      e.b += b
      if (isFlat2D) e.flat2D++
    }
  }

  if (interiorN > 4000 && flatOrEdgeN / interiorN < 0.55) return null
  if (bins.size === 0) return null

  const sortedBins = [...bins.values()].sort((a, b) => b.n - a.n)
  const palette: PaletteEntry[] = []
  const minClusterPx = Math.max(6, Math.floor(visibleMaskN * 0.0008))

  for (const b of sortedBins) {
    if (b.n < minClusterPx) continue
    const rgb: [number, number, number] = [b.r / b.n, b.g / b.n, b.b / b.n]
    const lab = srgbToLab(...rgb)
    let near = -1
    let bestD = Infinity
    for (let k = 0; k < palette.length; k++) {
      const entry = palette[k]
      if (!entry) continue
      const d = ciede2000(entry.lab, lab)
      if (d < bestD) {
        bestD = d
        near = k
      }
    }
    const existing = near >= 0 ? palette[near] : undefined
    if (existing && bestD < 11) {
      const tot = existing.weight + b.n
      existing.rgb = [
        (existing.rgb[0] * existing.weight + rgb[0] * b.n) / tot,
        (existing.rgb[1] * existing.weight + rgb[1] * b.n) / tot,
        (existing.rgb[2] * existing.weight + rgb[2] * b.n) / tot,
      ]
      existing.lab = srgbToLab(...existing.rgb)
      existing.weight = tot
      existing.flat2D += b.flat2D
    } else if (palette.length < MAX_PALETTE) {
      if (b.flat2D < minClusterPx * 0.35 && bestD < 20) continue
      palette.push({ rgb, lab, weight: b.n, flat2D: b.flat2D })
    }
  }

  const pruned = pruneCollinearAaSeeds(palette, visibleMaskN)
  if (pruned.length === 0) return null
  // Only rescue a compact missed 3rd accent on clean 2-colour shapes/graphics; complex 3+ colour
  // small icons keep their crisp original raster rather than over-segmenting into choppy layers.
  if (pruned.length === 2) {
    addResidualAccents(pruned, rgbBuf, data, mask, width, height, visibleMaskN, hidden)
  }
  return pruned.length >= 2 ? pruned : null
}

function isCollinearBlend(rgb: [number, number, number], others: readonly PaletteEntry[], minWeight = 0): boolean {
  for (let i = 0; i < others.length; i++) {
    const a = others[i]
    if (!a || a.weight < minWeight) continue
    for (let j = i + 1; j < others.length; j++) {
      const b = others[j]
      if (!b || b.weight < minWeight) continue
      const dr = b.rgb[0] - a.rgb[0]
      const dg = b.rgb[1] - a.rgb[1]
      const db = b.rgb[2] - a.rgb[2]
      const len2 = dr * dr + dg * dg + db * db
      if (len2 < 1600) continue
      const t = ((rgb[0] - a.rgb[0]) * dr + (rgb[1] - a.rgb[1]) * dg + (rgb[2] - a.rgb[2]) * db) / len2
      if (t < 0.15 || t > 0.85) continue
      const perp = Math.hypot(rgb[0] - (a.rgb[0] + t * dr), rgb[1] - (a.rgb[1] + t * dg), rgb[2] - (a.rgb[2] + t * db))
      if (perp <= 16) return true
    }
  }
  return false
}

/** Drops thin 1D-only AA blend seeds that lie directly on the RGB segment between two larger palette colours. */
function pruneCollinearAaSeeds(palette: PaletteEntry[], visibleMaskN: number): PaletteEntry[] {
  return palette.filter((c, idx) => {
    if (c.flat2D >= c.weight * 0.55 || c.weight >= visibleMaskN * 0.18) return true
    const pure1D = c.flat2D < c.weight * 0.35
    for (let i = 0; i < palette.length; i++) {
      const a = palette[i]
      if (!a || i === idx || a.weight < c.weight * (pure1D ? 0.5 : 1.2)) continue
      for (let j = i + 1; j < palette.length; j++) {
        const b = palette[j]
        if (!b || j === idx || b.weight < c.weight * (pure1D ? 0.5 : 1.2)) continue
        if (pure1D && Math.max(a.weight, b.weight) < c.weight * 1.5) continue
        if (isCollinearBlend(c.rgb, [a, b])) return false
      }
    }
    return true
  })
}

/**
 * Recovers compact, internally uniform, high-contrast accent colours (such as small icon punch-holes
 * or border-touching details) that were split across 4-bit RGB bins or clipped by the 1-px frame margin.
 */
function addResidualAccents(
  palette: PaletteEntry[],
  rgbBuf: Float32Array,
  data: Float32Array,
  mask: Uint8Array,
  width: number,
  height: number,
  visibleMaskN: number,
  hidden?: Uint8Array,
): void {
  const n = width * height
  const minAccentPx = Math.max(8, Math.floor(visibleMaskN * 0.0005))
  const unexplained = new Uint8Array(n)
  let unexplainedN = 0
  for (let i = 0; i < n; i++) {
    if (hidden?.[i] || !mask[i] || (data[i * 4 + 3] ?? 0) < 0.55) continue
    const r = rgbBuf[i * 3] ?? 0
    const g = rgbBuf[i * 3 + 1] ?? 0
    const b = rgbBuf[i * 3 + 2] ?? 0
    let bestD = Infinity
    for (const entry of palette) {
      const d = fastColorDist(r, g, b, entry.rgb[0], entry.rgb[1], entry.rgb[2])
      if (d < bestD) bestD = d
    }
    if (bestD > 14) {
      unexplained[i] = 1
      unexplainedN++
    }
  }
  // Bail out early when unexplained pixels are widespread (continuous gradient / shaded artwork)
  if (unexplainedN < minAccentPx || unexplainedN > n * 0.25) return

  const seen = new Uint8Array(n)
  const stack: number[] = []
  const candidates: { n: number; rgb: [number, number, number]; spread: number }[] = []

  for (let s = 0; s < n; s++) {
    if (!unexplained[s] || seen[s]) continue
    seen[s] = 1
    stack.push(s)
    let count = 0
    let rSum = 0
    let gSum = 0
    let bSum = 0
    let rSq = 0
    let gSq = 0
    let bSq = 0
    while (stack.length > 0) {
      const i = stack.pop() ?? 0
      count++
      const r = rgbBuf[i * 3] ?? 0
      const g = rgbBuf[i * 3 + 1] ?? 0
      const b = rgbBuf[i * 3 + 2] ?? 0
      rSum += r
      gSum += g
      bSum += b
      rSq += r * r
      gSq += g * g
      bSq += b * b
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
        if (unexplained[j] && !seen[j]) {
          seen[j] = 1
          stack.push(j)
        }
      }
    }
    if (count < minAccentPx) continue
    const mr = rSum / count
    const mg = gSum / count
    const mb = bSum / count
    const spread = Math.sqrt(Math.max(0, (rSq / count - mr * mr + gSq / count - mg * mg + bSq / count - mb * mb) / 3))
    if (spread <= 22) candidates.push({ n: count, rgb: [mr, mg, mb], spread })
  }

  candidates.sort((a, b) => b.n - a.n)
  for (const cand of candidates) {
    if (palette.length >= MAX_PALETTE) break
    const lab = srgbToLab(...cand.rgb)
    let minDe = Infinity
    for (const entry of palette) {
      const d = ciede2000(entry.lab, lab)
      if (d < minDe) minDe = d
    }
    if (minDe < 12) continue
    if (isCollinearBlend(cand.rgb, palette, cand.n * 1.5)) continue
    palette.push({ rgb: cand.rgb, lab, weight: cand.n, flat2D: cand.n })
  }
}
