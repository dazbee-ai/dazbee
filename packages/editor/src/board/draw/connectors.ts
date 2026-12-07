// The Board's connectors, drawn as anti-aliased triangle meshes (`connectorMeshes`) batched by style,
// each in its colour with its arrowheads, and its label in a pill at its middle.
import type { Canvas, CanvasKit, Color, Paint } from '@dazbee/canvaskit'
import { intersects } from '@dazbee/doc'
import type { BoardColour, BoardConnector, Rect } from '@dazbee/schema'

import { type ConnectorEnds, connectorMeshes } from '../../canvas/connector-mesh.ts'
import { type ConnectorCurve, connectorCurve } from '../../canvas/connectors.ts'
import type { GestureMode } from '../board-gestures.ts'
import { connectorMiddle, type PageItems } from '../board-layout.ts'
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

/** A visible connector label to draw over the connector curves. */
interface DrawnLabel {
  curve: ConnectorCurve
  label: string
  picked: boolean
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
  const { ck, c, camera, viewport, colours } = kit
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
  const labels: DrawnLabel[] = []

  for (const [id, conn] of page.connectors) {
    const a = worldBoxes.get(conn.from)
    const b = worldBoxes.get(conn.to)
    if (!a || !b) continue
    const sa = screenRect(camera, a)
    const sb = screenRect(camera, b)
    if (!intersects(unionRect(sa, sb), preCull)) continue
    const curve = connectorCurve(sa, sb)
    const isPicked = picked.has(id)
    if (intersects(curveBounds(curve, CURVE_STROKE_MARGIN), screen)) {
      const width = isPicked ? 2.25 : 1.5
      const colourKey = isPicked ? 'picked' : (conn.colour ?? 'default')
      const key = `${colourKey}:${width}`
      let batch = batches.get(key)
      if (!batch) {
        batch = {
          colour: isPicked ? colours.accent : connectorColour(ck, conn, colours.connector),
          width,
          curves: [],
          ends: [],
        }
        batches.set(key, batch)
      }
      batch.curves.push(curve)
      batch.ends.push({ start: conn.startArrow === true, end: conn.endArrow !== false })
    }
    if (conn.label) {
      const middle = connectorMiddle(curve)
      if (
        middle.x >= -labelMarginX &&
        middle.x <= viewport.width + labelMarginX &&
        middle.y >= -labelMarginY &&
        middle.y <= viewport.height + labelMarginY
      ) {
        labels.push({ curve, label: conn.label, picked: isPicked })
      }
    }
  }

  for (const batch of batches.values()) {
    drawCurves(ck, c, vertexPaint, batch.curves, batch.colour, batch.width, dpr, batch.ends)
  }
  for (const item of labels) drawLabel(kit, item.curve, item.label, item.picked)

  if (gesture.kind !== 'connect') return
  const fromRect = worldBoxes.get(gesture.fromId)
  if (!fromRect) return
  const cursorBox: Rect = { x: gesture.currentScreen.x - 4, y: gesture.currentScreen.y - 4, width: 8, height: 8 }
  const curve = connectorCurve(screenRect(camera, fromRect), cursorBox)
  drawCurves(ck, c, vertexPaint, [curve], colours.accent, 2, dpr)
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

/** Draws a connector's label in a pill at its middle, edged in the accent colour while it is picked. */
function drawLabel(kit: DrawKit, curve: ConnectorCurve, label: string, picked: boolean) {
  const { ck, c, fill, stroke, colours, text } = kit
  const words = { text: label, size: LABEL_SIZE, colour: hexColour(colours.text) }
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
  c.drawRRect(rr, fill)
  stroke.setColor(picked ? colours.accent : colours.line)
  stroke.setStrokeWidth(1)
  c.drawRRect(rr, stroke)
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
