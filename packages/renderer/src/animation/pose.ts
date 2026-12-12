// Pure evaluated animation pose types for a frame and its layers (ADR-0027).
import type { TextSplitUnit } from '@dazbee/schema'

/** Evaluation mode: 'edit' settles enter/loop/exit presets for clean editing; 'live' runs full animation. */
export type EvaluationMode = 'edit' | 'live'

/** One geometric clip reveal applied to a layer; multiple reveals intersect cleanly. */
export type ClipRevealPose =
  | { kind: 'wipe'; direction: 'up' | 'down' | 'left' | 'right'; progress: number }
  | { kind: 'iris'; progress: number }
  | { kind: 'blinds'; direction: 'horizontal' | 'vertical'; count: number; progress: number }

/** Per-unit animated delta for kinetic typography (chars, words, or lines). */
export interface GlyphPose {
  dx: number
  dy: number
  scale: number
  rotation: number
  opacity: number
}

/** One UTF-16 character span in a text layer's string. */
export interface TextUnitRange {
  start: number
  end: number
}

/** Evaluated animation state for one layer at a specific timestamp. */
export interface LayerPose {
  /** False when the timestamp falls outside the layer's active span [trimStart, trimEnd]. */
  visible: boolean
  dx: number
  dy: number
  scaleX: number
  scaleY: number
  /** 2D Z-rotation delta in degrees. */
  rotation: number
  skewX: number
  skewY: number
  /** Simulated 3D perspective pitch/yaw in degrees. */
  rotateX: number
  rotateY: number
  /** Normalized transform pivot inside the layer's box (default 0.5, 0.5). */
  originX: number
  originY: number
  /** Multiplicative opacity factor in [0, 1]. */
  opacity: number
  /** Additive Gaussian blur radius in design pixels. */
  blur: number
  /** Visible start fraction along stroked outlines [0, 1]. */
  strokeStart: number
  /** Visible end fraction along stroked outlines [0, 1]. */
  strokeEnd: number
  /** Stacked clip reveals intersected in order. */
  clips: ClipRevealPose[]
  /** Split granularity when kinetic text poses are active. */
  glyphUnit?: TextSplitUnit
  /** UTF-16 ranges corresponding 1:1 with `glyphPoses`. */
  glyphRanges?: readonly TextUnitRange[]
  /** Evaluated pose per text unit. */
  glyphPoses?: GlyphPose[]
  /** When true, clips each kinetic text glyph to its line box (e.g. Word Rise). */
  clipLines?: boolean
}

/** Evaluated poses for every animated or trimmed layer in a frame, keyed by layer id. */
export type FramePose = ReadonlyMap<string, LayerPose>

const EPSILON = 1e-4

/** Creates a neutral identity pose (visible, no offset/scale/rotation/blur/reveals). */
export function identityPose(origin?: { x: number; y: number }): LayerPose {
  return {
    visible: true,
    dx: 0,
    dy: 0,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    skewX: 0,
    skewY: 0,
    rotateX: 0,
    rotateY: 0,
    originX: origin?.x ?? 0.5,
    originY: origin?.y ?? 0.5,
    opacity: 1,
    blur: 0,
    strokeStart: 0,
    strokeEnd: 1,
    clips: [],
  }
}

/** Neutral identity pose for one kinetic text unit. */
export function identityGlyphPose(): GlyphPose {
  return { dx: 0, dy: 0, scale: 1, rotation: 0, opacity: 1 }
}

/** Whether a pose makes no visual change to the static layer (allows zero-overhead fast path). */
export function isIdentityPose(pose: LayerPose | undefined): boolean {
  if (!pose) return true
  if (!pose.visible) return false
  if (pose.clips.length > 0) return false
  if (pose.glyphPoses && pose.glyphPoses.length > 0) return false
  return (
    Math.abs(pose.dx) < EPSILON &&
    Math.abs(pose.dy) < EPSILON &&
    Math.abs(pose.scaleX - 1) < EPSILON &&
    Math.abs(pose.scaleY - 1) < EPSILON &&
    Math.abs(pose.rotation) < EPSILON &&
    Math.abs(pose.skewX) < EPSILON &&
    Math.abs(pose.skewY) < EPSILON &&
    Math.abs(pose.rotateX) < EPSILON &&
    Math.abs(pose.rotateY) < EPSILON &&
    Math.abs(pose.opacity - 1) < EPSILON &&
    Math.abs(pose.blur) < EPSILON &&
    pose.strokeStart <= EPSILON &&
    pose.strokeEnd >= 1 - EPSILON
  )
}

/** Whether a pose requires re-recording internal geometry (stroke trim or kinetic glyphs) instead of reusing cached SkPicture. */
export function requiresContentRedraw(pose: LayerPose | undefined): boolean {
  if (!pose) return false
  return pose.strokeStart > EPSILON || pose.strokeEnd < 1 - EPSILON || (pose.glyphPoses?.length ?? 0) > 0
}

/** Combines a glyph delta into `target` in place (offsets/rotation add; scale/opacity multiply). */
export function mergeGlyphPose(target: GlyphPose, delta: Partial<GlyphPose>): void {
  if (delta.dx !== undefined) target.dx += delta.dx
  if (delta.dy !== undefined) target.dy += delta.dy
  if (delta.rotation !== undefined) target.rotation += delta.rotation
  if (delta.scale !== undefined) target.scale *= delta.scale
  if (delta.opacity !== undefined) target.opacity = Math.max(0, Math.min(1, target.opacity * delta.opacity))
}
