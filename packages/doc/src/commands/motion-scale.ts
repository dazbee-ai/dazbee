// Proportional motion scaling across frame sizes and role-aware choreography presets.
import {
  type ChoreographyStyleId,
  type Design,
  type EnterClip,
  type Layer,
  type LayerMotion,
  type LoopClip,
  type MotionClip,
  type MotionPath,
} from '@dazbee/schema'

import { childrenOf } from '../children.ts'
import { round } from '../geometry.ts'

export interface FrameSize {
  width: number
  height: number
}

interface ChoreographyLayerPlan {
  clips: MotionClip[]
}

/** Role entrance order for one-click frame choreography (background first, logo last). */
const ROLE_ORDER: Readonly<Record<NonNullable<Layer['role']>, number>> = {
  background: 0,
  product: 1,
  person: 1,
  badge: 2,
  decoration: 2,
  headline: 3,
  subhead: 4,
  body: 5,
  price: 6,
  cta: 7,
  logo: 8,
}

/**
 * Scales a layer's motion proportionally from frame size `from` to `to`: `TransformClip` pixel
 * deltas `(dx, dy)` and `MotionPath` coordinates + tangent handles scale by `(to / from)` along
 * each axis, while `distancePct` adapts automatically across sizes.
 */
export function scaleMotion(motion: LayerMotion | undefined, from: FrameSize, to: FrameSize): LayerMotion | undefined {
  if (!motion) return undefined
  const sx = from.width > 0 && to.width > 0 ? to.width / from.width : 1
  const sy = from.height > 0 && to.height > 0 ? to.height / from.height : 1
  const scaledClips = motion.clips.map((clip): MotionClip => scaleClip(clip, sx, sy))
  const scaledPath = motion.path ? scalePath(motion.path, sx, sy) : undefined
  return compactMotion({
    ...motion,
    clips: scaledClips,
    ...(scaledPath !== undefined && { path: scaledPath }),
  })
}

/**
 * Strips undefined keys from a `LayerMotion` object so store snapshots match JSON round-trips
 * identically under strict equality checks.
 */
export function compactMotion(motion: LayerMotion): LayerMotion {
  const out: LayerMotion = { clips: motion.clips.map(compactClip) }
  if (motion.disabled !== undefined) out.disabled = motion.disabled
  if (motion.trimStart !== undefined) out.trimStart = motion.trimStart
  if (motion.trimEnd !== undefined) out.trimEnd = motion.trimEnd
  if (motion.origin !== undefined) out.origin = { x: motion.origin.x, y: motion.origin.y }
  if (motion.path !== undefined) {
    out.path = {
      points: motion.path.points.map((p) => ({
        x: p.x,
        y: p.y,
        inX: p.inX,
        inY: p.inY,
        outX: p.outX,
        outY: p.outY,
      })),
      closed: motion.path.closed,
      autoRotate: motion.path.autoRotate,
      rotateOffset: motion.path.rotateOffset,
      start: motion.path.start,
      duration: motion.path.duration,
      ease: motion.path.ease,
    }
  }
  return out
}

/**
 * Builds role-aware motion clips for every unlocked, visible top-level layer in `frameId`.
 * Ordering follows `layer.role` (`background -> product/person -> badge/decoration -> headline ->
 * subhead -> body -> price -> cta -> logo`), falling back to visual reading order (top to bottom,
 * then left to right).
 */
export function choreographFrame(
  design: Design,
  frameId: string,
  style: ChoreographyStyleId,
  duration: number,
  newId: () => string,
): Map<string, LayerMotion> {
  const targets = childrenOf(design, frameId)
    .filter(([, layer]) => layer.props.visible && !layer.props.mask && !layer.lock?.style)
    .sort(([, a], [, b]) => compareChoreographyOrder(a, b))

  const result = new Map<string, LayerMotion>()
  if (targets.length === 0) return result

  const stepGap = cadenceOf(style, duration, targets.length)
  for (const [index, [id, layer]] of targets.entries()) {
    const start = round(Math.min(Math.max(0, index * stepGap), Math.max(0, duration - 0.1))) + 0
    const remaining = Math.max(0.05, round(duration - start))
    const plan = buildLayerPlan(style, layer, start, remaining, duration, newId)
    result.set(id, compactMotion({ clips: plan.clips }))
  }
  return result
}

