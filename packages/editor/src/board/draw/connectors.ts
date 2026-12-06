// The Board's connectors, drawn as anti-aliased triangle meshes (`connectorMeshes`).
import type { Canvas, CanvasKit, Color, Paint } from '@dazbee/canvaskit'

import { connectorMeshes } from '../../canvas/connector-mesh.ts'
import type { ConnectorCurve } from '../../canvas/connectors.ts'

export function drawConnectors(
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
