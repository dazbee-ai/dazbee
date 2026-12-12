// Pure evaluators for all enter, loop, exit, and kinetic text animation styles.
import type {
  Direction,
  EnterClip,
  EnterStyleId,
  ExitClip,
  ExitStyleId,
  LoopClip,
  Rect,
  TextSplitUnit,
} from '@dazbee/schema'

import type { ClipRevealPose, GlyphPose, LayerPose } from './pose.ts'

export { CHOREOGRAPHY_STYLES, ENTER_STYLES, EXIT_STYLES, LOOP_STYLES, type StyleMeta } from './preset-catalog.ts'

export interface FrameSize {
  width: number
  height: number
}

/** Partial pose contribution emitted by one clip evaluation step. */
export interface ClipPoseDelta {
  dx?: number
  dy?: number
  scaleX?: number
  scaleY?: number
  rotation?: number
  skewX?: number
  skewY?: number
  rotateX?: number
  rotateY?: number
  opacity?: number
  blur?: number
  strokeStart?: number
  strokeEnd?: number
  clip?: ClipRevealPose
}

const TWO_PI = Math.PI * 2

/** Default split unit for a clip style (e.g. 'words' for wordRise, 'chars' for typewriter). */
export function defaultSplitForStyle(style: EnterStyleId | ExitStyleId): TextSplitUnit {
  if (style === 'wordRise') return 'words'
  if (
    style === 'typewriter' ||
    style === 'letterDrop' ||
    style === 'waveIn' ||
    style === 'glitchIn' ||
    style === 'letterFall'
  )
    return 'chars'
  return 'none'
}

/** Whether a style clips each kinetic text unit to its own line box. */
export function clipsLineForStyle(style: EnterStyleId | ExitStyleId): boolean {
  return style === 'wordRise'
}

/** Pure evaluator for one `EnterClip` at eased progress `easedP` and raw progress `rawP` in `[0, 1]`. */
export function evalEnterStyle(easedP: number, rawP: number, clip: EnterClip, frameSize: FrameSize): ClipPoseDelta {
  const inv = 1 - easedP
  const intensity = clip.intensity ?? 1
  const fadeRamp = clamp01(rawP / 0.45)

  switch (clip.style) {
    case 'fadeIn':
      return { opacity: clamp01(easedP) }
    case 'slideIn': {
      const [vx, vy] = enterOriginVector(clip.direction ?? 'up', clip.distancePct ?? 10, frameSize)
      return { dx: vx * inv, dy: vy * inv, opacity: fadeRamp }
    }
    case 'popIn': {
      const s = Math.max(0, 1 - 0.28 * intensity * inv)
      return { scaleX: s, scaleY: s, opacity: fadeRamp }
    }
    case 'springPop': {
      const s = Math.max(0, 1 - 0.42 * intensity * inv)
      return { scaleX: s, scaleY: s, opacity: fadeRamp }
    }
    case 'elasticPop': {
      const s = Math.max(0, 1 - 0.48 * intensity * inv)
      return { scaleX: s, scaleY: s, opacity: fadeRamp }
    }
    case 'bounceIn': {
      const s = Math.max(0, 1 - 0.3 * intensity * inv)
      return {
        dy: -frameSize.height * 0.1 * intensity * inv,
        scaleX: s,
        scaleY: s,
        opacity: fadeRamp,
      }
    }
    case 'zoomIn': {
      const s = Math.max(0, 1 + 0.35 * intensity * inv)
      return { scaleX: s, scaleY: s, opacity: clamp01(easedP) }
    }
    case 'blurIn':
      return {
        blur: Math.max(0, 18 * intensity * inv),
        scaleX: 1 + 0.04 * inv,
        scaleY: 1 + 0.04 * inv,
        opacity: clamp01(easedP),
      }
    case 'flipIn': {
      const dir = clip.direction ?? 'up'
      const horizontal = dir === 'left' || dir === 'right'
      const sign = dir === 'down' || dir === 'right' ? 1 : -1
      return horizontal
        ? { rotateY: sign * 75 * inv, opacity: fadeRamp }
        : { rotateX: sign * 75 * inv, opacity: fadeRamp }
    }
    case 'swingIn':
      return { rotation: -22 * intensity * inv, dy: -16 * intensity * inv, opacity: fadeRamp }
    case 'skewSlide': {
      const dir = clip.direction ?? 'left'
      const [vx, vy] = enterOriginVector(dir, clip.distancePct ?? 14, frameSize)
      const sign = dir === 'right' || dir === 'downRight' || dir === 'upRight' ? -1 : 1
      return { dx: vx * inv, dy: vy * inv, skewX: sign * 16 * intensity * inv, opacity: fadeRamp }
    }
    case 'dropIn': {
      const dist = ((clip.distancePct ?? 18) / 100) * frameSize.height * intensity
      return { dy: -dist * inv, opacity: fadeRamp }
    }
    case 'wipeReveal':
      return {
        clip: { kind: 'wipe', direction: cardinalDirection(clip.direction ?? 'right'), progress: clamp01(easedP) },
      }
    case 'irisReveal':
      return { clip: { kind: 'iris', progress: clamp01(easedP) } }
    case 'blindsReveal': {
      const dir = clip.direction ?? 'right'
      const orient = dir === 'up' || dir === 'down' ? 'horizontal' : 'vertical'
      return {
        clip: {
          kind: 'blinds',
          direction: orient,
          count: Math.max(3, Math.round(6 * intensity)),
          progress: clamp01(easedP),
        },
      }
    }
    case 'strokeDraw':
      return { strokeStart: 0, strokeEnd: clamp01(easedP) }
    case 'glitchIn': {
      const jitter = rawP < 1 ? Math.sin(rawP * 47) * 14 * intensity * (1 - rawP) : 0
      const flicker = rawP < 0.15 ? 0 : rawP > 0.85 ? 1 : rawP % 0.18 < 0.04 ? 0.35 : 1
      return { dx: jitter, opacity: flicker }
    }
    case 'typewriter':
    case 'letterDrop':
    case 'wordRise':
    case 'waveIn':
      return { opacity: clamp01(easedP) }
  }
}

