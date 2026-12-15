// Pure stateless frame animation evaluator: Pose = f(Scene, Timeline, t, mode) (ADR-0027).
import {
  type EnterClip,
  type ExitClip,
  type FrameTimeline,
  type LayerMotion,
  type LoopClip,
  type MotionClip,
  type MotionPath,
  resolveFrameTimeline,
  type StaggerSpec,
  type TextSplitUnit,
  type TransformClip,
} from '@dazbee/schema'

import type { Scene, SceneLayer } from '../scene.ts'
import { evalEase } from './eases.ts'
import { buildPathLut, samplePath } from './motion-path.ts'
import {
  type EvaluationMode,
  type FramePose,
  type GlyphPose,
  identityGlyphPose,
  identityPose,
  isIdentityPose,
  type LayerPose,
  mergeGlyphPose,
  type TextUnitRange,
} from './pose.ts'
import {
  applyClipDelta,
  clipsLineForStyle,
  defaultSplitForStyle,
  evalEnterStyle,
  evalExitStyle,
  evalKineticGlyph,
  evalLoopStyle,
  type FrameSize,
} from './presets.ts'
import { splitTextUnits, staggerOffsets, unitIndexForOffset } from './stagger.ts'

/** Optional precomputed text splits by layer id and split unit so hot loops avoid re-splitting. */
export type TextSplitCache = Map<string, { text: string; splits: Partial<Record<TextSplitUnit, TextUnitRange[]>> }>

const SPLIT_RANK: Record<TextSplitUnit, number> = { none: 0, lines: 1, words: 2, chars: 3 }
const DEFAULT_CHAR_STAGGER: StaggerSpec = { each: 0.03, from: 'start', seed: 1 }
const DEFAULT_WORD_STAGGER: StaggerSpec = { each: 0.06, from: 'start', seed: 1 }

const staggerCache = new WeakMap<StaggerSpec, Map<number, { delays: readonly number[]; maxDelay: number }>>()

/**
 * Evaluates every layer in `scene` at `timeSec` in `'edit'` or `'live'` mode.
 * - Active spans `[trimStart, trimEnd]` apply in BOTH modes (hiding off-time layers).
 * - In `'edit'` mode, all clips and motion paths settle at resting identity so layers stay aligned
 *   with selection bounds and hit testing while editing.
 * - In `'live'` mode, all clips and motion paths evaluate at `timeSec` with exact MP4 parity.
 */
export function evaluateFrame(
  scene: Scene,
  timeline: FrameTimeline | undefined,
  timeSec: number,
  mode: EvaluationMode,
  textSplits?: TextSplitCache,
): FramePose {
  const safeT = Number.isFinite(timeSec) ? timeSec : 0
  const { duration } = resolveFrameTimeline(timeline)
  const frameSize: FrameSize = { width: scene.width, height: scene.height }
  const poses = new Map<string, LayerPose>()
  visitLayers(scene.layers, frameSize, duration, safeT, mode, poses, textSplits)
  return poses
}

/**
 * Evaluates a single layer at `timeSec` against `frameSize` and `frameDuration`.
 * Returns `undefined` when the layer has no motion or evaluates cleanly to identity.
 */
export function evaluateLayer(
  layer: SceneLayer,
  frameSize: FrameSize,
  frameDuration: number,
  timeSec: number,
  mode: EvaluationMode,
  textSplits?: TextSplitCache,
): LayerPose | undefined {
  const motion = layer.props.motion
  if (!motion || motion.disabled) return undefined
  const safeT = Number.isFinite(timeSec) ? timeSec : 0
  const safeDur = Number.isFinite(frameDuration) && frameDuration >= 0 ? frameDuration : 0
  if (!isActiveAt(motion, safeT, safeDur)) {
    return { ...identityPose(motion.origin), visible: false }
  }
  if (mode === 'edit') return undefined
  const pose = identityPose(motion.origin)
  const trimEnd = motion.trimEnd ?? safeDur
  for (const clip of motion.clips) {
    if (clip.disabled) continue
    applyMotionClip(pose, layer, clip, frameSize, trimEnd, safeT, textSplits)
  }
  if (motion.path) {
    applyMotionPath(pose, motion.path, safeT)
  }
  return isIdentityPose(pose) ? undefined : pose
}

/**
 * Stateless single-shot hover-to-preview evaluator for a candidate clip without mutating the store.
 * Plays the clip ONCE from `0` to `clip.duration` and settles cleanly (never loops infinitely).
 */