function scaleClip(clip: MotionClip, sx: number, sy: number): MotionClip {
  if (clip.kind !== 'transform') return { ...clip }
  return {
    ...clip,
    dx: round(clip.dx * sx) + 0,
    dy: round(clip.dy * sy) + 0,
  }
}

function scalePath(path: MotionPath, sx: number, sy: number): MotionPath {
  return {
    ...path,
    points: path.points.map((pt) => ({
      x: round(pt.x * sx) + 0,
      y: round(pt.y * sy) + 0,
      inX: round(pt.inX * sx) + 0,
      inY: round(pt.inY * sy) + 0,
      outX: round(pt.outX * sx) + 0,
      outY: round(pt.outY * sy) + 0,
    })),
  }
}

function compactClip(clip: MotionClip): MotionClip {
  const clean: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(clip)) {
    if (value !== undefined) clean[key] = value
  }
  return clean as MotionClip
}

function compareChoreographyOrder(a: Layer, b: Layer): number {
  const ra = a.role ? ROLE_ORDER[a.role] : 5
  const rb = b.role ? ROLE_ORDER[b.role] : 5
  if (ra !== rb) return ra - rb
  const dy = Math.round(a.props.y / 24) - Math.round(b.props.y / 24)
  if (dy !== 0) return dy
  return a.props.x - b.props.x
}

function cadenceOf(style: ChoreographyStyleId, duration: number, count: number): number {
  const base: Record<ChoreographyStyleId, number> = {
    energetic: 0.08,
    elegant: 0.14,
    snappy: 0.06,
    editorial: 0.12,
    minimal: 0.1,
    dramatic: 0.16,
  }
  const maxStep = count > 1 ? Math.max(0.03, (duration * 0.45) / (count - 1)) : 0
  return Math.min(base[style], maxStep)
}