/** Pure evaluator for one `LoopClip` at periodic cycle phase `phase` in `[0, 1)`. */
export function evalLoopStyle(phase: number, clip: LoopClip): ClipPoseDelta {
  const u = ((phase % 1) + 1) % 1
  const intensity = clip.intensity ?? 1

  switch (clip.style) {
    case 'pulse': {
      const s = 1 + 0.08 * intensity * Math.sin(TWO_PI * u)
      return { scaleX: s, scaleY: s }
    }
    case 'float':
      return { dy: -10 * intensity * Math.sin(TWO_PI * u) }
    case 'breathe': {
      const wave = 0.5 - 0.5 * Math.cos(TWO_PI * u)
      const s = 1 + 0.045 * intensity * wave
      return { scaleX: s, scaleY: s, opacity: Math.max(0.2, 1 - 0.08 * intensity * wave) }
    }
    case 'wiggle':
      return { rotation: 8 * intensity * Math.sin(4 * Math.PI * u) * Math.sin(Math.PI * u) }
    case 'shake':
      return { dx: 10 * intensity * Math.sin(6 * Math.PI * u) * Math.sin(Math.PI * u) }
    case 'jello': {
      const env = Math.sin(Math.PI * u)
      const osc = Math.sin(4 * Math.PI * u) * env
      const sx = Math.max(0.5, 1 + 0.08 * intensity * osc)
      return { skewX: 10 * intensity * osc, scaleX: sx, scaleY: 1 / sx }
    }
    case 'spin': {
      const dir = clip.direction === 'left' ? -1 : 1
      return { rotation: dir * 360 * u }
    }
    case 'heartbeat': {
      let bump = 0
      if (u < 0.16) bump = Math.sin((u / 0.16) * Math.PI)
      else if (u >= 0.22 && u < 0.38) bump = 0.72 * Math.sin(((u - 0.22) / 0.16) * Math.PI)
      const s = 1 + 0.12 * intensity * bump
      return { scaleX: s, scaleY: s }
    }
    case 'pendulum':
      return { rotation: 14 * intensity * Math.sin(TWO_PI * u) }
    case 'shimmer': {
      const wave = 0.5 - 0.5 * Math.cos(TWO_PI * u)
      return { opacity: Math.max(0.15, 1 - 0.35 * intensity * wave) }
    }
  }
}

