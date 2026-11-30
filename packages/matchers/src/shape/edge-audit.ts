// Unblurred visual quality firewall paired with Dazbee's CanvasKit judge:
//  1) Anti-Blotch (Spurious-Edge): rejects posterized puddles/stains where the rebuild introduces
//     sharp interior step-edges inside smooth regions of the original piece.
//  2) Missing-Crisp-Edge: rejects rebuilds that erase or chop thin inset borders, dividers, or circles.
//  3) Low-Frequency 3D-Shading Guard: rejects single-fill full-canvas rebuilds that flatten 3D frosted
//     spheres or draped fabric folds into plain gradients.
//  4) Unblurred ΔE00 interior fidelity check.

import type { Pixels } from '@dazbee/renderer'
import type { Rgb } from '@dazbee/schema'

import { ciede2000, srgbToLab } from '../looks-same/colour.ts'
import { shrunk } from '../looks-same/rule.ts'

export interface EdgeAudit {
  ok: boolean
  reason: string | null
  spuriousPx: number
  spuriousMaxBlob: number
  missingMaxBlob: number
  missingShare: number
  meanDE: number
  interiorDE: number
  badPct10: number
  tileP95Lab: number
}

export interface EdgeAuditOptions {
  /** Max long side inspected (default 384 px). */
  maxLongSide?: number
  /** True when the candidate is a single unstroked full-canvas fill (enables 3D-shading tile check). */
  isSingleFullBg?: boolean
  /** Per-pixel mask at `orig`'s size where other frame layers hide the piece (1 = hidden). */
  hidden?: Uint8Array
  /** Frame colour shown behind a see-through piece. */
  behind?: Rgb
}

/** Per-pixel interior colour gradient magnitude (L2 RGB / sqrt(3)) combining central and 1-step diffs. */
export function localGrad(rgb: Float32Array, i: number, w: number): number {
  const c = i * 3
  const l = (i - 1) * 3
  const r = (i + 1) * 3
  const u = (i - w) * 3
  const d = (i + w) * 3
  const dx =
    Math.sqrt(
      (((rgb[r] ?? 0) - (rgb[l] ?? 0)) ** 2 +
        ((rgb[r + 1] ?? 0) - (rgb[l + 1] ?? 0)) ** 2 +
        ((rgb[r + 2] ?? 0) - (rgb[l + 2] ?? 0)) ** 2) /
        3,
    ) * 0.5
  const dy =
    Math.sqrt(
      (((rgb[d] ?? 0) - (rgb[u] ?? 0)) ** 2 +
        ((rgb[d + 1] ?? 0) - (rgb[u + 1] ?? 0)) ** 2 +
        ((rgb[d + 2] ?? 0) - (rgb[u + 2] ?? 0)) ** 2) /
        3,
    ) * 0.5
  const fx = Math.sqrt(
    (((rgb[r] ?? 0) - (rgb[c] ?? 0)) ** 2 +
      ((rgb[r + 1] ?? 0) - (rgb[c + 1] ?? 0)) ** 2 +
      ((rgb[r + 2] ?? 0) - (rgb[c + 2] ?? 0)) ** 2) /
      3,
  )
  const fy = Math.sqrt(
    (((rgb[d] ?? 0) - (rgb[c] ?? 0)) ** 2 +
      ((rgb[d + 1] ?? 0) - (rgb[c + 1] ?? 0)) ** 2 +
      ((rgb[d + 2] ?? 0) - (rgb[c + 2] ?? 0)) ** 2) /
      3,
  )
  return Math.max(Math.hypot(dx, dy), Math.max(fx, fy) * 0.75)
}

