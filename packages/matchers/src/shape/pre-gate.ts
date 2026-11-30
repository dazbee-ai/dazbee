// Fast (<5 ms) photo, textured-cutout, and multi-light shaded-art pre-gate.
// Uses 5-bit RGB color-cube occupancy, minimum directional 2nd derivative (zero on flat fills,
// zero on linear gradients, near-zero along crisp edges, high on 2D photographic texture/noise),
// and shrink-loss busy-share checking before any heavy contour or judge work runs.

import type { Pixels } from '@dazbee/renderer'

import { shrunk } from '../looks-same/rule.ts'
import { busyShare, SHRINK_LOSS, shrunkWithLoss } from './shrink-loss.ts'

export const PRE_GATE = {
  /** Max side of the proxy image inspected for RGB occupancy and micro-texture curvature. */
  proxySide: 160,
  /** Minimum opaque alpha (0-255) counted as foreground interior. */
  opaqueAlpha: 220,
  /** 5-bit RGB bin count alone above which a piece is photographic or richly shaded multi-light art. */
  maxBins: 650,
  /** Moderate bin count paired with interior 2D curvature rejects textured photos and shaded cutouts. */
  photoBins: 420,
  photoCurvature: 0.8,
  /** Cutout texture thresholds (smaller textured product/foliage cutouts). */
  cutoutBins: 220,
  cutoutTexShare: 0.25,
  cutoutStrongTexShare: 0.15,
  /** Work-pixel threshold above which shrink-loss pattern checking runs. */
  shrinkPixels: 512 * 512,
} as const

export interface PreGateResult {
  rejected: boolean
  reason: string | null
  bins: number
  texShare: number
  strongTexShare: number
  meanMinCurv: number
}

/**
 * Fast fail-safe gate that rejects photographs, noisy/halftone patterns, shaded cutouts, and
 * complex multi-light art before vector fitting begins. Masked `hidden` pixels are ignored.
 */
export function preGate(piece: Pixels, hidden?: Uint8Array): PreGateResult {
  const maxDim = Math.max(piece.width, piece.height)
  const scale = Math.min(1, PRE_GATE.proxySide / maxDim)
  const w = Math.max(1, Math.round(piece.width * scale))
  const h = Math.max(1, Math.round(piece.height * scale))
  const proxy = scale < 1 ? shrunk(piece, w, h) : piece
  const data = proxy.pixels

  const hiddenAtProxy = (x: number, y: number): boolean => {
    if (!hidden) return false
    const sx = Math.min(piece.width - 1, Math.floor(((x + 0.5) * piece.width) / w))
    const sy = Math.min(piece.height - 1, Math.floor(((y + 0.5) * piece.height) / h))
    return (hidden[sy * piece.width + sx] ?? 0) !== 0
  }

  const bins = new Set<number>()
  let interior = 0
  let curvTex = 0
  let strongCurv = 0
  let sumMinCurv = 0

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (hiddenAtProxy(x, y)) continue
      const i = (y * w + x) * 4
      if ((data[i + 3] ?? 0) < PRE_GATE.opaqueAlpha) continue
      bins.add((((data[i] ?? 0) >> 3) << 10) | (((data[i + 1] ?? 0) >> 3) << 5) | ((data[i + 2] ?? 0) >> 3))
      if (x <= 0 || y <= 0 || x >= w - 1 || y >= h - 1) continue

      let allOpaque = true
      for (let dy = -1; dy <= 1 && allOpaque; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (hiddenAtProxy(x + dx, y + dy) || (data[((y + dy) * w + (x + dx)) * 4 + 3] ?? 0) < PRE_GATE.opaqueAlpha) {
            allOpaque = false
            break
          }
        }
      }
      if (!allOpaque) continue
      interior++

      const dirs = [
        [-1, 0, 1, 0],
        [0, -1, 0, 1],
        [-1, -1, 1, 1],
        [-1, 1, 1, -1],
      ] as const
      let minCurv = Infinity
      for (const [dx1, dy1, dx2, dy2] of dirs) {
        const i1 = ((y + dy1) * w + (x + dx1)) * 4
        const i2 = ((y + dy2) * w + (x + dx2)) * 4
        const c =
          (Math.abs((data[i] ?? 0) - 0.5 * ((data[i1] ?? 0) + (data[i2] ?? 0))) +
            Math.abs((data[i + 1] ?? 0) - 0.5 * ((data[i1 + 1] ?? 0) + (data[i2 + 1] ?? 0))) +
            Math.abs((data[i + 2] ?? 0) - 0.5 * ((data[i1 + 2] ?? 0) + (data[i2 + 2] ?? 0)))) /
          3
        if (c < minCurv) minCurv = c
      }
      sumMinCurv += minCurv
      if (minCurv >= 3.0) curvTex++
      if (minCurv >= 6.0) strongCurv++
    }
  }

  const texShare = interior > 0 ? curvTex / interior : 0
  const strongTexShare = interior > 0 ? strongCurv / interior : 0
  const meanMinCurv = interior > 0 ? sumMinCurv / interior : 0

  let reason: string | null = null
  if (bins.size >= PRE_GATE.maxBins) reason = `bins(${bins.size})`
  else if (bins.size >= PRE_GATE.photoBins && meanMinCurv >= PRE_GATE.photoCurvature)
    reason = `photoTex(bins=${bins.size},curv=${meanMinCurv.toFixed(2)})`
  else if (
    bins.size >= PRE_GATE.cutoutBins &&
    texShare >= PRE_GATE.cutoutTexShare &&
    strongTexShare >= PRE_GATE.cutoutStrongTexShare
  )
    reason = `cutoutTex(bins=${bins.size},tex=${texShare.toFixed(2)})`

  if (!reason && piece.width * piece.height > PRE_GATE.shrinkPixels) {
    const cut = Math.sqrt(PRE_GATE.shrinkPixels / (piece.width * piece.height))
    const sw = Math.max(1, Math.round(piece.width * cut))
    const sh = Math.max(1, Math.round(piece.height * cut))
    const lossy = shrunkWithLoss(piece, sw, sh)
    let hiddenCut: Uint8Array | undefined
    if (hidden) {
      hiddenCut = new Uint8Array(sw * sh)
      for (let y = 0; y < sh; y++) {
        const sy = Math.min(piece.height - 1, Math.floor(((y + 0.5) * piece.height) / sh))
        for (let x = 0; x < sw; x++) {
          const sx = Math.min(piece.width - 1, Math.floor(((x + 0.5) * piece.width) / sw))
          hiddenCut[y * sw + x] = hidden[sy * piece.width + sx] ?? 0
        }
      }
    }
    if (busyShare(lossy.shrunk, lossy.spread, hiddenCut) > SHRINK_LOSS.mostBusy) {
      reason = 'shrinkBusy'
    }
  }

  return {
    rejected: reason !== null,
    reason,
    bins: bins.size,
    texShare: +texShare.toFixed(3),
    strongTexShare: +strongTexShare.toFixed(3),
    meanMinCurv: +meanMinCurv.toFixed(2),
  }
}
