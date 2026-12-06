// The Board's connectors, drawn as anti-aliased triangle meshes (`connectorMeshes`).
import type { Canvas, CanvasKit, Color, Paint } from '@dazbee/canvaskit'
import type { Rect } from '@dazbee/schema'

import { connectorMeshes } from '../../canvas/connector-mesh.ts'
import { type ConnectorCurve, connectorCurve } from '../../canvas/connectors.ts'
import type { GestureMode } from '../board-gestures.ts'
import { boardConnectorsShown, type BoardSectionBox, connectableWorldBoxes, type PageItems } from '../board-layout.ts'
import { type DrawKit, screenRect } from './kit.ts'

/**
 * Draws the page's connectors on screen, the picked ones in the accent colour and thicker, and the
 * connector being drawn from an item to the pointer.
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
  const resting: ConnectorCurve[] = []
  const pickedCurves: ConnectorCurve[] = []
  for (const conn of boardConnectorsShown(page, camera, sections)) {
    if (picked.has(conn.id)) pickedCurves.push(conn.curve)
    else resting.push(conn.curve)
  }
  drawConnectors(ck, c, vertexPaint, resting, colours.connector, 1.5, dpr)
  drawConnectors(ck, c, vertexPaint, pickedCurves, colours.accent, 2.25, dpr)

  if (gesture.kind !== 'connect') return
  const fromRect = connectableWorldBoxes(page, sections).get(gesture.fromId)
  if (!fromRect) return
  const cursorBox: Rect = { x: gesture.currentScreen.x - 4, y: gesture.currentScreen.y - 4, width: 8, height: 8 }
  const curve = connectorCurve(screenRect(camera, fromRect), cursorBox)
  drawConnectors(ck, c, vertexPaint, [curve], colours.accent, 2, dpr)
}

/** Draws connector curves as triangle meshes in one colour, `width` wide. */
function drawConnectors(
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