export function evaluateClipPreview(
  layer: SceneLayer,
  clip: MotionClip,
  frameSize: FrameSize,
  elapsedSec: number,
  textSplits?: TextSplitCache,
): LayerPose {
  const pose = identityPose(layer.props.motion?.origin)
  const duration = Math.max(0.05, Number.isFinite(clip.duration) ? clip.duration : 0.05)
  const localT = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0)
  const previewClip: MotionClip =
    clip.kind === 'loop' ? { ...clip, start: 0, duration, repeat: 1, end: duration } : { ...clip, start: 0, duration }
  applyMotionClip(pose, layer, previewClip, frameSize, duration, localT, textSplits)
  return pose
}

/** Whether `timeSec` falls within a layer's active span `[trimStart, trimEnd]`. */
export function isActiveAt(motion: LayerMotion | undefined, timeSec: number, frameDuration: number): boolean {
  if (!motion || motion.disabled) return true
  if (!Number.isFinite(timeSec)) return false
  const start = motion.trimStart ?? 0
  const end = motion.trimEnd ?? frameDuration
  return timeSec >= start - 1e-4 && timeSec <= end + 1e-4
}

/**
 * Best timestamp to auto-jump the playhead to when clicking an off-time layer in the Layers panel:
 * inside `[trimStart, trimEnd]`, right after its latest enter clip settles (and before any exit clip).
 */
export function settledTimeOf(motion: LayerMotion | undefined, frameDuration: number): number {
  const maxDur = Math.max(0, frameDuration)
  const start = Math.max(0, Math.min(maxDur, motion?.trimStart ?? 0))
  const end = Math.max(start, Math.min(maxDur, motion?.trimEnd ?? maxDur))
  if (!motion || motion.clips.length === 0) return start
  let settled = start
  let earliestExit = end
  for (const clip of motion.clips) {
    if (clip.disabled) continue
    if (clip.kind === 'enter') settled = Math.max(settled, clip.start + clip.duration)
    if (clip.kind === 'exit') earliestExit = Math.min(earliestExit, clip.start)
  }
  const target = Math.min(settled, earliestExit)
  return Math.max(start, Math.min(end, target))
}

function visitLayers(
  layers: readonly SceneLayer[],
  frameSize: FrameSize,
  frameDuration: number,
  timeSec: number,
  mode: EvaluationMode,
  poses: Map<string, LayerPose>,
  textSplits?: TextSplitCache,
): void {
  for (const layer of layers) {
    const pose = evaluateLayer(layer, frameSize, frameDuration, timeSec, mode, textSplits)
    if (pose) poses.set(layer.id, pose)
    if (layer.children.length > 0) {
      visitLayers(layer.children, frameSize, frameDuration, timeSec, mode, poses, textSplits)
    }
  }
}

function applyMotionClip(
  pose: LayerPose,
  layer: SceneLayer,
  clip: MotionClip,
  frameSize: FrameSize,
  trimEnd: number,
  timeSec: number,
  textSplits?: TextSplitCache,
): void {
  switch (clip.kind) {
    case 'enter':
      applyEnterClip(pose, layer, clip, frameSize, timeSec, textSplits)
      return
    case 'loop':
      applyLoopClip(pose, clip, trimEnd, timeSec)
      return
    case 'exit':
      applyExitClip(pose, layer, clip, frameSize, timeSec, textSplits)
      return
    case 'transform':
      applyTransformClip(pose, clip, timeSec)
      return
  }
}

function applyEnterClip(
  pose: LayerPose,
  layer: SceneLayer,
  clip: EnterClip,
  frameSize: FrameSize,
  timeSec: number,
  textSplits?: TextSplitCache,
): void {
  const split = resolvedSplit(layer, clip.split, defaultSplitForStyle(clip.style))
  if (layer.type === 'text' && split !== 'none') {
    applyKineticClip(pose, layer, 'enter', clip, split, frameSize, timeSec, textSplits)
    return
  }
  if (timeSec < clip.start) {
    if (!clip.holdBefore) return
    const eased = evalEase(clip.ease, 0, clip.duration)
    applyClipDelta(pose, evalEnterStyle(eased, 0, clip, frameSize))
    return
  }
  if (!Number.isFinite(clip.duration) || clip.duration <= 0 || timeSec >= clip.start + clip.duration) return
  const rawP = clamp01((timeSec - clip.start) / clip.duration)
  const easedP = evalEase(clip.ease, rawP, clip.duration)
  applyClipDelta(pose, evalEnterStyle(easedP, rawP, clip, frameSize))
}

function applyLoopClip(pose: LayerPose, clip: LoopClip, trimEnd: number, timeSec: number): void {
  if (!Number.isFinite(clip.duration) || clip.duration <= 0) return
  if (timeSec < clip.start) return
  const loopEnd = clip.end !== undefined ? Math.min(clip.end, trimEnd) : trimEnd
  if (timeSec > loopEnd + 1e-6) return
  const elapsed = timeSec - clip.start
  const cycleIndex = Math.floor(elapsed / clip.duration)
  if (clip.repeat !== undefined && clip.repeat >= 0 && cycleIndex >= clip.repeat) return
  const rawPhase = (elapsed % clip.duration) / clip.duration
  const easedPhase = clip.ease === 'none' ? rawPhase : evalEase(clip.ease, rawPhase, clip.duration)
  applyClipDelta(pose, evalLoopStyle(easedPhase, clip))
}

