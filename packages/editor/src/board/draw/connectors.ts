// The Board's connectors, drawn as anti-aliased triangle meshes (`connectorMeshes`) batched by style,
// each in its colour with its arrowheads, and its label in a pill at its middle.
import type { Canvas, CanvasKit, Color, Paint } from '@dazbee/canvaskit'
import { intersects } from '@dazbee/doc'
import type { BoardColour, BoardConnector, Rect } from '@dazbee/schema'

import { type ConnectorEnds, connectorMeshes } from '../../canvas/connector-mesh.ts'
import { type ConnectorCurve, connectorCurve, curveUntil } from '../../canvas/connectors.ts'
import type { GestureMode } from '../board-gestures.ts'
import { connectorMiddle, type PageItems } from '../board-layout.ts'
import { clamp01, easeInOutCubic } from '../board-motion.ts'
import { hexColour } from '../board-text.ts'
import { type DrawKit, screenRect } from './kit.ts'

/** A connector's line colour in each Board colour, as `#RRGGBB`; left out, the theme's connector colour. */
export const CONNECTOR_INKS: Readonly<Record<BoardColour, string>> = {
  yellow: '#D99A00',
  pink: '#D9487A',
  green: '#2E9E5B',
  blue: '#3355FF',
  purple: '#7A4BD8',
  grey: '#3A403C',
}
/** A label's text size, its pill's inset across and down, and its corner, in screen pixels. */
const LABEL_SIZE = 12
const LABEL_PAD_X = 8
const LABEL_PAD_Y = 2
const LABEL_RADIUS = 6
/** The widest a label's words run, in screen pixels, before they are cut with "…". */
const LABEL_MOST_WIDTH = 220
/** Margin around the screen viewport for pre-culling connectors before curve routing (covers bends, arrows and labels). */
const ENDPOINT_CULL_MARGIN = 140
/** Margin around a curve's control hull to account for stroke width and arrowheads. */
const CURVE_STROKE_MARGIN = 16

/** A style batch of connector curves sharing one colour and stroke width. */
interface CurveBatch {
  colour: Color
  width: number
  curves: ConnectorCurve[]
  ends: ConnectorEnds[]
}

/** A visible connector label returned by `drawBoardConnectors` so it can be painted above cards (#493). */
export interface DrawnConnectorLabel {
  curve: ConnectorCurve
  label: string
  picked: boolean
  alpha: number
}

const parsedInks = new WeakMap<CanvasKit, Partial<Record<BoardColour, Color>>>()

/**
 * Draws the page's visible connectors on screen, batched by colour and stroke width with their
 * arrowheads and labels, the picked ones in the accent colour and thicker, and the connector being
 * drawn from an item to the pointer.
 */
