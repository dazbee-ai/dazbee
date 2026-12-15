// Direct on-canvas authoring for curved Motion Paths, Bezier tangent handles, and Transform/Slide ghosts.
import type { GestureStep, Session } from '@dazbee/doc'
import { enterOriginVector, exitDestinationVector, isActiveAt, splitCubicSegment } from '@dazbee/renderer'
import type {
  Direction,
  EnterClip,
  ExitClip,
  LayerMotion,
  MotionClip,
  MotionPath,
  MotionPathPoint,
  Point,
  Rect,
  TransformClip,
} from '@dazbee/schema'

import type { EditorPlayback } from '../../animation/playback.ts'
import { toScreen } from '../../canvas/camera.ts'
import type { Frame } from '../../canvas/frames.ts'
import type { EditorView } from '../../canvas/view.ts'
import type { EditorBoxes } from '../../layers/boxes.ts'
import { round } from '../../layers/transform.ts'
import { type EditorSelection, idsOf } from '../../selection.ts'
import type { PointerInput } from '../inputs.ts'

/** What on-canvas motion overlay data `motion-path-parts.ts` renders. */
export interface MotionPathOverlayData {
  frame: Frame
  layerId: string
  /** Layer's base resting center in frame design pixels. */
  anchor: Point
  /** Layer's resting box in frame design pixels. */
  layerBox: Rect
  path?: MotionPath
  selectedWaypoint: number | null
  ghost?: {
    kind: 'transform' | 'enter' | 'exit'
    clipId: string
    dx: number
    dy: number
    label: string
  }
}

export type MotionPathDragKind =
  | { kind: 'waypoint'; index: number }
  | { kind: 'handleIn'; index: number }
  | { kind: 'handleOut'; index: number }
  | { kind: 'ghost'; clipId: string; clipKind: 'transform' | 'enter' | 'exit' }
  | { kind: 'curve' }

export interface MotionPathDragGesture {
  kind: 'motionPath'
  frame: Frame
  layerId: string
  target: MotionPathDragKind
  anchor: Point
  startScreen: Point
  initialMotion: LayerMotion
  step: GestureStep | null
}

export interface MotionPathDragDeps {
  session: Session
  view: Pick<EditorView, 'camera' | 'frameOf'>
  selection: Pick<EditorSelection, 'current'>
  playback: Pick<EditorPlayback, 'selectedClipId' | 'isLive' | 'hoverPreview' | 'time' | 'duration' | 'activeFrameId'>
  boxes?: Pick<EditorBoxes, 'drawnBoxOf'>
  hold: () => void
  shownChanged: () => void
}

export interface EditorMotionPathDrag {
  shown(): MotionPathOverlayData | null
  selectedWaypoint(): number | null
  clearSelection(): boolean
  press(e: PointerInput): MotionPathDragGesture | null
  drag(gesture: MotionPathDragGesture, e: PointerInput): void
  release(gesture: MotionPathDragGesture): void
  cancel(gesture: MotionPathDragGesture): void
  doubleClick(e: PointerInput): boolean
  deleteWaypoint(): boolean
  cursorAt(at: Point): string | null
}

/** Hit radius in CSS screen pixels for waypoints, tangent handles, and ghost handles. */
const HIT_RADIUS = 8
const CURVE_HIT_RADIUS = 9
const SAMPLES_PER_SEG = 24

