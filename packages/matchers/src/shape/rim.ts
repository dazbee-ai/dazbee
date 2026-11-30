// Rim unmixing (`Around.behind`), occlusion mask inpainting (`Around.hidden`), and alpha coverage threshold.

import type { Pixels } from '@dazbee/renderer'
import { type Piece, readImageHeader, type Rgb } from '@dazbee/schema'

import type { FloatPicture } from './parts/float-picture.ts'

/** Alpha threshold at half the piece's top 0.5% coverage level, clamped to [0.08, 0.5]. */
export function coverageCut(
  { width, height, data }: FloatPicture,
  hidden?: Uint8Array,
): { cut: number; covered: number; maxAlpha: number } {
  const n = width * height
  const counts = new Int32Array(257)
  let visible = 0
  let maxAlpha = 0
  for (let i = 0; i < n; i++) {
    if (hidden?.[i]) continue
    const a = data[i * 4 + 3] ?? 0
    if (a > maxAlpha) maxAlpha = a
    const level = Math.round(a * 256)
    counts[level] = (counts[level] ?? 0) + 1
    visible++
  }
  let above = 0
  let top = 256
  for (; top > 0; top--) {
    above += counts[top] ?? 0
    if (above >= visible * 0.005) break
  }
  const cut = Math.max(0.08, Math.min(0.5, (0.5 * top) / 256))
  let covered = 0
  for (let i = 0; i < n; i++) {
    if (!hidden?.[i] && (data[i * 4 + 3] ?? 0) >= cut) covered++
  }
  return { cut, covered, maxAlpha }
}

/**
 * Unmixes 1 px opaque/near-opaque outer edge pixels whose colour lies cleanly on the line between the frame
 * colour `behind` and an adjacent solid interior pixel, converting baked ground-bleed rims back into clean
 * alpha edges without disturbing normal sub-pixel anti-aliased edges.
 */
export function unmixBehindRim(
  worked: FloatPicture,
  behind: Rgb,
  cut: number,
  hidden?: Uint8Array,
): { picture: FloatPicture; rim: boolean } {
  const { width, height, data } = worked
  const [br, bg, bb] = behind
  const out = new Float32Array(data)
  let rimCount = 0

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (hidden?.[i]) continue
      const a = data[i * 4 + 3] ?? 0
      if (a < Math.max(0.85, cut)) continue

      let touchesClear = x === 0 || y === 0 || x === width - 1 || y === height - 1
      if (!touchesClear) {
        for (const [dx, dy] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ] as const) {
          const j = (y + dy) * width + (x + dx)
          if ((data[j * 4 + 3] ?? 0) < cut * 0.5) {
            touchesClear = true
            break
          }
        }
      }
      if (!touchesClear) continue

      let fr = 0
      let fg = 0
      let fb = 0
      let fn = 0
      for (const [dx, dy] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
        [-2, 0],
        [2, 0],
        [0, -2],
        [0, 2],
      ] as const) {
        const xx = x + dx
        const yy = y + dy
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue
        const j = yy * width + xx
        if (hidden?.[j] || (data[j * 4 + 3] ?? 0) < 0.92) continue
        const solidNbrs =
          (xx > 0 && (data[(j - 1) * 4 + 3] ?? 0) >= 0.92 ? 1 : 0) +
          (xx + 1 < width && (data[(j + 1) * 4 + 3] ?? 0) >= 0.92 ? 1 : 0) +
          (yy > 0 && (data[(j - width) * 4 + 3] ?? 0) >= 0.92 ? 1 : 0) +
          (yy + 1 < height && (data[(j + width) * 4 + 3] ?? 0) >= 0.92 ? 1 : 0)
        if (solidNbrs < 3) continue
        fr += data[j * 4] ?? 0
        fg += data[j * 4 + 1] ?? 0
        fb += data[j * 4 + 2] ?? 0
        fn++
      }
      if (fn === 0) continue
      fr /= fn
      fg /= fn
      fb /= fn

      const dr = fr - br
      const dg = fg - bg
      const db = fb - bb
      const len2 = dr * dr + dg * dg + db * db
      if (len2 < 900) continue

      const r = data[i * 4] ?? 0
      const g = data[i * 4 + 1] ?? 0
      const b = data[i * 4 + 2] ?? 0
      const t = ((r - br) * dr + (g - bg) * dg + (b - bb) * db) / len2
      if (t < -0.04 || t > 0.92) continue

      const perp = Math.hypot(r - (br + t * dr), g - (bg + t * dg), b - (bb + t * db))
      if (perp > 14) continue

      out[i * 4] = fr
      out[i * 4 + 1] = fg
      out[i * 4 + 2] = fb
      out[i * 4 + 3] = Math.max(0, Math.min(1, a * t))
      rimCount++
    }
  }

  return rimCount >= 16 ? { picture: { width, height, data: out }, rim: true } : { picture: worked, rim: false }
}

