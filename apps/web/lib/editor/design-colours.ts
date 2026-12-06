// The colours and gradients a design uses: solid colours with per-layer counts, brand-kit matching
// and perceptual OKLab closeness for the Brand panel's "In this design" tab, plus the compact list
// for the Colour panel's "In this design" row.
import { type BrandColor, type BrandRole, brandRoleOf } from '@dazbee/schema'

import { hexOf } from '@/lib/colour.ts'

type PointShape = { x: number; y: number }
type Stop = { offset?: number; color?: string }
type Paint = {
  type: string
  color?: string
  stops?: readonly Stop[]
  angle?: number
  from?: PointShape
  to?: PointShape
}
type NodeShape = {
  parentId?: string | undefined
  lock?: { style?: boolean | undefined } | undefined
  props: object
}
type FrameShape = { fills?: readonly unknown[] | undefined }
type Shape = {
  frames: Record<string, FrameShape>
  nodes: Record<string, NodeShape>
}

export interface KitColourMatch {
  token: string
  name: string
  value: string
  hex: string
}

export interface CloseKitColour extends KitColourMatch {
  distance: number
}

export interface DesignColourUsage {
  hex: string
  layerCount: number
  kitColor: KitColourMatch | null
  closest: CloseKitColour | null
}

export interface DesignGradientUsage {
  key: string
  type: 'linear' | 'radial' | 'angular'
  css: string
  stops: string[]
  layerCount: number
}

/** How many fit the Colour panel's compact row, two lines in a panel. */
export const DESIGN_COLOURS_SHOWN = 14

/** Maximum OKLab distance for a colour to be flagged as "Close to <brand colour>". */
export const CLOSE_COLOUR_THRESHOLD = 0.09

const HEX_RE = /^#[0-9a-f]{6}/i

const toHex6 = (color: unknown): string | null =>
  typeof color === 'string' && HEX_RE.test(color) ? hexOf(color).toUpperCase() : null

export function designColours(design: Shape): string[] {
  const found = new Set<string>()
  const add = (color: unknown) => {
    const hex = toHex6(color)
    if (hex) found.add(hex)
  }
  const paints = (list: unknown) => {
    for (const paint of (list ?? []) as Paint[]) if (paint.type === 'solid') add(paint.color)
  }
  for (const frame of Object.values(design.frames)) paints(frame.fills)
  for (const node of Object.values(design.nodes)) {
    const props = node.props as {
      fills?: unknown
      strokes?: { paint: Paint }[]
      style?: { color?: unknown }
      runs?: { style?: { color?: unknown } }[]
      extrusion?: { color?: unknown }
    }
    paints(props.fills)
    for (const stroke of props.strokes ?? []) paints([stroke.paint])
    add(props.style?.color)
    for (const run of props.runs ?? []) add(run.style?.color)
    add(props.extrusion?.color)
  }
  return [...found].slice(0, DESIGN_COLOURS_SHOWN)
}