export function drawBoardConnectors(
  kit: DrawKit,
  vertexPaint: Paint,
  page: PageItems,
  worldBoxes: ReadonlyMap<string, Rect>,
  picked: ReadonlySet<string>,
  gesture: GestureMode,
  dpr: number,
) {
  const { ck, c, camera, viewport, colours, motion } = kit
  const screen: Rect = { x: 0, y: 0, width: viewport.width, height: viewport.height }
  const preCull: Rect = {
    x: -ENDPOINT_CULL_MARGIN,
    y: -ENDPOINT_CULL_MARGIN,
    width: viewport.width + ENDPOINT_CULL_MARGIN * 2,
    height: viewport.height + ENDPOINT_CULL_MARGIN * 2,
  }
  const labelMarginX = LABEL_MOST_WIDTH / 2 + LABEL_PAD_X + 4
  const labelMarginY = 24
  const batches = new Map<string, CurveBatch>()
  const labels: DrawnConnectorLabel[] = []
  const picSection = new Map<string, string | undefined>()
  for (const [id, pic] of page.pictures) picSection.set(id, pic.sectionId)
  const sectionIds = new Set(page.sections.map(([id]) => id))
  const sectionOf = (id: string) => picSection.get(id) ?? id

  for (const [id, conn] of page.connectors) {
    const a = worldBoxes.get(conn.from)
    const b = worldBoxes.get(conn.to)
    if (!a || !b) continue
    const progress = motion?.connectorProgress(id) ?? 1
    if (progress <= 0) continue
    const sa = screenRect(camera, a)
    const sb = screenRect(camera, b)
    if (!intersects(unionRect(sa, sb), preCull)) continue
    const fromSecId = picSection.get(conn.from)
    const parentSecWorld =
      fromSecId && sectionIds.has(conn.to) && fromSecId !== conn.to ? worldBoxes.get(fromSecId) : undefined
    const parentSecScreen = parentSecWorld ? screenRect(camera, parentSecWorld) : null
    const branchSegments =
      parentSecScreen && sb.x >= parentSecScreen.x + parentSecScreen.width
        ? treeBranchSegments(sa, parentSecScreen, sb, camera.zoom)
        : null
    const fullSegments = branchSegments ?? [connectorCurve(sa, sb)]
    const labelCurve = fullSegments[fullSegments.length - 1] ?? connectorCurve(sa, sb)
    const isPicked = picked.has(id)
    const isHighlighted = Boolean(motion && motion.highlightId === sectionOf(conn.to) && motion.highlightAmount > 0.01)
    const active = isPicked || isHighlighted
    const reduced = motion?.reducedMotion ?? false
    const dim = active ? 1 : Math.min(motion?.dimOf(sectionOf(conn.from)) ?? 1, motion?.dimOf(sectionOf(conn.to)) ?? 1)
    const strokeAlpha = reduced ? dim * progress : dim
    const drawnSegments =
      !reduced && progress < 1 ? sliceSegments(fullSegments, easeInOutCubic(progress)) : fullSegments
    const showEndArrow = conn.endArrow !== false && (reduced || progress >= 0.98)

    if (fullSegments.some((seg) => intersects(curveBounds(seg, CURVE_STROKE_MARGIN), screen))) {
      const width = isPicked ? 2.25 : isHighlighted ? 2 : 1.5
      const colourKey = active ? 'picked' : (conn.colour ?? 'default')
      const alphaBucket = Math.round(strokeAlpha * 100)
      const key = `${colourKey}:${width}:${alphaBucket}`
      let batch = batches.get(key)
      if (!batch) {
        const base = active ? colours.accent : connectorColour(ck, conn, colours.connector)
        const tinted = Float32Array.of(base[0] ?? 0, base[1] ?? 0, base[2] ?? 0, (base[3] ?? 1) * strokeAlpha)
        batch = {
          colour: tinted,
          width,
          curves: [],
          ends: [],
        }
        batches.set(key, batch)
      }
      drawnSegments.forEach((seg, idx) => {
        batch.curves.push(seg)
        batch.ends.push({
          start: idx === 0 && conn.startArrow === true,
          end: idx === drawnSegments.length - 1 && showEndArrow,
        })
      })
    }
    if (conn.label) {
      const labelAlpha = reduced ? dim * progress : dim * clamp01((progress - 0.5) * 2)
      const middle = connectorMiddle(labelCurve)
      if (
        labelAlpha > 0.01 &&
        middle.x >= -labelMarginX &&
        middle.x <= viewport.width + labelMarginX &&
        middle.y >= -labelMarginY &&
        middle.y <= viewport.height + labelMarginY
      ) {
        labels.push({ curve: labelCurve, label: conn.label, picked: active, alpha: labelAlpha })
      }
    }
  }

  for (const batch of batches.values()) {
    drawCurves(ck, c, vertexPaint, batch.curves, batch.colour, batch.width, dpr, batch.ends)
  }

  if (gesture.kind === 'connect') {
    const fromRect = worldBoxes.get(gesture.fromId)
    if (fromRect) {
      const cursorBox: Rect = { x: gesture.currentScreen.x - 4, y: gesture.currentScreen.y - 4, width: 8, height: 8 }
      const curve = connectorCurve(screenRect(camera, fromRect), cursorBox)
      drawCurves(ck, c, vertexPaint, [curve], colours.accent, 2, dpr)
    }
  }
  return labels
}

/** Paints connector label pills above cards so narrow gutters at low zoom never clip pill text (#493). */
export function drawConnectorLabels(kit: DrawKit, labels: readonly DrawnConnectorLabel[]) {
  for (const item of labels) drawLabel(kit, item.curve, item.label, item.picked, item.alpha)
}

/** A connector's line colour: its own (cached per CanvasKit instance), or the theme's. */
function connectorColour(ck: CanvasKit, conn: BoardConnector, theme: Color): Color {
  if (!conn.colour) return theme
  let map = parsedInks.get(ck)
  if (!map) {
    map = {}
    parsedInks.set(ck, map)
  }
  let parsed = map[conn.colour]
  if (!parsed) {
    parsed = ck.parseColorString(CONNECTOR_INKS[conn.colour])
    map[conn.colour] = parsed
  }
  return parsed
}

/** Axis-aligned union of two rects. */
function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  const maxX = Math.max(a.x + a.width, b.x + b.width)
  const maxY = Math.max(a.y + a.height, b.y + b.height)
  return { x, y, width: maxX - x, height: maxY - y }
}