/**
 * Fills `hidden` pixels in a binary mask from their nearest visible pixels via 4-neighbor BFS,
 * so a hidden badge or block sitting inside a panel leaves the panel's silhouette intact.
 */
export function inpaintHiddenMask(
  mask: Uint8Array,
  hidden: Uint8Array | undefined,
  width: number,
  height: number,
): Uint8Array {
  if (!hidden) return mask
  const n = width * height
  let anyHidden = false
  for (let i = 0; i < n; i++) {
    if (hidden[i]) {
      anyHidden = true
      break
    }
  }
  if (!anyHidden) return mask

  const out = new Uint8Array(mask)
  const visited = new Uint8Array(n)
  const queue = new Int32Array(n)
  let head = 0
  let tail = 0
  for (let i = 0; i < n; i++) {
    if (!hidden[i]) {
      visited[i] = 1
      queue[tail++] = i
    }
  }
  while (head < tail) {
    const i = queue[head++] ?? 0
    const val = out[i] ?? 0
    const x = i % width
    const y = (i - x) / width
    if (x > 0 && !visited[i - 1]) {
      visited[i - 1] = 1
      out[i - 1] = val
      queue[tail++] = i - 1
    }
    if (x + 1 < width && !visited[i + 1]) {
      visited[i + 1] = 1
      out[i + 1] = val
      queue[tail++] = i + 1
    }
    if (y > 0 && !visited[i - width]) {
      visited[i - width] = 1
      out[i - width] = val
      queue[tail++] = i - width
    }
    if (y + 1 < height && !visited[i + width]) {
      visited[i + width] = 1
      out[i + width] = val
      queue[tail++] = i + width
    }
  }
  return out
}

/** Decodes a piece's occluded-pixel bitmask out of the frame's base64 `hidden` mask. */
export function hiddenOf(hidden: string, picture: string, rect: Piece['rect'], piece: Pixels): Uint8Array | undefined {
  const size = readImageHeader(Uint8Array.from(atob(picture.slice(0, 44)), (char) => char.charCodeAt(0)))
  const bits = Uint8Array.from(atob(hidden), (char) => char.charCodeAt(0))
  if (!size || bits.length !== Math.ceil((size.width * size.height) / 8)) return undefined
  const x0 = Math.min(size.width - 1, Math.floor(rect.x))
  const y0 = Math.min(size.height - 1, Math.floor(rect.y))
  const out = new Uint8Array(piece.width * piece.height)
  for (let y = 0; y < piece.height; y++)
    for (let x = 0; x < piece.width; x++) {
      const at = (y0 + y) * size.width + x0 + x
      out[y * piece.width + x] = ((bits[at >> 3] ?? 0) >> (7 - (at & 7))) & 1
    }
  return out
}

/** Resamples a binary `hidden` mask from `from` dimensions to `to` dimensions. */
export function hiddenAt(
  hidden: Uint8Array | undefined,
  from: { width: number; height: number },
  to: { width: number; height: number },
): Uint8Array | undefined {
  if (!hidden || !hidden.includes(0)) return undefined
  if (to.width === from.width && to.height === from.height) return hidden
  const out = new Uint8Array(to.width * to.height)
  for (let y = 0; y < to.height; y++) {
    const sy = Math.min(from.height - 1, Math.floor(((y + 0.5) * from.height) / to.height))
    for (let x = 0; x < to.width; x++) {
      out[y * to.width + x] =
        hidden[sy * from.width + Math.min(from.width - 1, Math.floor(((x + 0.5) * from.width) / to.width))] ?? 0
    }
  }
  return out
}