/** Pure evaluator for one `ExitClip` at eased progress `easedP` and raw progress `rawP` in `[0, 1]`. */
export function evalExitStyle(easedP: number, rawP: number, clip: ExitClip, frameSize: FrameSize): ClipPoseDelta {
  const intensity = clip.intensity ?? 1
  const fadeOut = clamp01(1 - (rawP - 0.35) / 0.65)

  switch (clip.style) {
    case 'fadeOut':
      return { opacity: clamp01(1 - easedP) }
    case 'slideOut': {
      const [vx, vy] = exitDestinationVector(clip.direction ?? 'down', clip.distancePct ?? 10, frameSize)
      return { dx: vx * easedP, dy: vy * easedP, opacity: fadeOut }
    }
    case 'popOut':
      return {
        scaleX: Math.max(0, 1 - 0.28 * intensity * easedP),
        scaleY: Math.max(0, 1 - 0.28 * intensity * easedP),
        opacity: fadeOut,
      }
    case 'zoomOut':
      return {
        scaleX: 1 + 0.4 * intensity * easedP,
        scaleY: 1 + 0.4 * intensity * easedP,
        opacity: clamp01(1 - easedP),
      }
    case 'blurOut':
      return { blur: Math.max(0, 18 * intensity * easedP), opacity: clamp01(1 - easedP) }
    case 'flipOut': {
      const dir = clip.direction ?? 'down'
      const horizontal = dir === 'left' || dir === 'right'
      const sign = dir === 'down' || dir === 'right' ? 1 : -1
      return horizontal
        ? { rotateY: sign * 75 * easedP, opacity: fadeOut }
        : { rotateX: sign * 75 * easedP, opacity: fadeOut }
    }
    case 'wipeHide':
      return {
        clip: {
          kind: 'wipe',
          direction: oppositeCardinal(cardinalDirection(clip.direction ?? 'left')),
          progress: clamp01(1 - easedP),
        },
      }
    case 'irisHide':
      return { clip: { kind: 'iris', progress: clamp01(1 - easedP) } }
    case 'strokeErase':
      return { strokeStart: clamp01(easedP), strokeEnd: 1 }
    case 'letterFall':
      return { opacity: clamp01(1 - easedP) }
  }
}

/** Per-glyph delta for kinetic text enter or exit styles. */
export function evalKineticGlyph(
  kind: 'enter' | 'exit',
  style: EnterStyleId | ExitStyleId,
  easedP: number,
  rawP: number,
  unitIndex: number,
  intensity: number,
  direction: Direction | undefined,
  distancePct: number | undefined,
  frameSize: FrameSize,
  layerBox: Rect,
): Partial<GlyphPose> {
  const inv = 1 - easedP
  const fontScale = Math.max(18, Math.min(72, layerBox.height * 0.45))

  if (kind === 'enter') {
    switch (style) {
      case 'typewriter':
        return { opacity: rawP > 0 ? 1 : 0 }
      case 'letterDrop':
        return {
          dy: -fontScale * 0.85 * intensity * inv,
          rotation: -10 * intensity * inv,
          opacity: clamp01(rawP / 0.4),
        }
      case 'wordRise':
        return { dy: fontScale * 1.15 * intensity * inv, opacity: clamp01(rawP / 0.35) }
      case 'waveIn':
        return {
          dy: Math.sin(rawP * Math.PI + unitIndex * 0.35) * -fontScale * 0.5 * intensity * (1 - rawP),
          scale: Math.max(0.01, 1 - 0.15 * inv),
          opacity: clamp01(rawP / 0.45),
        }
      case 'glitchIn': {
        const seed = Math.sin((unitIndex + 1) * 19.37 + rawP * 53)
        return {
          dx: rawP < 1 ? seed * 10 * intensity * (1 - rawP) : 0,
          opacity: rawP <= 0 ? 0 : rawP >= 0.85 ? 1 : seed > -0.35 ? 1 : 0.2,
        }
      }
      case 'slideIn': {
        const [vx, vy] = enterOriginVector(direction ?? 'up', distancePct ?? 6, frameSize)
        return { dx: vx * inv, dy: vy * inv, opacity: clamp01(rawP / 0.45) }
      }
      case 'popIn':
      case 'springPop':
      case 'elasticPop':
        return { scale: Math.max(0.01, 1 - 0.35 * intensity * inv), opacity: clamp01(rawP / 0.4) }
      default:
        return { opacity: clamp01(easedP) }
    }
  }

  // Exit kinetic glyph
  switch (style) {
    case 'letterFall':
      return {
        dy: fontScale * 1.1 * intensity * easedP,
        rotation: (unitIndex % 2 === 0 ? 1 : -1) * 14 * intensity * easedP,
        opacity: clamp01(1 - rawP),
      }
    case 'slideOut': {
      const [vx, vy] = exitDestinationVector(direction ?? 'down', distancePct ?? 6, frameSize)
      return { dx: vx * easedP, dy: vy * easedP, opacity: clamp01(1 - rawP) }
    }
    case 'popOut':
      return { scale: Math.max(0.01, 1 - 0.35 * intensity * easedP), opacity: clamp01(1 - rawP) }
    default:
      return { opacity: clamp01(1 - easedP) }
  }
}