/** Axis-aligned hull of a cubic curve's four points, expanded by `margin` on every side. */
function curveBounds({ from, c1, c2, to }: ConnectorCurve, margin: number): Rect {
  const minX = Math.min(from.x, c1.x, c2.x, to.x) - margin
  const minY = Math.min(from.y, c1.y, c2.y, to.y) - margin
  const maxX = Math.max(from.x, c1.x, c2.x, to.x) + margin
  const maxY = Math.max(from.y, c1.y, c2.y, to.y) + margin
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/** Draws a connector's label in a pill at its middle, edged in the accent colour while it is picked or highlighted. */
function drawLabel(kit: DrawKit, curve: ConnectorCurve, label: string, picked: boolean, alpha: number) {
  const { ck, c, fill, stroke, colours, text } = kit
  const baseInk = hexColour(picked ? colours.accentText : colours.text)
  const hexAlpha = Math.round(clamp01(alpha) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase()
  const ink = `${baseInk.slice(0, 7)}${hexAlpha}`
  const words = { text: label, size: LABEL_SIZE, colour: ink }
  const natural = text.layout(words)
  const laid =
    natural && natural.width > LABEL_MOST_WIDTH ? text.layout({ ...words, width: LABEL_MOST_WIDTH, lines: 1 }) : natural
  if (!laid) return
  const middle = connectorMiddle(curve)
  const width = laid.width + LABEL_PAD_X * 2
  const height = laid.height + LABEL_PAD_Y * 2
  const box = ck.XYWHRect(middle.x - width / 2, middle.y - height / 2, width, height)
  const rr = ck.RRectXY(box, LABEL_RADIUS, LABEL_RADIUS)
  fill.setColor(colours.bg)
  fill.setAlphaf((colours.bg[3] ?? 1) * alpha)
  c.drawRRect(rr, fill)
  fill.setAlphaf(1)
  const strokeCol = picked ? colours.accent : colours.line
  stroke.setColor(strokeCol)
  stroke.setAlphaf((strokeCol[3] ?? 1) * alpha)
  stroke.setStrokeWidth(1)
  c.drawRRect(rr, stroke)
  stroke.setAlphaf(1)
  text.draw(c, laid, middle.x - laid.width / 2, middle.y - laid.height / 2)
}

/** Draws connector curves as triangle meshes in one colour, `width` wide. */
function drawCurves(
  ck: CanvasKit,
  c: Canvas,
  vertexPaint: Paint,
  curves: readonly ConnectorCurve[],
  colour: Color,
  width: number,
  dpr: number,
  ends?: readonly ConnectorEnds[],
) {
  if (curves.length === 0) return
  const meshes = connectorMeshes(curves, width, 1 / Math.max(1, dpr), ends)
  for (const mesh of meshes) {
    if (mesh.indices.length === 0) continue
    const cols = new Float32Array(mesh.alphas.length * 4)
    for (let i = 0; i < mesh.alphas.length; i += 1) {
      const a = mesh.alphas[i] ?? 1
      cols[i * 4] = colour[0] ?? 0
      cols[i * 4 + 1] = colour[1] ?? 0
      cols[i * 4 + 2] = colour[2] ?? 0
      cols[i * 4 + 3] = (colour[3] ?? 1) * a
    }
    const verts = ck.MakeVertices(ck.VertexMode.Triangles, mesh.positions, null, cols, mesh.indices, false)
    try {
      c.drawVertices(verts, ck.BlendMode.Dst, vertexPaint)
    } finally {
      verts.delete()
    }
  }
}

/**
 * Routes a tree-branch connector from a take inside `parentSec` cleanly underneath `parentSec`
 * and through the open horizontal gutter into the left middle of child section `targetSec`, so
 * neither the curve nor its label pill ever crosses sibling takes inside `parentSec` (#493).
 */
function treeBranchSegments(fromTake: Rect, parentSec: Rect, targetSec: Rect, zoom: number): ConnectorCurve[] {
  const ax = fromTake.x + fromTake.width / 2
  const ay = fromTake.y + fromTake.height + 3
  const yb = parentSec.y + parentSec.height + Math.max(10, 22 * zoom)
  const cx = parentSec.x + parentSec.width + Math.max(8, 20 * zoom)
  const r = Math.min(14, Math.max(4, (yb - ay) * 0.45), Math.max(4, (cx - ax) * 0.45))
  const to = { x: targetSec.x - 6, y: targetSec.y + targetSec.height / 2 }
  const reach = Math.max(20, Math.abs(to.x - cx) * 0.48)

  const dropTurn: ConnectorCurve = {
    from: { x: ax, y: ay },
    c1: { x: ax, y: yb - r * 0.1 },
    c2: { x: ax, y: yb },
    to: { x: ax + r, y: yb },
  }
  const railSpan = Math.max(0, cx - (ax + r))
  const rail: ConnectorCurve = {
    from: { x: ax + r, y: yb },
    c1: { x: ax + r + railSpan / 3, y: yb },
    c2: { x: ax + r + (railSpan * 2) / 3, y: yb },
    to: { x: cx, y: yb },
  }
  const gutter: ConnectorCurve = {
    from: { x: cx, y: yb },
    c1: { x: cx + reach, y: yb },
    c2: { x: to.x - reach, y: to.y },
    to,
  }
  return railSpan > 1 ? [dropTurn, rail, gutter] : [dropTurn, gutter]
}

/** Slices a multi-segment connector path to normalized progress `t` in `[0, 1]` for draw-in animation. */
function sliceSegments(segments: readonly ConnectorCurve[], t: number): ConnectorCurve[] {
  if (segments.length <= 1) {
    const first = segments[0]
    return first ? [curveUntil(first, t)] : []
  }
  const weights = segments.map((s) => Math.max(1, Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y)))
  const total = weights.reduce((a, b) => a + b, 0)
  let remaining = t * total
  const out: ConnectorCurve[] = []
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]
    const w = weights[i] ?? 1
    if (!seg || remaining <= 0) break
    if (remaining >= w) {
      out.push(seg)
      remaining -= w
    } else {
      out.push(curveUntil(seg, remaining / w))
      break
    }
  }
  return out
}