/** Audits unblurred edge consistency, blotch artifacts, missing borders, and 3D-shading flatness. */
export function auditEdgesAndFidelity(orig: Pixels, drawn: Pixels, options: EdgeAuditOptions = {}): EdgeAudit {
  const { maxLongSide = 384, isSingleFullBg = false, hidden, behind } = options
  const scale = Math.min(1, maxLongSide / Math.max(orig.width, orig.height))
  const w = Math.max(1, Math.round(orig.width * scale))
  const h = Math.max(1, Math.round(orig.height * scale))
  const a = scale < 1 ? shrunk(orig, w, h) : orig
  const b = drawn.width === w && drawn.height === h ? drawn : shrunk(drawn, w, h)

  const n = w * h
  const hid = new Uint8Array(n)
  if (hidden) {
    if (w === orig.width && h === orig.height) {
      hid.set(hidden)
    } else {
      for (let y = 0; y < h; y++) {
        const sy = Math.min(orig.height - 1, Math.floor(((y + 0.5) * orig.height) / h))
        for (let x = 0; x < w; x++) {
          const sx = Math.min(orig.width - 1, Math.floor(((x + 0.5) * orig.width) / w))
          hid[y * w + x] = hidden[sy * orig.width + sx] ?? 0
        }
      }
    }
  }

  let lumaSum = 0
  let aSum = 0
  for (let i = 0; i < n; i++) {
    if (hid[i]) continue
    const al = (a.pixels[i * 4 + 3] ?? 0) / 255
    if (al < 0.1) continue
    lumaSum +=
      al * (0.2126 * (a.pixels[i * 4] ?? 0) + 0.7152 * (a.pixels[i * 4 + 1] ?? 0) + 0.0722 * (a.pixels[i * 4 + 2] ?? 0))
    aSum += al
  }
  const autoGrey = aSum > 0 && lumaSum / aSum > 140 ? 64 : 200
  const bgR = behind ? behind[0] : autoGrey
  const bgG = behind ? behind[1] : autoGrey
  const bgB = behind ? behind[2] : autoGrey

  const rgbA = new Float32Array(n * 3)
  const rgbB = new Float32Array(n * 3)
  const opq = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const aa = (a.pixels[i * 4 + 3] ?? 0) / 255
    const ba = (b.pixels[i * 4 + 3] ?? 0) / 255
    rgbA[i * 3] = (a.pixels[i * 4] ?? 0) * aa + bgR * (1 - aa)
    rgbA[i * 3 + 1] = (a.pixels[i * 4 + 1] ?? 0) * aa + bgG * (1 - aa)
    rgbA[i * 3 + 2] = (a.pixels[i * 4 + 2] ?? 0) * aa + bgB * (1 - aa)
    rgbB[i * 3] = (b.pixels[i * 4] ?? 0) * ba + bgR * (1 - ba)
    rgbB[i * 3 + 1] = (b.pixels[i * 4 + 1] ?? 0) * ba + bgG * (1 - ba)
    rgbB[i * 3 + 2] = (b.pixels[i * 4 + 2] ?? 0) * ba + bgB * (1 - ba)
    if (!hid[i] && aa >= 0.96 && ba >= 0.96) opq[i] = 1
  }

  // Strictly interior opaque mask (2 px erosion from outer alpha or hidden boundaries)
  const gradA = new Float32Array(n)
  const gradB = new Float32Array(n)
  const interior = new Uint8Array(n)
  let interiorPx = 0
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x
      if (
        !opq[i] ||
        !opq[i - 1] ||
        !opq[i + 1] ||
        !opq[i - w] ||
        !opq[i + w] ||
        !opq[i - 2] ||
        !opq[i + 2] ||
        !opq[i - 2 * w] ||
        !opq[i + 2 * w]
      )
        continue
      interior[i] = 1
      interiorPx++
      gradA[i] = localGrad(rgbA, i, w)
      gradB[i] = localGrad(rgbB, i, w)
    }
  }

  // Unblurred ΔE00 fidelity: overall foreground + strictly non-edge flat interior
  // (excluding sharp internal boundaries like checkerboard edges where 0.2 px AA shift inflates pixel ΔE)
  let fgCount = 0
  let deSum = 0
  let bad10 = 0
  let intCount = 0
  let intDeSum = 0
  let intBad10 = 0
  const deStep = Math.max(1, Math.floor(Math.sqrt(n / 12000)))
  for (let y = 0; y < h; y += deStep) {
    for (let x = 0; x < w; x += deStep) {
      const i = y * w + x
      if (hid[i]) continue
      if ((a.pixels[i * 4 + 3] ?? 0) < 12 && (b.pixels[i * 4 + 3] ?? 0) < 12) continue
      fgCount++
      const de = ciede2000(
        srgbToLab(rgbA[i * 3] ?? 0, rgbA[i * 3 + 1] ?? 0, rgbA[i * 3 + 2] ?? 0),
        srgbToLab(rgbB[i * 3] ?? 0, rgbB[i * 3 + 1] ?? 0, rgbB[i * 3 + 2] ?? 0),
      )
      deSum += de
      if (de > 10) bad10++
      if (interior[i] && (gradA[i] ?? 0) < 14 && (gradB[i] ?? 0) < 14) {
        intCount++
        intDeSum += de
        if (de > 10) intBad10++
      }
    }
  }
  const meanDE = fgCount > 0 ? +(deSum / fgCount).toFixed(2) : 0
  const interiorDE = intCount > 0 ? +(intDeSum / intCount).toFixed(2) : meanDE
  const badPct10 = fgCount > 0 ? +((bad10 / fgCount) * 100).toFixed(1) : 0
  const intBadPct10 = intCount > 0 ? +((intBad10 / intCount) * 100).toFixed(1) : badPct10

  const spuriousMask = new Uint8Array(n)
  const missingMask = new Uint8Array(n)
  let spuriousPx = 0
  let origCrispPx = 0
  let missingPx = 0

  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x
      if (!interior[i]) continue
      const ga = gradA[i] ?? 0
      const gb = gradB[i] ?? 0

      // 1) Spurious step edge: sharp edge in rebuild (>= 12) where original is smooth (<= 4.5 in 3×3)
      if (gb >= 12) {
        let maxOrig = 0
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const g = gradA[(y + dy) * w + (x + dx)] ?? 0
            if (g > maxOrig) maxOrig = g
          }
        }
        if (maxOrig <= 4.5 && gb >= maxOrig * 2.5 + 7) {
          spuriousMask[i] = 1
          spuriousPx++
        }
      }

      // 2) Missing crisp edge: strong edge in original (>= 18) where rebuild is flat (<= 6 in 5×5)
      if (ga >= 18) {
        origCrispPx++
        let maxDrawn = 0
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const g = gradB[(y + dy) * w + (x + dx)] ?? 0
            if (g > maxDrawn) maxDrawn = g
          }
        }
        if (maxDrawn <= 6 && ga >= maxDrawn * 2.5 + 10) {
          missingMask[i] = 1
          missingPx++
        }
      }
    }
  }

  const spuriousMaxBlob = largestComponent(spuriousMask, w, h)
  const missingMaxBlob = largestComponent(missingMask, w, h)
  const missingShare = origCrispPx > 30 ? +(missingPx / origCrispPx).toFixed(3) : 0

  // 3) Low-frequency 16×16 block-averaged perceptual ΔE00 residual check for single full-canvas fills
  //    (rejects flattened 3D spheres like Mint while allowing smooth dark gradients like Burgundy)
  let tileP95Lab = 0
  let tileMaxLab = 0
  let tileOver4Share = 0
  if (isSingleFullBg && w >= 96 && h >= 96 && interiorPx >= n * 0.55) {
    const G = 16
    const bw = Math.floor(w / G)
    const bh = Math.floor(h / G)
    const tileDEs: number[] = []
    for (let gy = 0; gy < G; gy++) {
      for (let gx = 0; gx < G; gx++) {
        let or = 0
        let og = 0
        let ob = 0
        let rr = 0
        let rg = 0
        let rb = 0
        let cnt = 0
        for (let y = gy * bh; y < (gy + 1) * bh; y += 2) {
          for (let x = gx * bw; x < (gx + 1) * bw; x += 2) {
            const i = y * w + x
            if (!opq[i]) continue
            or += rgbA[i * 3] ?? 0
            og += rgbA[i * 3 + 1] ?? 0
            ob += rgbA[i * 3 + 2] ?? 0
            rr += rgbB[i * 3] ?? 0
            rg += rgbB[i * 3 + 1] ?? 0
            rb += rgbB[i * 3 + 2] ?? 0
            cnt++
          }
        }
        if (cnt < 6) continue
        const la = srgbToLab(or / cnt, og / cnt, ob / cnt)
        const lb = srgbToLab(rr / cnt, rg / cnt, rb / cnt)
        tileDEs.push(ciede2000(la, lb))
      }
    }
    if (tileDEs.length >= 32) {
      tileDEs.sort((u, v) => u - v)
      tileP95Lab = +(tileDEs[Math.floor(tileDEs.length * 0.95)] ?? 0).toFixed(2)
      tileMaxLab = +(tileDEs[tileDEs.length - 1] ?? 0).toFixed(2)
      tileOver4Share = +(tileDEs.filter((d) => d >= 4.0).length / tileDEs.length).toFixed(3)
    }
  }

  const isHairline = Math.min(orig.width, orig.height) <= 6
  // Thin strokes / wireframe icons / dense crisp grids have most foreground pixels on edges
  const isThinStroke =
    (Math.max(orig.width, orig.height) <= 140 && intCount < fgCount * 0.55) || intCount < fgCount * 0.4

  let reason: string | null = null
  if (!isHairline) {
    if (isThinStroke) {
      if (interiorDE > 5.0 && intCount >= 20) reason = `iconInteriorDE(${interiorDE})`
      else if (meanDE > 8.8) reason = `iconMeanDE(${meanDE})`
    } else {
      if (interiorDE > 3.8 || meanDE > 4.4) reason = `unblurredDE(all=${meanDE},int=${interiorDE})`
      else if (intBadPct10 > 6.5 || (intCount < 40 && badPct10 > 9.0))
        reason = `unblurredBad10(all=${badPct10}%,int=${intBadPct10}%)`
    }
  }
  if (!reason && (spuriousMaxBlob >= 20 || spuriousPx >= 55)) {
    reason = `spuriousEdge(blob=${spuriousMaxBlob},px=${spuriousPx})`
  }
  if (!reason && (missingMaxBlob >= 32 || (origCrispPx >= 60 && missingShare >= 0.35 && missingMaxBlob >= 16))) {
    reason = `missingEdge(blob=${missingMaxBlob},share=${(missingShare * 100).toFixed(0)}%)`
  }
  if (!reason && isSingleFullBg && tileP95Lab > 4.5 && tileMaxLab >= 7.6 && tileOver4Share >= 0.14) {
    reason = `shadedSurface(p95=${tileP95Lab},max=${tileMaxLab},over4=${(tileOver4Share * 100).toFixed(0)}%)`
  }

  return {
    ok: reason === null,
    reason,
    spuriousPx,
    spuriousMaxBlob,
    missingMaxBlob,
    missingShare,
    meanDE,
    interiorDE,
    badPct10,
    tileP95Lab,
  }
}

function largestComponent(mask: Uint8Array, w: number, h: number): number {
  const seen = new Uint8Array(w * h)
  const stack: number[] = []
  let best = 0
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue
    seen[s] = 1
    stack.push(s)
    let count = 0
    while (stack.length) {
      const i = stack.pop() ?? 0
      count++
      const x = i % w
      const y = (i - x) / w
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          const yy = y + dy
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
          const j = yy * w + xx
          if (mask[j] && !seen[j]) {
            seen[j] = 1
            stack.push(j)
          }
        }
      }
    }
    if (count > best) best = count
  }
  return best
}
