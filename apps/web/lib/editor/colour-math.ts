// Colour conversions (Hex, RGB, HSL, HSV) and WCAG 2.1 contrast ratio helpers for the editor's
// floating colour picker.
import { hexOf } from '@/lib/colour.ts'

export interface Rgb {
  r: number
  g: number
  b: number
}

export interface Hsv {
  /** Hue in [0, 360). */
  h: number
  /** Saturation in [0, 1]. */
  s: number
  /** Value (brightness) in [0, 1]. */
  v: number
}

export interface Hsl {
  /** Hue in [0, 360). */
  h: number
  /** Saturation in [0, 100]. */
  s: number
  /** Lightness in [0, 100]. */
  l: number
}

export interface ContrastCheck {
  fgName: string
  fgHex: string
  ratio: number
  level: 'good' | 'ok' | 'poor'
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

/** Parses `#RRGGBB` or `#RRGGBBAA` into 0..255 RGB channels. */
export function hexToRgb(hex: string): Rgb {
  const clean = hexOf(hex).replace(/^#/, '')
  const r = Number.parseInt(clean.slice(0, 2) || '00', 16)
  const g = Number.parseInt(clean.slice(2, 4) || '00', 16)
  const b = Number.parseInt(clean.slice(4, 6) || '00', 16)
  return { r: Number.isFinite(r) ? r : 0, g: Number.isFinite(g) ? g : 0, b: Number.isFinite(b) ? b : 0 }
}

/** Formats 0..255 RGB channels into uppercase `#RRGGBB`. */
export function rgbToHex({ r, g, b }: Rgb): string {
  const byte = (n: number) =>
    Math.round(clamp(n, 0, 255))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase()
  return `#${byte(r)}${byte(g)}${byte(b)}`
}

/** Converts `#RRGGBB` (or `#RRGGBBAA`) to HSV. */
export function hexToHsv(hex: string): Hsv {
  const { r, g, b } = hexToRgb(hex)
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const d = max - min
  let h = 0
  if (d > 0) {
    if (max === rn) h = ((gn - bn) / d) % 6
    else if (max === gn) h = (bn - rn) / d + 2
    else h = (rn - gn) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  const s = max === 0 ? 0 : d / max
  return { h, s, v: max }
}

/** Converts HSV (`h` in [0, 360], `s`/`v` in [0, 1]) to uppercase `#RRGGBB`. */
export function hsvToHex({ h, s, v }: Hsv): string {
  const hh = ((h % 360) + 360) % 360
  const ss = clamp(s, 0, 1)
  const vv = clamp(v, 0, 1)
  const c = vv * ss
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1))
  const m = vv - c
  let r = 0
  let g = 0
  let b = 0
  if (hh < 60) [r, g, b] = [c, x, 0]
  else if (hh < 120) [r, g, b] = [x, c, 0]
  else if (hh < 180) [r, g, b] = [0, c, x]
  else if (hh < 240) [r, g, b] = [0, x, c]
  else if (hh < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return rgbToHex({ r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 })
}

/** Converts `#RRGGBB` (or `#RRGGBBAA`) to integer HSL (`h` 0..359, `s`/`l` 0..100). */
export function hexToHsl(hex: string): Hsl {
  const { r, g, b } = hexToRgb(hex)
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  const d = max - min
  let h = 0
  let s = 0
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1))
    if (max === rn) h = ((gn - bn) / d) % 6
    else if (max === gn) h = (bn - rn) / d + 2
    else h = (rn - gn) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h: Math.round(h) % 360, s: Math.round(s * 100), l: Math.round(l * 100) }
}

/** Converts HSL (`h` 0..360, `s`/`l` 0..100) to uppercase `#RRGGBB`. */
export function hslToHex({ h, s, l }: Hsl): string {
  const hh = ((h % 360) + 360) % 360
  const ss = clamp(s, 0, 100) / 100
  const ll = clamp(l, 0, 100) / 100
  const c = (1 - Math.abs(2 * ll - 1)) * ss
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1))
  const m = ll - c / 2
  let r = 0
  let g = 0
  let b = 0
  if (hh < 60) [r, g, b] = [c, x, 0]
  else if (hh < 120) [r, g, b] = [x, c, 0]
  else if (hh < 180) [r, g, b] = [0, c, x]
  else if (hh < 240) [r, g, b] = [0, x, c]
  else if (hh < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return rgbToHex({ r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 })
}

/** Parses `r, g, b` or `rgb(r, g, b)` into `#RRGGBB`, or null when invalid. */
export function parseRgbInput(text: string): string | null {
  const match = text.trim().match(/^(?:rgb\s*\(\s*)?(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*\)?$/i)
  if (!match) return null
  const r = Number(match[1])
  const g = Number(match[2])
  const b = Number(match[3])
  if (r > 255 || g > 255 || b > 255) return null
  return rgbToHex({ r, g, b })
}

/** Parses `h, s%, l%` or `hsl(h, s%, l%)` into `#RRGGBB`, or null when invalid. */
export function parseHslInput(text: string): string | null {
  const match = text.trim().match(/^(?:hsl\s*\(\s*)?(\d{1,3})°?\s*[,\s]\s*(\d{1,3})%?\s*[,\s]\s*(\d{1,3})%?\s*\)?$/i)
  if (!match) return null
  const h = Number(match[1])
  const s = Number(match[2])
  const l = Number(match[3])
  if (h > 360 || s > 100 || l > 100) return null
  return hslToHex({ h, s, l })
}

/** WCAG 2.1 relative luminance in [0, 1]. */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex)
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** WCAG 2.1 contrast ratio between two colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const hi = Math.max(la, lb)
  const lo = Math.min(la, lb)
  return (hi + 0.05) / (lo + 0.05)
}

/**
 * Picks the highest-contrast text colour against `bgHex` from the brand kit's colours (falling back
 * to white/ink when the kit has none) and rates its WCAG contrast level.
 */
export function bestTextContrast(
  bgHex: string,
  kitColors: readonly { name: string; value: string }[],
  fallbackNames: { white: string; dark: string },
): ContrastCheck {
  const pool =
    kitColors.length > 0
      ? kitColors.map((c) => ({ name: c.name, hex: hexOf(c.value).toUpperCase() }))
      : [
          { name: fallbackNames.dark, hex: '#1B1E1C' },
          { name: fallbackNames.white, hex: '#FFFFFF' },
        ]
  let best = pool[0] ?? { name: fallbackNames.dark, hex: '#1B1E1C' }
  let bestRatio = contrastRatio(best.hex, bgHex)
  for (const candidate of pool.slice(1)) {
    const ratio = contrastRatio(candidate.hex, bgHex)
    if (ratio > bestRatio) {
      best = candidate
      bestRatio = ratio
    }
  }
  const rounded = Math.round(bestRatio * 10) / 10
  const level = bestRatio >= 4.5 ? 'good' : bestRatio >= 3 ? 'ok' : 'poor'
  return { fgName: best.name, fgHex: best.hex, ratio: rounded, level }
}