export function editorMotionPathDrag({
  session,
  view,
  selection,
  playback,
  boxes,
  hold,
  shownChanged,
}: MotionPathDragDeps): EditorMotionPathDrag {
  // Currently selected waypoint index on the active layer's motion path.
  let activeWaypoint: number | null = null
  // Layer id `activeWaypoint` belongs to.
  let activeLayerId: string | null = null

  function shown(): MotionPathOverlayData | null {
    if (playback.isLive() || playback.hoverPreview()) return null
    const current = selection.current()
    const ids = idsOf(current)
    if (ids.length !== 1 || !current?.[0]) return null
    const layerId = ids[0] as string
    const design = session.design()
    const layer = design.nodes[layerId]
    const frame = view.frameOf(current[0].frameId)
    if (!layer || !frame) return null
    const motion = layer.props.motion
    if (!motion) return null
    const frameDur = playback.duration(frame.id)
    const evalTime = frame.id === playback.activeFrameId() ? Math.max(0, Math.min(frameDur, playback.time())) : 0
    for (let cur: string | undefined = layerId; cur; cur = design.nodes[cur]?.parentId) {
      const node = design.nodes[cur]
      if (!node) break
      if (!isActiveAt(node.props.motion, evalTime, frameDur)) return null
    }

    const drawn = boxes?.drawnBoxOf(frame, layerId, design)
    const layerBox: Rect = drawn
      ? { x: drawn.x, y: drawn.y, width: drawn.width, height: drawn.height }
      : {
          x: layer.props.x,
          y: layer.props.y,
          width: layer.props.width,
          height: layer.props.height,
        }
    const anchor: Point = { x: layerBox.x + layerBox.width / 2, y: layerBox.y + layerBox.height / 2 }
    const selectedClip = playback.selectedClipId()
      ? motion.clips.find((c) => c.id === playback.selectedClipId() && !c.disabled)
      : undefined
    const ghost = selectedClip ? ghostForClip(selectedClip, frame) : undefined
    if (!motion.path && !ghost) return null
    if (activeLayerId !== layerId) {
      activeLayerId = layerId
      activeWaypoint = null
    }
    return {
      frame,
      layerId,
      anchor,
      layerBox,
      ...(motion.path ? { path: motion.path } : {}),
      selectedWaypoint: activeWaypoint,
      ...(ghost ? { ghost } : {}),
    }
  }

  function screenOf(frame: Frame, anchor: Point, dx: number, dy: number): Point {
    return toScreen(view.camera(), { x: frame.x + anchor.x + dx, y: frame.y + anchor.y + dy })
  }

  function hitTarget(
    at: Point,
    data: MotionPathOverlayData | null = shown(),
  ): { data: MotionPathOverlayData; target: MotionPathDragKind } | null {
    if (!data) return null
    const { frame, anchor, path, ghost } = data

    // 1. Tangent handles of selected waypoint (highest priority so handles near waypoints stay grabbable)
    if (path && activeWaypoint !== null) {
      const pt = path.points[activeWaypoint]
      if (pt) {
        const inPos = screenOf(frame, anchor, pt.x + pt.inX, pt.y + pt.inY)
        if (Math.hypot(pt.inX, pt.inY) > 1 && dist(at, inPos) <= HIT_RADIUS) {
          return { data, target: { kind: 'handleIn', index: activeWaypoint } }
        }
        const outPos = screenOf(frame, anchor, pt.x + pt.outX, pt.y + pt.outY)
        if (Math.hypot(pt.outX, pt.outY) > 1 && dist(at, outPos) <= HIT_RADIUS) {
          return { data, target: { kind: 'handleOut', index: activeWaypoint } }
        }
      }
    }

    // 2. Waypoints
    if (path) {
      for (let i = 0; i < path.points.length; i++) {
        const pt = path.points[i] as MotionPathPoint
        const pos = screenOf(frame, anchor, pt.x, pt.y)
        if (dist(at, pos) <= HIT_RADIUS) {
          return { data, target: { kind: 'waypoint', index: i } }
        }
      }
    }

    // 3. Transform / directional slide ghost handle
    if (ghost) {
      const handlePos = screenOf(frame, anchor, ghost.dx, ghost.dy)
      const ghostRadius = Math.hypot(ghost.dx, ghost.dy) < 12 ? 6 : HIT_RADIUS
      if (dist(at, handlePos) <= ghostRadius) {
        return { data, target: { kind: 'ghost', clipId: ghost.clipId, clipKind: ghost.kind } }
      }
    }
    return null
  }

  function hitCurve(
    at: Point,
    data: MotionPathOverlayData | null = shown(),
  ): { data: MotionPathOverlayData; seg: number; u: number } | null {
    if (!data?.path) return null
    const { frame, anchor, path } = data
    const segCount = path.closed ? path.points.length : path.points.length - 1
    let best: { seg: number; u: number; distance: number } | null = null
    for (let seg = 0; seg < segCount; seg++) {
      const a = path.points[seg] as MotionPathPoint
      const b = path.points[(seg + 1) % path.points.length] as MotionPathPoint
      for (let s = 1; s < SAMPLES_PER_SEG; s++) {
        const u = s / SAMPLES_PER_SEG
        const pt = evalCubicPoint(a, b, u)
        const sc = screenOf(frame, anchor, pt.x, pt.y)
        const d = dist(at, sc)
        if (d <= CURVE_HIT_RADIUS && (!best || d < best.distance)) {
          best = { seg, u, distance: d }
        }
      }
    }
    return best ? { data, seg: best.seg, u: best.u } : null
  }

  function press(e: PointerInput): MotionPathDragGesture | null {
    if (e.button !== 0 || session.readOnly()) return null
    const data = shown()
    if (!data) return null
    const hit = hitTarget(e.at, data)
    const curveHit = hit ? null : hitCurve(e.at, data)
    const resolved = hit ?? (curveHit ? { data: curveHit.data, target: { kind: 'curve' as const } } : null)
    if (!resolved) return null
    const layer = session.design().nodes[resolved.data.layerId]
    const initialMotion = layer?.props.motion
    if (!layer || !initialMotion || layer.lock?.style) return null

    if (resolved.target.kind === 'curve') {
      hold()
      shownChanged()
      return {
        kind: 'motionPath',
        frame: resolved.data.frame,
        layerId: resolved.data.layerId,
        target: resolved.target,
        anchor: resolved.data.anchor,
        startScreen: e.at,
        initialMotion,
        step: null,
      }
    }
    if (resolved.target.kind !== 'ghost') {
      activeLayerId = resolved.data.layerId
      activeWaypoint = resolved.target.index
    }
    hold()
    const step = session.beginGesture('animate')
    shownChanged()
    return {
      kind: 'motionPath',
      frame: resolved.data.frame,
      layerId: resolved.data.layerId,
      target: resolved.target,
      anchor: resolved.data.anchor,
      startScreen: e.at,
      initialMotion,
      step,
    }
  }

  function drag(gesture: MotionPathDragGesture, e: PointerInput): void {
    const { target, initialMotion, layerId, frame } = gesture
    if (target.kind === 'curve') return
    const zoom = view.camera().zoom || 1
    const deltaX = (e.at.x - gesture.startScreen.x) / zoom
    const deltaY = (e.at.y - gesture.startScreen.y) / zoom

    if (target.kind === 'ghost') {
      const clip = initialMotion.clips.find((c) => c.id === target.clipId)
      if (!clip) return
      const nextClip = updatedGhostClip(clip, deltaX, deltaY, frame)
      if (!nextClip) return
      session.run('node.upsertClip', { id: layerId, clip: nextClip })
      shownChanged()
      return
    }

    if (!initialMotion.path) return
    const pts = initialMotion.path.points.map((p) => ({ ...p }))
    const pt = pts[target.index]
    if (!pt) return

    if (target.kind === 'waypoint') {
      pt.x = round(pt.x + deltaX) + 0
      pt.y = round(pt.y + deltaY) + 0
    } else if (target.kind === 'handleIn') {
      pt.inX = round(pt.inX + deltaX) + 0
      pt.inY = round(pt.inY + deltaY) + 0
      if (!e.altKey) {
        pt.outX = -pt.inX + 0
        pt.outY = -pt.inY + 0
      }
    } else {
      pt.outX = round(pt.outX + deltaX) + 0
      pt.outY = round(pt.outY + deltaY) + 0
      if (!e.altKey) {
        pt.inX = -pt.outX + 0
        pt.inY = -pt.outY + 0
      }
    }

    session.run('node.setMotion', {
      ids: [layerId],
      motion: { ...initialMotion, path: { ...initialMotion.path, points: pts } },
    })
    shownChanged()
  }

  function release(gesture: MotionPathDragGesture): void {
    gesture.step?.end()
    shownChanged()
  }

  function cancel(gesture: MotionPathDragGesture): void {
    gesture.step?.cancel()
    shownChanged()
  }

  function doubleClick(e: PointerInput): boolean {
    if (session.readOnly()) return false
    const best = hitCurve(e.at)
    if (!best) return false
    const { path, layerId } = best.data
    if (!path) return false
    const layer = session.design().nodes[layerId]
    if (!layer?.props.motion || layer.lock?.style) return false

    const a = path.points[best.seg] as MotionPathPoint
    const nextIndex = (best.seg + 1) % path.points.length
    const b = path.points[nextIndex] as MotionPathPoint
    const split = splitCubicSegment(a, b, best.u)
    const nextPoints = path.points.map((p) => ({ ...p }))
    nextPoints[best.seg] = roundPoint(split.a)
    nextPoints[nextIndex] = roundPoint(split.b)
    nextPoints.splice(best.seg + 1, 0, roundPoint(split.mid))
    activeLayerId = layerId
    activeWaypoint = best.seg + 1

    session.run('node.setMotion', {
      ids: [layerId],
      motion: { ...layer.props.motion, path: { ...path, points: nextPoints } },
    })
    shownChanged()
    return true
  }

  function deleteWaypoint(): boolean {
    if (session.readOnly()) return false
    const data = shown()
    if (!data?.path || activeWaypoint === null) return false
    const layer = session.design().nodes[data.layerId]
    if (!layer?.props.motion || layer.lock?.style) return false
    // Prevent Delete from falling through and deleting the entire layer while a waypoint is focused.
    if (data.path.points.length <= 2) return true

    const nextPoints = data.path.points.filter((_, i) => i !== activeWaypoint)
    activeWaypoint = Math.min(activeWaypoint, nextPoints.length - 1)
    session.run('node.setMotion', {
      ids: [data.layerId],
      motion: { ...layer.props.motion, path: { ...data.path, points: nextPoints } },
    })
    shownChanged()
    return true
  }

  function clearSelection(): boolean {
    if (activeWaypoint === null) return false
    activeWaypoint = null
    shownChanged()
    return true
  }

  function cursorAt(at: Point): string | null {
    if (session.readOnly()) return null
    const data = shown()
    if (!data) return null
    const hit = hitTarget(at, data)
    if (hit) return session.design().nodes[hit.data.layerId]?.lock?.style ? null : 'grab'
    const curve = hitCurve(at, data)
    if (curve) return session.design().nodes[curve.data.layerId]?.lock?.style ? null : 'pointer'
    return null
  }

  return {
    shown,
    selectedWaypoint: () => activeWaypoint,
    clearSelection,
    press,
    drag,
    release,
    cancel,
    doubleClick,
    deleteWaypoint,
    cursorAt,
  }
}