function applyExitClip(
  pose: LayerPose,
  layer: SceneLayer,
  clip: ExitClip,
  frameSize: FrameSize,
  timeSec: number,
  textSplits?: TextSplitCache,
): void {
  const split = resolvedSplit(layer, clip.split, defaultSplitForStyle(clip.style))
  if (layer.type === 'text' && split !== 'none') {
    applyKineticClip(pose, layer, 'exit', clip, split, frameSize, timeSec, textSplits)
    return
  }
  if (timeSec < clip.start) return
  if (!Number.isFinite(clip.duration) || clip.duration <= 0 || timeSec >= clip.start + clip.duration) {
    if (!clip.holdAfter) return
    const eased = evalEase(clip.ease, 1, clip.duration)
    applyClipDelta(pose, evalExitStyle(eased, 1, clip, frameSize))
    return
  }
  const rawP = clamp01((timeSec - clip.start) / clip.duration)
  const easedP = evalEase(clip.ease, rawP, clip.duration)
  applyClipDelta(pose, evalExitStyle(easedP, rawP, clip, frameSize))
}

function applyTransformClip(pose: LayerPose, clip: TransformClip, timeSec: number): void {
  if (timeSec < clip.start) return
  let easedP: number
  if (!Number.isFinite(clip.duration) || clip.duration <= 0 || timeSec >= clip.start + clip.duration) {
    if (!clip.holdAfter) return
    easedP = 1
  } else {
    const rawP = clamp01((timeSec - clip.start) / clip.duration)
    easedP = evalEase(clip.ease, rawP, clip.duration)
  }
  applyClipDelta(pose, {
    dx: clip.dx * easedP,
    dy: clip.dy * easedP,
    scaleX: Math.max(0, 1 + (clip.scaleX - 1) * easedP),
    scaleY: Math.max(0, 1 + (clip.scaleY - 1) * easedP),
    rotation: clip.rotation * easedP,
    skewX: clip.skewX * easedP,
    skewY: clip.skewY * easedP,
    opacity: 1 + (clip.opacity - 1) * easedP,
    blur: clip.blur * easedP,
  })
}

function applyMotionPath(pose: LayerPose, path: MotionPath, timeSec: number): void {
  const lut = buildPathLut(path)
  let progress: number
  if (timeSec <= path.start) progress = 0
  else if (!Number.isFinite(path.duration) || path.duration <= 0 || timeSec >= path.start + path.duration) progress = 1
  else progress = evalEase(path.ease, clamp01((timeSec - path.start) / path.duration), path.duration)
  const sampled = samplePath(lut, progress)
  pose.dx += sampled.dx
  pose.dy += sampled.dy
  if (path.autoRotate) {
    pose.rotation += sampled.angleDeg + path.rotateOffset
  }
}

function applyKineticClip(
  pose: LayerPose,
  layer: Extract<SceneLayer, { type: 'text' }>,
  kind: 'enter' | 'exit',
  clip: EnterClip | ExitClip,
  unit: TextSplitUnit,
  frameSize: FrameSize,
  timeSec: number,
  textSplits?: TextSplitCache,
): void {
  const ranges = cachedSplit(layer.id, layer.props.text, unit, textSplits)
  if (ranges.length === 0) return

  const dur = Number.isFinite(clip.duration) && clip.duration > 0 ? clip.duration : 0
  // Check if clip is completely inactive (settled enter after end, or unstarted exit before start).
  if (kind === 'enter' && timeSec >= clip.start + dur) return
  if (kind === 'enter' && timeSec < clip.start && !(clip as EnterClip).holdBefore) return
  if (kind === 'exit' && timeSec < clip.start) return
  if (kind === 'exit' && timeSec >= clip.start + dur && !(clip as ExitClip).holdAfter) return

  const stagger = clip.stagger ?? (unit === 'chars' ? DEFAULT_CHAR_STAGGER : DEFAULT_WORD_STAGGER)
  const { delays, maxDelay } = cachedStaggerOffsets(ranges.length, stagger)
  // Keep `scaledMaxDelay + unitDuration <= dur` even for short clips (`dur < 0.133s`) so the last
  // unit finishes smoothly at `clip.start + dur` without snapping.
  const minUnitDuration = Math.min(dur, 0.04)
  const maxAllowedDelay = Math.max(0, Math.min(dur * 0.7, dur - minUnitDuration))
  const delayScale = maxDelay > maxAllowedDelay && maxDelay > 0 ? maxAllowedDelay / maxDelay : 1
  const scaledMaxDelay = maxDelay * delayScale
  const unitDuration = dur > 0 ? Math.max(1e-6, dur - scaledMaxDelay) : 0

  if (clipsLineForStyle(clip.style)) pose.clipLines = true
  const intensity = clip.intensity ?? 1
  const deltas: Partial<GlyphPose>[] = []

  for (let i = 0; i < ranges.length; i++) {
    const unitStart = clip.start + (delays[i] ?? 0) * delayScale
    const rawP = unitDuration > 0 ? clamp01((timeSec - unitStart) / unitDuration) : kind === 'enter' ? 0 : 1
    const easedP = evalEase(clip.ease, rawP, unitDuration || 0.04)
    deltas.push(
      evalKineticGlyph(
        kind,
        clip.style,
        easedP,
        rawP,
        i,
        intensity,
        clip.direction,
        clip.distancePct,
        frameSize,
        layer.props,
      ),
    )
  }

  composeKineticDeltas(pose, unit, ranges, deltas)
}