/** Converts an sRGB hex (#RRGGBB) to OKLab (L, a, b) for perceptual colour comparison. */
function hexToOklab(hex: string): [number, number, number] {
  const c = (i: number) => {
    const s = parseInt(hex.slice(i, i + 2), 16) / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const r = c(1)
  const g = c(3)
  const b = c(5)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

/** Perceptual distance in OKLab between two hex colours (0 = identical). */
export function oklabDistance(a: string, b: string): number {
  const [l1, a1, b1] = hexToOklab(hexOf(a))
  const [l2, a2, b2] = hexToOklab(hexOf(b))
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2)
}

function kitMatches(colors: readonly BrandColor[], roleNames: Partial<Record<BrandRole, string>>): KitColourMatch[] {
  return colors.map((c) => {
    const role = brandRoleOf('color', c.token)
    return {
      token: c.token,
      name: (role && roleNames[role]) || c.name,
      value: c.value,
      hex: hexOf(c.value).toUpperCase(),
    }
  })
}

/** The closest brand-kit colour within `CLOSE_COLOUR_THRESHOLD` (excluding exact matches), or null. */
export function closestKitColour(
  hex: string,
  kit: readonly KitColourMatch[],
  threshold = CLOSE_COLOUR_THRESHOLD,
): CloseKitColour | null {
  const target = hexOf(hex).toUpperCase()
  let best: CloseKitColour | null = null
  for (const entry of kit) {
    if (entry.hex === target) return null
    const distance = oklabDistance(target, entry.hex)
    if (distance <= threshold && (!best || distance < best.distance)) {
      best = { ...entry, distance }
    }
  }
  return best
}

function nodeHexes(node: NodeShape): Set<string> {
  const found = new Set<string>()
  const add = (color: unknown) => {
    const hex = toHex6(color)
    if (hex) found.add(hex)
  }
  const props = node.props as {
    fills?: readonly Paint[]
    strokes?: readonly { paint?: Paint }[]
    style?: { color?: unknown }
    runs?: readonly { style?: { color?: unknown } }[]
    extrusion?: { color?: unknown }
  }
  for (const paint of props.fills ?? []) if (paint?.type === 'solid') add(paint.color)
  for (const stroke of props.strokes ?? []) if (stroke?.paint?.type === 'solid') add(stroke.paint.color)
  add(props.style?.color)
  for (const run of props.runs ?? []) add(run.style?.color)
  add(props.extrusion?.color)
  return found
}

function frameHexes(frame: FrameShape): Set<string> {
  const found = new Set<string>()
  for (const paint of (frame.fills ?? []) as Paint[]) {
    if (paint?.type === 'solid') {
      const hex = toHex6(paint.color)
      if (hex) found.add(hex)
    }
  }
  return found
}

/**
 * Every solid colour used across the design's frames and layers, with how many layers/frames use
 * it, its exact brand-kit match (if any), and the closest kit colour when off-kit. Sorted by usage
 * count descending.
 */
export function designColourUsages(
  design: Shape,
  kitColors: readonly BrandColor[],
  roleNames: Partial<Record<BrandRole, string>> = {},
): DesignColourUsage[] {
  const counts = new Map<string, number>()
  const bump = (hexes: Set<string>) => {
    for (const hex of hexes) counts.set(hex, (counts.get(hex) ?? 0) + 1)
  }
  for (const frame of Object.values(design.frames)) bump(frameHexes(frame))
  for (const node of Object.values(design.nodes)) bump(nodeHexes(node))

  const kit = kitMatches(kitColors, roleNames)
  const byHex = new Map<string, KitColourMatch>()
  for (const entry of kit) if (!byHex.has(entry.hex)) byHex.set(entry.hex, entry)

  return [...counts.entries()]
    .map(([hex, layerCount]) => {
      const kitColor = byHex.get(hex) ?? null
      return {
        hex,
        layerCount,
        kitColor,
        closest: kitColor ? null : closestKitColour(hex, kit),
      }
    })
    .sort((a, b) => b.layerCount - a.layerCount || a.hex.localeCompare(b.hex))
}

function gradientFrom(paint: Paint): Omit<DesignGradientUsage, 'layerCount'> | null {
  if (paint.type !== 'linear' && paint.type !== 'radial' && paint.type !== 'angular') return null
  const rawStops = paint.stops ?? []
  const stops = rawStops.map((s) => toHex6(s.color)).filter((h): h is string => h !== null)
  if (stops.length < 2) return null
  const cssStops = rawStops
    .map((s, i) => {
      const hex = toHex6(s.color)
      if (!hex) return null
      const pct = Math.round((s.offset ?? i / Math.max(1, rawStops.length - 1)) * 100)
      return `${hex} ${pct}%`
    })
    .filter((s): s is string => s !== null)
    .join(', ')
  const linearAngle =
    paint.from && paint.to
      ? Math.round(
          ((Math.atan2(paint.to.y - paint.from.y, paint.to.x - paint.from.x) * 180) / Math.PI + 90 + 360) % 360,
        )
      : Math.round(paint.angle ?? 135)
  const angle = Math.round(paint.angle ?? 0)
  const css =
    paint.type === 'radial'
      ? `radial-gradient(circle, ${cssStops})`
      : paint.type === 'angular'
        ? `conic-gradient(from ${angle}deg, ${cssStops})`
        : `linear-gradient(${linearAngle}deg, ${cssStops})`
  return {
    key: `${paint.type}:${stops.join(',')}`,
    type: paint.type,
    css,
    stops,
  }
}

/** Gradients used across frames and layers, grouped by type + stops, sorted by usage count descending. */
export function designGradientUsages(design: Shape): DesignGradientUsage[] {
  const map = new Map<string, DesignGradientUsage>()
  const record = (paints: readonly Paint[]) => {
    const seen = new Set<string>()
    for (const paint of paints) {
      const grad = paint && gradientFrom(paint)
      if (!grad || seen.has(grad.key)) continue
      seen.add(grad.key)
      const prev = map.get(grad.key)
      if (prev) prev.layerCount += 1
      else map.set(grad.key, { ...grad, layerCount: 1 })
    }
  }
  for (const frame of Object.values(design.frames)) record((frame.fills ?? []) as Paint[])
  for (const node of Object.values(design.nodes)) {
    const props = node.props as { fills?: readonly Paint[]; strokes?: readonly { paint?: Paint }[] }
    const list: Paint[] = [...(props.fills ?? [])]
    for (const stroke of props.strokes ?? []) if (stroke?.paint) list.push(stroke.paint)
    record(list)
  }
  return [...map.values()].sort((a, b) => b.layerCount - a.layerCount || a.key.localeCompare(b.key))
}

function rootFrameOf(design: Shape, nodeId: string): string | null {
  let cursor: string | undefined = nodeId
  const seen = new Set<string>()
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor)
    if (cursor in design.frames) return cursor
    cursor = design.nodes[cursor]?.parentId
  }
  return null
}

/**
 * Counts how many unlocked layers and frames `design.swapColours` would change for `fromHex`,
 * optionally scoped to `frameIds`.
 */
export function countSwapImpact(design: Shape, fromHex: string, frameIds?: readonly string[]): number {
  const target = hexOf(fromHex).toUpperCase()
  const scope = frameIds ? new Set(frameIds) : null
  let count = 0
  for (const [id, frame] of Object.entries(design.frames)) {
    if (scope && !scope.has(id)) continue
    if (frameHexes(frame).has(target)) count += 1
  }
  for (const [id, node] of Object.entries(design.nodes)) {
    if (node.lock?.style) continue
    if (scope) {
      const fid = rootFrameOf(design, id)
      if (!fid || !scope.has(fid)) continue
    }
    if (nodeHexes(node).has(target)) count += 1
  }
  return count
}