function ghostForClip(clip: MotionClip, frame: Frame): MotionPathOverlayData['ghost'] | undefined {
  if (clip.kind === 'transform') {
    return { kind: 'transform', clipId: clip.id, dx: clip.dx, dy: clip.dy, label: 'Target' }
  }
  if (clip.kind === 'enter' && (clip.style === 'slideIn' || clip.style === 'skewSlide' || clip.style === 'dropIn')) {
    const [dx, dy] = enterOriginVector(
      clip.direction ?? (clip.style === 'dropIn' ? 'down' : 'up'),
      clip.distancePct ?? 10,
      frame,
    )
    return { kind: 'enter', clipId: clip.id, dx, dy, label: 'Start' }
  }
  if (clip.kind === 'exit' && clip.style === 'slideOut') {
    const [dx, dy] = exitDestinationVector(clip.direction ?? 'down', clip.distancePct ?? 10, frame)
    return { kind: 'exit', clipId: clip.id, dx, dy, label: 'End' }
  }
  return undefined
}

function updatedGhostClip(clip: MotionClip, deltaX: number, deltaY: number, frame: Frame): MotionClip | null {
  if (clip.kind === 'transform') {
    const next: TransformClip = {
      ...clip,
      dx: round(clip.dx + deltaX) + 0,
      dy: round(clip.dy + deltaY) + 0,
    }
    return next
  }
  if (clip.kind === 'enter') {
    const [ox, oy] = enterOriginVector(
      clip.direction ?? (clip.style === 'dropIn' ? 'down' : 'up'),
      clip.distancePct ?? 10,
      frame,
    )
    const nx = ox + deltaX
    const ny = oy + deltaY
    const { direction, distancePct } = vectorToDirection(nx, ny, frame, true)
    const next: EnterClip = { ...clip, direction, distancePct }
    return next
  }
  if (clip.kind === 'exit') {
    const [ox, oy] = exitDestinationVector(clip.direction ?? 'down', clip.distancePct ?? 10, frame)
    const nx = ox + deltaX
    const ny = oy + deltaY
    const { direction, distancePct } = vectorToDirection(nx, ny, frame, false)
    const next: ExitClip = { ...clip, direction, distancePct }
    return next
  }
  return null
}

