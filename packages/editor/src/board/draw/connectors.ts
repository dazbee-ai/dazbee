// The Board's connectors, drawn as anti-aliased triangle meshes (`connectorMeshes`), each in its colour
// with its arrowheads, and its label in a pill at its middle.
import type { Canvas, CanvasKit, Color, Paint } from '@dazbee/canvaskit'
import type { BoardColour, BoardConnector, Point, Rect } from '@dazbee/schema'

import { connectorMeshes } from '../../canvas/connector-mesh.ts'
import { arrowheadOf, type ConnectorCurve, connectorCurve } from '../../canvas/connectors.ts'
import type { GestureMode } from '../board-gestures.ts'
import {
  boardConnectorsShown,
  type BoardSectionBox,
  connectableWorldBoxes,
  connectorMiddle,
  type PageItems,
} from '../board-layout.ts'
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

/** A connector on screen with its record. */
interface Drawn {
  curve: ConnectorCurve
  conn: BoardConnector
  picked: boolean
}

/**
 * Draws the page's connectors on screen, each in its colour with its arrowheads and label, the picked
 * ones in the accent colour and thicker, and the connector being drawn from an item to the pointer.
 */
export function drawBoardConnectors(
  kit: DrawKit,
  vertexPaint: Paint,
  page: PageItems,
  sections: readonly BoardSectionBox[],
  picked: ReadonlySet<string>,
  gesture: GestureMode,
  dpr: number,
) {
  const { ck, c, camera, colours } = kit
  const records = new Map(page.connectors)
  const drawn: Drawn[] = []
  for (const shown of boardConnectorsShown(page, camera, sections)) {
    const conn = records.get(shown.id)
    if (conn) drawn.push({ curve: shown.curve, conn, picked: picked.has(shown.id) })
  }
  for (const item of drawn) {
    const colour = item.picked ? colours.accent : connectorColour(ck, item.conn, colours.connector)
    drawConnector(kit, vertexPaint, item.curve, item.conn, colour, item.picked ? 2.25 : 1.5, dpr)
  }
  for (const item of drawn) if (item.conn.label) drawLabel(kit, item.curve, item.conn.label, item.picked)

  if (gesture.kind !== 'connect') return
  const fromRect = connectableWorldBoxes(page, sections).get(gesture.fromId)
  if (!fromRect) return
  const cursorBox: Rect = { x: gesture.currentScreen.x - 4, y: gesture.currentScreen.y - 4, width: 8, height: 8 }
  const curve = connectorCurve(screenRect(camera, fromRect), cursorBox)
  drawCurves(ck, c, vertexPaint, [curve], colours.accent, 2, dpr)
}

/** A connector's line colour: its own, or the theme's. */
function connectorColour(ck: CanvasKit, conn: BoardConnector, theme: Color): Color {
  return conn.colour ? ck.parseColorString(CONNECTOR_INKS[conn.colour]) : theme
}

/** Draws one connector's line, stopping at the base of each arrowhead it has, and the heads. */
function drawConnector(
  kit: DrawKit,
  vertexPaint: Paint,
  curve: ConnectorCurve,
  conn: BoardConnector,
  colour: Color,
  width: number,
  dpr: number,
) {
  const { ck, c, fill } = kit
  let line = curve
  const heads: Point[][] = []
  if (conn.endArrow !== false) {
    const end = arrowheadOf(line)
    heads.push([end.head.tip, end.head.left, end.head.right])
    line = end.line
  }
  if (conn.startArrow === true) {
    const start = arrowheadOf(reversed(line))
    heads.push([start.head.tip, start.head.left, start.head.right])
    line = reversed(start.line)
  }
  drawCurves(ck, c, vertexPaint, [line], colour, width, dpr)
  fill.setColor(colour)
  for (const [tip, left, right] of heads) {
    if (!tip || !left || !right) continue
    const builder = new ck.PathBuilder().moveTo(tip.x, tip.y).lineTo(left.x, left.y).lineTo(right.x, right.y)
    builder.close()
    const path = builder.detachAndDelete()
    c.drawPath(path, fill)
    path.delete()
  }
}

/** The curve run the other way. */
function reversed(curve: ConnectorCurve): ConnectorCurve {
  return { from: curve.to, c1: curve.c2, c2: curve.c1, to: curve.from }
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
) {
  if (curves.length === 0) return
  const meshes = connectorMeshes(curves, width, 1 / Math.max(1, dpr))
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