function buildLayerPlan(
  style: ChoreographyStyleId,
  layer: Layer,
  start: number,
  remaining: number,
  frameDuration: number,
  newId: () => string,
): ChoreographyLayerPlan {
  const isText = layer.type === 'text'
  const role = layer.role
  const clipLen = (preferred: number) => Math.max(0.05, Math.min(round(preferred), remaining))
  const clips: MotionClip[] = []

  const pushEnter = (spec: Omit<EnterClip, 'id' | 'kind' | 'start' | 'holdBefore'>) => {
    clips.push({
      id: newId(),
      kind: 'enter',
      start,
      holdBefore: true,
      ...spec,
    })
  }
  const pushLoop = (spec: Omit<LoopClip, 'id' | 'kind' | 'start'>) => {
    const loopStart = round(Math.min(start + (clips[0]?.duration ?? 0.5), Math.max(0, frameDuration - 0.1))) + 0
    const loopRemaining = frameDuration - loopStart
    if (loopRemaining < 0.2) return
    clips.push({
      id: newId(),
      kind: 'loop',
      start: loopStart,
      ...spec,
      duration: Math.max(0.05, Math.min(spec.duration, round(loopRemaining))),
    })
  }

  switch (style) {
    case 'energetic': {
      if (role === 'background') {
        pushEnter({ style: 'zoomIn', duration: clipLen(0.55), ease: 'power3.out', intensity: 0.6 })
      } else if (role === 'cta') {
        pushEnter({
          style: 'springPop',
          duration: clipLen(0.55),
          ease: { type: 'spring', mass: 1, stiffness: 320, damping: 16 },
        })
        pushLoop({ style: 'pulse', duration: 1.4, ease: 'sine.inOut', intensity: 0.8 })
      } else if (isText && (role === 'headline' || role === 'price')) {
        pushEnter({
          style: 'wordRise',
          duration: clipLen(0.5),
          ease: 'back.out',
          split: 'words',
          stagger: { each: 0.05, from: 'start', seed: 1 },
        })
      } else {
        pushEnter({ style: 'slideIn', duration: clipLen(0.45), ease: 'back.out', direction: 'up', distancePct: 12 })
      }
      break
    }
    case 'elegant': {
      if (role === 'background') {
        pushEnter({ style: 'fadeIn', duration: clipLen(0.8), ease: 'power2.out' })
      } else if (isText && (role === 'headline' || role === 'subhead')) {
        pushEnter({
          style: 'wordRise',
          duration: clipLen(0.75),
          ease: 'power3.out',
          split: 'words',
          stagger: { each: 0.06, from: 'start', seed: 1 },
        })
      } else if (role === 'product' || role === 'person') {
        pushEnter({ style: 'slideIn', duration: clipLen(0.75), ease: 'power3.out', direction: 'up', distancePct: 6 })
        pushLoop({ style: 'breathe', duration: 3.2, ease: 'sine.inOut', intensity: 0.5 })
      } else {
        pushEnter({ style: 'fadeIn', duration: clipLen(0.65), ease: 'power2.out' })
      }
      break
    }
    case 'snappy': {
      if (role === 'background') {
        pushEnter({ style: 'wipeReveal', duration: clipLen(0.35), ease: 'expo.out', direction: 'right' })
      } else if (role === 'badge' || role === 'cta') {
        pushEnter({ style: 'popIn', duration: clipLen(0.32), ease: 'back.out' })
      } else if (isText && role === 'headline') {
        pushEnter({
          style: 'letterDrop',
          duration: clipLen(0.4),
          ease: 'expo.out',
          split: 'chars',
          stagger: { each: 0.025, from: 'start', seed: 1 },
        })
      } else {
        pushEnter({ style: 'slideIn', duration: clipLen(0.35), ease: 'expo.out', direction: 'left', distancePct: 10 })
      }
      break
    }
    case 'editorial': {
      if (role === 'background' || role === 'product' || role === 'person') {
        pushEnter({ style: 'wipeReveal', duration: clipLen(0.7), ease: 'power3.inOut', direction: 'up' })
      } else if (isText) {
        pushEnter({
          style: 'wordRise',
          duration: clipLen(0.65),
          ease: 'power3.out',
          split: 'lines',
          stagger: { each: 0.08, from: 'start', seed: 1 },
        })
      } else {
        pushEnter({ style: 'fadeIn', duration: clipLen(0.55), ease: 'power2.out' })
      }
      break
    }
    case 'minimal': {
      if (role === 'background') {
        pushEnter({ style: 'fadeIn', duration: clipLen(0.6), ease: 'sine.out' })
      } else {
        pushEnter({ style: 'slideIn', duration: clipLen(0.55), ease: 'power2.out', direction: 'up', distancePct: 4 })
      }
      break
    }
    case 'dramatic': {
      if (role === 'background') {
        pushEnter({ style: 'zoomIn', duration: clipLen(0.95), ease: 'expo.out', intensity: 1.2 })
      } else if (role === 'product' || role === 'person') {
        pushEnter({ style: 'blurIn', duration: clipLen(0.75), ease: 'power3.out', intensity: 1.3 })
        pushEnter({ style: 'slideIn', duration: clipLen(0.75), ease: 'expo.out', direction: 'up', distancePct: 14 })
      } else if (isText && role === 'headline') {
        pushEnter({
          style: 'waveIn',
          duration: clipLen(0.7),
          ease: 'power3.out',
          split: 'words',
          stagger: { each: 0.06, from: 'center', seed: 1 },
        })
      } else if (role === 'cta') {
        pushEnter({
          style: 'springPop',
          duration: clipLen(0.6),
          ease: { type: 'spring', mass: 1, stiffness: 260, damping: 14 },
        })
        pushLoop({ style: 'heartbeat', duration: 1.6, ease: 'power2.inOut', intensity: 0.9 })
      } else {
        pushEnter({ style: 'flipIn', duration: clipLen(0.6), ease: 'power3.out', direction: 'up' })
      }
      break
    }
  }

  return { clips }
}
