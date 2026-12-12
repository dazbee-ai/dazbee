// Pure cubic Bezier motion path arc-length lookup table (64 samples/segment, WeakMap-cached).
import type { MotionPath, MotionPathPoint } from '@dazbee/schema'

/** One pre-sampled point along a motion path with cumulative arc length and tangent angle. */
export interface PathSample {
  x: number
  y: number
  angleDeg: number
  distance: number
}

/** Arc-length-parameterized lookup table for one `MotionPath`. */
export interface PathLut {
  readonly totalLength: number
  readonly samples: readonly PathSample[]
  readonly segmentCount: number
}

/** Sampled position offset and tangent angle along a motion path. */
export interface PathPointPose {
  dx: number
  dy: number
  angleDeg: number
}

/** Samples per cubic Bezier segment for constant-speed arc-length parameterization. */
const SAMPLES_PER_SEGMENT = 64
const RAD_TO_DEG = 180 / Math.PI

const lutCache = new WeakMap<MotionPath, PathLut>()

/**
 * Builds (or retrieves from `WeakMap` cache) the arc-length LUT for `path`.
 * Waypoints `(x, y)` are offsets in design pixels relative to the layer's resting position, and
 * `inX/inY` and `outX/outY` are tangent handle offsets relative to their waypoint.
 */
export function buildPathLut(path: MotionPath): PathLut {
  const cached = lutCache.get(path)
  if (cached) return cached

  const { points, closed } = path
  const segmentCount = closed ? points.length : Math.max(0, points.length - 1)
  const samples: PathSample[] = []
  let totalLength = 0
  let prevX = points[0]?.x ?? 0
  let prevY = points[0]?.y ?? 0

  for (let seg = 0; seg < segmentCount; seg++) {
    const a = points[seg] as MotionPathPoint
    const b = points[(seg + 1) % points.length] as MotionPathPoint
    const startStep = seg === 0 ? 0 : 1
    for (let step = startStep; step <= SAMPLES_PER_SEGMENT; step++) {
      const u = step / SAMPLES_PER_SEGMENT
      const pt = evalCubic(a, b, u)
      if (samples.length > 0) {
        totalLength += Math.hypot(pt.x - prevX, pt.y - prevY)
      }
      prevX = pt.x
      prevY = pt.y
      samples.push({ x: pt.x, y: pt.y, angleDeg: pt.angleDeg, distance: totalLength })
    }
  }

  if (samples.length === 0) {
    samples.push({ x: prevX, y: prevY, angleDeg: 0, distance: 0 })
  }

  const lut: PathLut = { totalLength, samples, segmentCount }
  lutCache.set(path, lut)
  return lut
}

/**
 * Samples `lut` at normalized arc-length progress `progress` in `[0, 1]`, returning the position
 * offset `(dx, dy)` and tangent heading `angleDeg`.
 */
export function samplePath(lut: PathLut, progress: number): PathPointPose {
  const { samples, totalLength } = lut
  const first = samples[0]
  if (!first) return { dx: 0, dy: 0, angleDeg: 0 }
  const clamped = !Number.isFinite(progress) ? (progress === Infinity ? 1 : 0) : Math.max(0, Math.min(1, progress))
  if (samples.length === 1 || totalLength <= 1e-6) {
    return { dx: first.x, dy: first.y, angleDeg: first.angleDeg }
  }
  const target = clamped * totalLength
  let lo = 0
  let hi = samples.length - 1
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1
    if ((samples[mid]?.distance ?? 0) <= target) lo = mid
    else hi = mid
  }
  const s0 = samples[lo] as PathSample
  const s1 = samples[hi] as PathSample
  const span = s1.distance - s0.distance
  const f = span > 1e-6 ? (target - s0.distance) / span : 0
  return {
    dx: s0.x + (s1.x - s0.x) * f,
    dy: s0.y + (s1.y - s0.y) * f,
    angleDeg: lerpAngleDeg(s0.angleDeg, s1.angleDeg, f),
  }
}

/**
 * Splits cubic Bezier segment `(a, b)` at parameter `u` in `(0, 1)` via De Casteljau's algorithm,
 * returning updated `a`, new middle waypoint, and updated `b`. Shared with editor path gestures.
 */
export function splitCubicSegment(
  a: MotionPathPoint,
  b: MotionPathPoint,
  u: number,
): { a: MotionPathPoint; mid: MotionPathPoint; b: MotionPathPoint } {
  const p0x = a.x
  const p0y = a.y
  const p1x = a.x + a.outX
  const p1y = a.y + a.outY
  const p2x = b.x + b.inX
  const p2y = b.y + b.inY
  const p3x = b.x
  const p3y = b.y

  const q0x = p0x + (p1x - p0x) * u
  const q0y = p0y + (p1y - p0y) * u
  const q1x = p1x + (p2x - p1x) * u
  const q1y = p1y + (p2y - p1y) * u
  const q2x = p2x + (p3x - p2x) * u
  const q2y = p2y + (p3y - p2y) * u

  const r0x = q0x + (q1x - q0x) * u
  const r0y = q0y + (q1y - q0y) * u
  const r1x = q1x + (q2x - q1x) * u
  const r1y = q1y + (q2y - q1y) * u

  const mx = r0x + (r1x - r0x) * u
  const my = r0y + (r1y - r0y) * u

  return {
    a: { ...a, outX: q0x - p0x, outY: q0y - p0y },
    mid: { x: mx, y: my, inX: r0x - mx, inY: r0y - my, outX: r1x - mx, outY: r1y - my },
    b: { ...b, inX: q2x - p3x, inY: q2y - p3y },
  }
}

function evalCubic(a: MotionPathPoint, b: MotionPathPoint, u: number): { x: number; y: number; angleDeg: number } {
  const p0x = a.x
  const p0y = a.y
  const p1x = a.x + a.outX
  const p1y = a.y + a.outY
  const p2x = b.x + b.inX
  const p2y = b.y + b.inY
  const p3x = b.x
  const p3y = b.y

  const inv = 1 - u
  const inv2 = inv * inv
  const u2 = u * u
  const x = inv2 * inv * p0x + 3 * inv2 * u * p1x + 3 * inv * u2 * p2x + u2 * u * p3x
  const y = inv2 * inv * p0y + 3 * inv2 * u * p1y + 3 * inv * u2 * p2y + u2 * u * p3y

  // Derivative (tangent vector), falling back to second-derivative direction at collapsed handles
  // (`p2 - p0` at u=0, `p3 - p1` at u=1) before the chord `p3 - p0`.
  let tx = 3 * inv2 * (p1x - p0x) + 6 * inv * u * (p2x - p1x) + 3 * u2 * (p3x - p2x)
  let ty = 3 * inv2 * (p1y - p0y) + 6 * inv * u * (p2y - p1y) + 3 * u2 * (p3y - p2y)
  if (Math.hypot(tx, ty) < 1e-5) {
    if (u <= 1e-5) {
      tx = p2x - p0x
      ty = p2y - p0y
    } else if (u >= 1 - 1e-5) {
      tx = p3x - p1x
      ty = p3y - p1y
    }
    if (Math.hypot(tx, ty) < 1e-5) {
      tx = p3x - p0x
      ty = p3y - p0y
    }
  }
  const angleDeg = Math.hypot(tx, ty) < 1e-5 ? 0 : Math.atan2(ty, tx) * RAD_TO_DEG
  return { x, y, angleDeg }
}

function lerpAngleDeg(a: number, b: number, t: number): number {
  let diff = ((b - a + 540) % 360) - 180
  if (diff < -180) diff += 360
  return a + diff * t
}
