// Numbers as SVG attributes write them: lengths with their units, lists of numbers, fractions held
// between 0 and 1, and the size an <svg> element gives its drawing.

const UNITS: Record<string, number> = {
  px: 1,
  pt: 4 / 3,
  pc: 16,
  mm: 96 / 25.4,
  cm: 96 / 2.54,
  in: 96,
  em: 16,
  rem: 16,
  ex: 8,
}

/** A length in pixels; a percentage is of `whole`. */
export function length(raw: string | undefined, whole = 0, fallback = 0): number {
  const match = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z%]*)\s*$/i.exec(raw ?? '')
  if (!match) return fallback
  const n = Number.parseFloat(match[1] ?? '')
  const unit = (match[2] ?? '').toLowerCase()
  if (unit === '%') return (n / 100) * whole
  return n * (UNITS[unit || 'px'] ?? 1)
}
export const numbers = (raw: string | undefined) =>
  (raw ?? '').match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi)?.map(Number) ?? []

export const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1)

/**
 * The size an `<svg>` element gives its drawing: its width and height, a percentage taking its viewBox's whole,
 * else its viewBox's, else 300 × 150 as a browser draws it; and its viewBox's size, 0 when it has none.
 */
export function rootSize(attrs: Readonly<Record<string, string>>) {
  const [, , vbWidth = 0, vbHeight = 0] = numbers(attrs.viewBox)
  let width = length(attrs.width, vbWidth, vbWidth || 300)
  let height = length(attrs.height, vbHeight, vbHeight || 150)
  if (attrs.width?.trim().endsWith('%')) width = vbWidth || 300
  if (attrs.height?.trim().endsWith('%')) height = vbHeight || 150
  return { width, height, vbWidth, vbHeight }
}
