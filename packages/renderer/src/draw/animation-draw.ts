// Skia transform, 3D perspective, stacked clip-reveal, and tight offscreen-bounds helpers for LayerPose.
import type { Canvas, CanvasKit } from '@dazbee/canvaskit'
import type { Rect } from '@dazbee/schema'

import type { ClipRevealPose, LayerPose } from '../animation/pose.ts'
import { markVolatile } from './paths.ts'
import { sigma } from './reach.ts'

export { markVolatile }

const DEG_TO_RAD = Math.PI / 180
const EPSILON = 1e-4
const MAX_SKEW_DEG = 85

/**
 * Applies a `LayerPose`'s translation, origin-anchored 3D perspective (`rotateX`/`rotateY`),
 * 2D rotation, skew, and scale onto `canvas`.
 */
export function applyPoseTransform(ck: CanvasKit, canvas: Canvas, box: Rect, pose: LayerPose): void {
  if (Math.abs(pose.dx) > EPSILON || Math.abs(pose.dy) > EPSILON) {
    canvas.translate(pose.dx, pose.dy)
  }
  const hasOriginTransform =
    Math.abs(pose.rotation) > EPSILON ||
    Math.abs(pose.scaleX - 1) > EPSILON ||
    Math.abs(pose.scaleY - 1) > EPSILON ||
    Math.abs(pose.skewX) > EPSILON ||
    Math.abs(pose.skewY) > EPSILON ||
    Math.abs(pose.rotateX) > EPSILON ||
    Math.abs(pose.rotateY) > EPSILON
  if (!hasOriginTransform) return

  const px = box.x + box.width * pose.originX
  const py = box.y + box.height * pose.originY
  canvas.translate(px, py)

  if (Math.abs(pose.rotateX) > EPSILON || Math.abs(pose.rotateY) > EPSILON) {
    const depth = Math.max(600, Math.max(box.width, box.height) * 2.2)
    // Perspective projection matrix (row-major 4x4): maps z into w = 1 - z / depth.
    const persp = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -1 / depth, 1]
    const rx =
      Math.abs(pose.rotateX) > EPSILON ? ck.M44.rotated([1, 0, 0], pose.rotateX * DEG_TO_RAD) : ck.M44.identity()
    const ry =
      Math.abs(pose.rotateY) > EPSILON ? ck.M44.rotated([0, 1, 0], pose.rotateY * DEG_TO_RAD) : ck.M44.identity()
    canvas.concat(ck.M44.multiply(persp, ry, rx))
  }
  if (Math.abs(pose.rotation) > EPSILON) {
    canvas.rotate(pose.rotation, 0, 0)
  }
  if (Math.abs(pose.skewX) > EPSILON || Math.abs(pose.skewY) > EPSILON) {
    canvas.skew(Math.tan(clampSkewDeg(pose.skewX) * DEG_TO_RAD), Math.tan(clampSkewDeg(pose.skewY) * DEG_TO_RAD))
  }
  if (Math.abs(pose.scaleX - 1) > EPSILON || Math.abs(pose.scaleY - 1) > EPSILON) {
    canvas.scale(pose.scaleX, pose.scaleY)
  }
  canvas.translate(-px, -py)
}

/**
 * Intersects every active `ClipRevealPose` (`wipe`, `iris`, `blinds`) on `canvas`, disposing
 * temporary dynamic paths immediately in `finally`.
 */
export function applyClipReveals(ck: CanvasKit, canvas: Canvas, box: Rect, clips: readonly ClipRevealPose[]): void {
  for (const clip of clips) {
    const p = Math.max(0, Math.min(1, clip.progress))
    if (p >= 1 - EPSILON) continue
    switch (clip.kind) {
      case 'wipe': {
        const w = box.width * p
        const h = box.height * p
        const rect =
          clip.direction === 'right'
            ? ck.XYWHRect(box.x, box.y, w, box.height)
            : clip.direction === 'left'
              ? ck.XYWHRect(box.x + box.width - w, box.y, w, box.height)
              : clip.direction === 'down'
                ? ck.XYWHRect(box.x, box.y, box.width, h)
                : ck.XYWHRect(box.x, box.y + box.height - h, box.width, h)
        canvas.clipRect(rect, ck.ClipOp.Intersect, true)
        break
      }
      case 'iris': {
        const cx = box.x + box.width / 2
        const cy = box.y + box.height / 2
        const maxR = 0.5 * Math.hypot(box.width, box.height) + 1
        const r = Math.max(0, p * maxR)
        const path = new ck.PathBuilder().addOval(ck.LTRBRect(cx - r, cy - r, cx + r, cy + r)).detachAndDelete()
        markVolatile(path)
        try {
          canvas.clipPath(path, ck.ClipOp.Intersect, true)
        } finally {
          path.delete()
        }
        break
      }
      case 'blinds': {
        const count = Math.max(1, clip.count)
        const builder = new ck.PathBuilder()
        if (clip.direction === 'vertical') {
          const step = box.width / count
          const w = step * p
          for (let i = 0; i < count; i++) {
            builder.addRect(ck.XYWHRect(box.x + i * step, box.y, w, box.height))
          }
        } else {
          const step = box.height / count
          const h = step * p
          for (let i = 0; i < count; i++) {
            builder.addRect(ck.XYWHRect(box.x, box.y + i * step, box.width, h))
          }
        }
        const path = builder.detachAndDelete()
        markVolatile(path)
        try {
          canvas.clipPath(path, ck.ClipOp.Intersect, true)
        } finally {
          path.delete()
        }
        break
      }
    }
  }
}

/**
 * Conservatively expands `reach` by `pose`'s transform and animated blur so `saveLayer` and live
 * animated mask passes never clip blurred edges or transformed geometry.
 */
export function expandedPoseBounds(reach: Rect, box: Rect, pose: LayerPose | undefined): Rect {
  if (!pose) return reach
  const pad = pose.blur > EPSILON ? Math.ceil(sigma(pose.blur) * 3) + 2 : 0
  const px = box.x + box.width * pose.originX
  const py = box.y + box.height * pose.originY
  const corners: [number, number][] = [
    [reach.x - pad, reach.y - pad],
    [reach.x + reach.width + pad, reach.y - pad],
    [reach.x + reach.width + pad, reach.y + reach.height + pad],
    [reach.x - pad, reach.y + reach.height + pad],
  ]
  const rad = pose.rotation * DEG_TO_RAD
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const tanX = Math.tan(clampSkewDeg(pose.skewX) * DEG_TO_RAD)
  const tanY = Math.tan(clampSkewDeg(pose.skewY) * DEG_TO_RAD)
  // Slight perspective expansion factor when rotated in 3D.
  const perspBoost = Math.abs(pose.rotateX) > EPSILON || Math.abs(pose.rotateY) > EPSILON ? 1.25 : 1

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [cx, cy] of corners) {
    const sx = (cx - px) * pose.scaleX * perspBoost
    const sy = (cy - py) * pose.scaleY * perspBoost
    const kx = sx + sy * tanX
    const ky = sy + sx * tanY
    const rx = kx * cos - ky * sin + px + pose.dx
    const ry = kx * sin + ky * cos + py + pose.dy
    if (rx < minX) minX = rx
    if (ry < minY) minY = ry
    if (rx > maxX) maxX = rx
    if (ry > maxY) maxY = ry
  }
  return { x: minX, y: minY, width: Math.max(0, maxX - minX), height: Math.max(0, maxY - minY) }
}

function clampSkewDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0
  return Math.max(-MAX_SKEW_DEG, Math.min(MAX_SKEW_DEG, deg))
}