/** Merges one `ClipPoseDelta` into a mutable `LayerPose` using strict add/multiply/intersect composition rules. */
export function applyClipDelta(pose: LayerPose, delta: ClipPoseDelta): void {
  if (delta.dx !== undefined) pose.dx += delta.dx
  if (delta.dy !== undefined) pose.dy += delta.dy
  if (delta.rotation !== undefined) pose.rotation += delta.rotation
  if (delta.skewX !== undefined) pose.skewX += delta.skewX
  if (delta.skewY !== undefined) pose.skewY += delta.skewY
  if (delta.rotateX !== undefined) pose.rotateX += delta.rotateX
  if (delta.rotateY !== undefined) pose.rotateY += delta.rotateY
  if (delta.blur !== undefined) pose.blur = Math.max(0, pose.blur + delta.blur)
  if (delta.scaleX !== undefined) pose.scaleX *= delta.scaleX
  if (delta.scaleY !== undefined) pose.scaleY *= delta.scaleY
  if (delta.opacity !== undefined) pose.opacity = clamp01(pose.opacity * delta.opacity)
  if (delta.strokeStart !== undefined) pose.strokeStart = Math.max(pose.strokeStart, clamp01(delta.strokeStart))
  if (delta.strokeEnd !== undefined) pose.strokeEnd = Math.min(pose.strokeEnd, clamp01(delta.strokeEnd))
  if (delta.clip) pose.clips.push(delta.clip)
}

/** Starting offset vector (in design px) for an entrance moving toward `direction` (e.g. 'up' enters from below). */
export function enterOriginVector(direction: Direction, distancePct: number, frame: FrameSize): [number, number] {
  const dx = (distancePct / 100) * frame.width
  const dy = (distancePct / 100) * frame.height
  const diag = Math.SQRT1_2
  switch (direction) {
    case 'up':
      return [0, dy]
    case 'down':
      return [0, -dy]
    case 'left':
      return [dx, 0]
    case 'right':
      return [-dx, 0]
    case 'upLeft':
      return [dx * diag, dy * diag]
    case 'upRight':
      return [-dx * diag, dy * diag]
    case 'downLeft':
      return [dx * diag, -dy * diag]
    case 'downRight':
      return [-dx * diag, -dy * diag]
  }
}

/** Ending offset vector (in design px) for an exit moving toward `direction`. */
export function exitDestinationVector(direction: Direction, distancePct: number, frame: FrameSize): [number, number] {
  const [ox, oy] = enterOriginVector(direction, distancePct, frame)
  return [-ox, -oy]
}

function cardinalDirection(direction: Direction): 'up' | 'down' | 'left' | 'right' {
  if (direction === 'up' || direction === 'upLeft' || direction === 'upRight') return 'up'
  if (direction === 'down' || direction === 'downLeft' || direction === 'downRight') return 'down'
  return direction
}

function oppositeCardinal(dir: 'up' | 'down' | 'left' | 'right'): 'up' | 'down' | 'left' | 'right' {
  if (dir === 'up') return 'down'
  if (dir === 'down') return 'up'
  if (dir === 'left') return 'right'
  return 'left'
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return v === Infinity ? 1 : 0
  return v <= 0 ? 0 : v >= 1 ? 1 : v
}