function composeKineticDeltas(
  pose: LayerPose,
  unit: TextSplitUnit,
  ranges: readonly TextUnitRange[],
  deltas: readonly Partial<GlyphPose>[],
): void {
  if (!pose.glyphPoses || !pose.glyphRanges || !pose.glyphUnit) {
    pose.glyphUnit = unit
    pose.glyphRanges = ranges
    pose.glyphPoses = ranges.map((_, i) => {
      const p = identityGlyphPose()
      mergeGlyphPose(p, deltas[i] as Partial<GlyphPose>)
      return p
    })
    return
  }
  if (pose.glyphUnit === unit && pose.glyphRanges.length === ranges.length) {
    for (let i = 0; i < ranges.length; i++) {
      mergeGlyphPose(pose.glyphPoses[i] as GlyphPose, deltas[i] as Partial<GlyphPose>)
    }
    return
  }
  if (SPLIT_RANK[unit] > SPLIT_RANK[pose.glyphUnit]) {
    // Incoming clip has finer granularity: promote existing coarser poses to the finer ranges.
    const prevRanges = pose.glyphRanges
    const prevPoses = pose.glyphPoses
    const promoted: GlyphPose[] = ranges.map((r, i) => {
      const prevIdx = unitIndexForOffset(prevRanges, r.start)
      const base = prevIdx >= 0 && prevPoses[prevIdx] ? { ...(prevPoses[prevIdx] as GlyphPose) } : identityGlyphPose()
      mergeGlyphPose(base, deltas[i] as Partial<GlyphPose>)
      return base
    })
    pose.glyphUnit = unit
    pose.glyphRanges = ranges
    pose.glyphPoses = promoted
    return
  }
  // Incoming clip has coarser granularity: compose each coarse delta onto every fine range inside it.
  for (let j = 0; j < pose.glyphRanges.length; j++) {
    const fineRange = pose.glyphRanges[j] as TextUnitRange
    const coarseIdx = unitIndexForOffset(ranges, fineRange.start)
    if (coarseIdx >= 0 && deltas[coarseIdx]) {
      mergeGlyphPose(pose.glyphPoses[j] as GlyphPose, deltas[coarseIdx] as Partial<GlyphPose>)
    }
  }
}

function cachedStaggerOffsets(count: number, spec: StaggerSpec): { delays: readonly number[]; maxDelay: number } {
  let byCount = staggerCache.get(spec)
  const hit = byCount?.get(count)
  if (hit) return hit
  const delays = staggerOffsets(count, spec)
  let maxDelay = 0
  for (let i = 0; i < delays.length; i++) {
    const d = delays[i] ?? 0
    if (d > maxDelay) maxDelay = d
  }
  const entry = { delays, maxDelay }
  if (!byCount) {
    byCount = new Map()
    staggerCache.set(spec, byCount)
  }
  byCount.set(count, entry)
  return entry
}

function cachedSplit(
  layerId: string,
  text: string,
  unit: TextSplitUnit,
  cache?: TextSplitCache,
): readonly TextUnitRange[] {
  if (!cache) return splitTextUnits(text, unit)
  let entry = cache.get(layerId)
  if (!entry || entry.text !== text) {
    entry = { text, splits: {} }
    cache.set(layerId, entry)
  }
  const hit = entry.splits[unit]
  if (hit) return hit
  const built = splitTextUnits(text, unit)
  entry.splits[unit] = built
  return built
}

function resolvedSplit(layer: SceneLayer, explicit: TextSplitUnit | undefined, fallback: TextSplitUnit): TextSplitUnit {
  if (layer.type !== 'text') return 'none'
  return explicit ?? fallback
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return v === Infinity ? 1 : 0
  return v <= 0 ? 0 : v >= 1 ? 1 : v
}