function vectorToDirection(
  x: number,
  y: number,
  frame: Frame,
  isEnterOrigin: boolean,
): { direction: Direction; distancePct: number } {
  // For enter origin, travel direction is opposite the start offset vector (start below -> move 'up').
  const vx = isEnterOrigin ? -x : x
  const vy = isEnterOrigin ? -y : y
  const angle = Math.atan2(vy, vx) * (180 / Math.PI)
  const sector = Math.round(angle / 45)
  const dirMap: Record<number, Direction> = {
    0: 'right',
    1: 'downRight',
    2: 'down',
    3: 'downLeft',
    4: 'left',
    '-4': 'left',
    '-3': 'upLeft',
    '-2': 'up',
    '-1': 'upRight',
  }
  const direction = dirMap[sector] ?? 'up'
  // Exact inverse of enterOriginVector across all 8 directions & non-square frame aspect ratios.
  const nx = frame.width > 0 ? x / frame.width : 0
  const ny = frame.height > 0 ? y / frame.height : 0
  const rawPct = Math.hypot(nx, ny) * 100
  return { direction, distancePct: Math.max(0, Math.min(200, Math.round(rawPct))) }
}

function evalCubicPoint(a: MotionPathPoint, b: MotionPathPoint, u: number): Point {
  const inv = 1 - u
  const inv2 = inv * inv
  const u2 = u * u
  return {
    x: inv2 * inv * a.x + 3 * inv2 * u * (a.x + a.outX) + 3 * inv * u2 * (b.x + b.inX) + u2 * u * b.x,
    y: inv2 * inv * a.y + 3 * inv2 * u * (a.y + a.outY) + 3 * inv * u2 * (b.y + b.inY) + u2 * u * b.y,
  }
}

function roundPoint(p: MotionPathPoint): MotionPathPoint {
  return {
    x: round(p.x) + 0,
    y: round(p.y) + 0,
    inX: round(p.inX) + 0,
    inY: round(p.inY) + 0,
    outX: round(p.outX) + 0,
    outY: round(p.outY) + 0,
  }
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}
