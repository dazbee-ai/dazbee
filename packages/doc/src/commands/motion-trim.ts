// Pure active-span clamping, expansion, and trim alignment helpers for layer motion commands.
import {
  type AudioClip,
  type Design,
  type FrameTimeline,
  type LayerMotion,
  MAX_TIMELINE_DURATION,
  MIN_TIMELINE_DURATION,
  type MotionClip,
  type MotionPath,
  resolveFrameTimeline,
} from '@dazbee/schema'

import { childrenOf } from '../children.ts'
import type { StoreWrite } from '../store.ts'

/** Shortest allowed layer active visibility span, in seconds. */
export const MIN_TRIM_SPAN = 0.05

/** Threshold below which a near-zero `trimStart` snaps cleanly back to frame start (`0`). */
export const ZERO_TRIM_SNAP = 0.005

/** Shortest retained audio clip duration when clamping a stranded audio clip inside a shortened frame. */
const MIN_CLAMPED_AUDIO_DURATION = 0.1

export function roundTime(v: number): number {
  return Math.round(v * 1000) / 1000
}

export function clampTime(v: number, min: number, max: number): number {
  return roundTime(Math.max(min, Math.min(max, v)))
}

export function clipBoundsOf(clip: MotionClip): { start: number; end: number } {
  const rawEnd =
    clip.kind === 'loop' && clip.end !== undefined
      ? Math.max(clip.start + clip.duration, clip.end)
      : clip.start + clip.duration
  return {
    start: Math.max(0, Math.min(MAX_TIMELINE_DURATION, clip.start)),
    end: Math.max(MIN_TRIM_SPAN, Math.min(MAX_TIMELINE_DURATION, rawEnd)),
  }
}

/**
 * Auto-expands explicit `trimStart`/`trimEnd` when any clip or path extends beyond the layer's
 * active span, and carries any other exit clips anchored at the old end along with the expansion.
 */
export function expandMotionSpans(motion: LayerMotion, frameDur: number, editedClipId?: string): LayerMotion {
  let minClipStart = Infinity
  let maxEnd = 0
  for (const clip of motion.clips) {
    const b = clipBoundsOf(clip)
    if (b.start < minClipStart) minClipStart = b.start
    if (b.end > maxEnd) maxEnd = b.end
  }
  if (motion.path) {
    const ps = Math.max(0, Math.min(MAX_TIMELINE_DURATION, motion.path.start))
    const pe = Math.min(MAX_TIMELINE_DURATION, ps + motion.path.duration)
    if (ps > 0 && ps < minClipStart) minClipStart = ps
    if (pe > maxEnd) maxEnd = pe
  }
  if (!Number.isFinite(minClipStart) && maxEnd <= 0) return motion
  let trimStart = motion.trimStart
  let trimEnd = motion.trimEnd
  const oldEnd = trimEnd ?? frameDur
  if (trimStart !== undefined && minClipStart < trimStart) {
    const expandedStart = roundTime(minClipStart)
    trimStart = expandedStart <= ZERO_TRIM_SNAP ? undefined : expandedStart
  }
  if (trimEnd !== undefined && maxEnd > trimEnd) {
    trimEnd = clampTime(maxEnd, MIN_TRIM_SPAN, MAX_TIMELINE_DURATION)
  }
  const newEnd = Math.min(MAX_TIMELINE_DURATION, roundTime(Math.max(oldEnd, maxEnd)))
  const effStart = trimStart ?? 0
  const clips =
    newEnd > oldEnd + 1e-6
      ? motion.clips.map((clip): MotionClip => {
          if (clip.kind !== 'exit' || clip.id === editedClipId) return clip
          if (Math.abs(clip.start + clip.duration - oldEnd) > 0.05) return clip
          const maxStart = Math.max(effStart, newEnd - MIN_TRIM_SPAN)
          const start = clampTime(newEnd - clip.duration, effStart, maxStart)
          return { ...clip, start }
        })
      : motion.clips
  const next: LayerMotion = { ...motion, clips }
  if (trimStart === undefined) delete next.trimStart
  else next.trimStart = trimStart
  if (trimEnd !== undefined) next.trimEnd = trimEnd
  return next
}

/** Latest timestamp (seconds, clamped to `MAX_TIMELINE_DURATION`) reached by any clip, path, or `trimEnd`. */
export function requiredFrameDurationOf(motion: LayerMotion): number {
  let maxEnd = motion.trimEnd ?? 0
  for (const clip of motion.clips) {
    maxEnd = Math.max(maxEnd, clipBoundsOf(clip).end)
  }
  if (motion.path) {
    maxEnd = Math.max(maxEnd, Math.min(MAX_TIMELINE_DURATION, motion.path.start + motion.path.duration))
  }
  return Math.min(MAX_TIMELINE_DURATION, roundTime(maxEnd))
}

/** Keeps clips & motion path aligned inside `[effStart, effEnd]` when trimming or sliding a layer's active span. */
export function adjustMotionForTrim(
  clips: readonly MotionClip[],
  path: MotionPath | undefined,
  oldStart: number,
  oldEnd: number,
  effStart: number,
  effEnd: number,
  frameDur: number,
): { clips: MotionClip[]; path?: MotionPath } {
  if (Math.abs(effStart - oldStart) < 1e-6 && Math.abs(effEnd - oldEnd) < 1e-6) {
    return { clips: [...clips], ...(path ? { path } : {}) }
  }
  const delta = effStart - oldStart
  const isPureSlide =
    Math.abs(delta) > 1e-6 &&
    Math.abs(effEnd - effStart - (oldEnd - oldStart)) < 1e-3 &&
    Math.abs(effEnd - oldEnd) > 1e-6
  const spanEnd = Math.min(MAX_TIMELINE_DURATION, Math.max(effStart + MIN_TRIM_SPAN, effEnd))
  const maxStart = Math.max(effStart, roundTime(spanEnd - MIN_TRIM_SPAN))

  const nextClips = clips.map((clip): MotionClip => {
    if (isPureSlide) {
      const shiftedStart = clampTime(clip.start + delta, effStart, Math.min(maxStart, frameDur))
      const maxDur = Math.max(MIN_TRIM_SPAN, roundTime(spanEnd - shiftedStart))
      const duration = clampTime(clip.duration, MIN_TRIM_SPAN, maxDur)
      if (clip.kind === 'loop' && clip.end !== undefined) {
        return {
          ...clip,
          start: shiftedStart,
          duration,
          end: clampTime(clip.end + delta, shiftedStart + MIN_TRIM_SPAN, Math.min(spanEnd, frameDur)),
        }
      }
      return { ...clip, start: shiftedStart, duration }
    }
    if (clip.kind === 'enter') {
      const anchoredStart = Math.abs(clip.start - oldStart) <= 0.05
      if (anchoredStart || clip.start < effStart) {
        const start = clampTime(effStart, effStart, maxStart)
        const maxDur = Math.max(MIN_TRIM_SPAN, roundTime(spanEnd - start))
        const duration = clampTime(clip.duration, MIN_TRIM_SPAN, maxDur)
        return { ...clip, start, duration }
      }
      return clampClipToSpan(clip, effStart, spanEnd)
    }
    if (clip.kind === 'exit') {
      const anchoredEnd = Math.abs(clip.start + clip.duration - oldEnd) <= 0.05
      if (anchoredEnd || clip.start + clip.duration > spanEnd) {
        const start = clampTime(spanEnd - clip.duration, effStart, maxStart)
        const maxDur = Math.max(MIN_TRIM_SPAN, roundTime(spanEnd - start))
        const duration = clampTime(clip.duration, MIN_TRIM_SPAN, maxDur)
        return { ...clip, start, duration }
      }
      return clampClipToSpan(clip, effStart, spanEnd)
    }
    return clampClipToSpan(clip, effStart, spanEnd)
  })

  let nextPath = path
  if (path) {
    const rawStart = isPureSlide
      ? path.start + delta
      : Math.abs(path.start - oldStart) <= 0.05 || path.start < effStart
        ? effStart
        : path.start
    const start = clampTime(rawStart, effStart, Math.min(maxStart, frameDur))
    const maxDur = Math.max(MIN_TRIM_SPAN, roundTime(spanEnd - start))
    const duration = clampTime(path.duration, MIN_TRIM_SPAN, maxDur)
    if (start !== path.start || duration !== path.duration) {
      nextPath = { ...path, start, duration }
    }
  }
  return { clips: nextClips, ...(nextPath ? { path: nextPath } : {}) }
}

/** Clamps an audio clip's start, duration, and fade ramps so it fits cleanly within `[0, maxDuration]`. */
export function clampAudioClipToDuration(clip: AudioClip, maxDuration: number): AudioClip {
  const minSpan = Math.min(MIN_CLAMPED_AUDIO_DURATION, maxDuration)
  const maxStart = Math.max(0, roundTime(maxDuration - minSpan))
  const start = clampTime(clip.start, 0, maxStart)
  const maxClipDur = Math.max(MIN_TRIM_SPAN, roundTime(maxDuration - start))
  const duration = clampTime(clip.duration, MIN_TRIM_SPAN, maxClipDur)
  const maxFade = roundTime(duration / 2)
  const fadeIn = Math.min(clip.fadeIn, maxFade)
  const fadeOut = Math.min(clip.fadeOut, maxFade)
  if (start === clip.start && duration === clip.duration && fadeIn === clip.fadeIn && fadeOut === clip.fadeOut) {
    return clip
  }
  return { ...clip, start, duration, fadeIn, fadeOut }
}

/** Clamps a layer's active span, clips, and motion path so nothing overflows `[0, maxDuration]`. */
export function clampMotionToDuration(motion: LayerMotion, maxDuration: number): LayerMotion {
  const clampedEnd = motion.trimEnd !== undefined ? Math.min(motion.trimEnd, maxDuration) : undefined
  const effEnd = clampedEnd ?? maxDuration
  const maxStart = Math.max(0, roundTime(effEnd - MIN_TRIM_SPAN))
  const clampedStart = motion.trimStart !== undefined ? Math.min(motion.trimStart, maxStart) : undefined
  const effStart = clampedStart ?? 0
  let changed = clampedStart !== motion.trimStart || clampedEnd !== motion.trimEnd

  const nextClips = motion.clips.map((clip): MotionClip => {
    if (clip.kind === 'exit') {
      if (clip.start + clip.duration <= effEnd + 1e-6 && clip.start >= effStart - 1e-6) return clip
      const start = clampTime(effEnd - clip.duration, effStart, maxStart)
      const maxDur = Math.max(MIN_TRIM_SPAN, roundTime(effEnd - start))
      const duration = clampTime(clip.duration, MIN_TRIM_SPAN, maxDur)
      changed = true
      return { ...clip, start, duration }
    }
    if (clip.kind === 'loop') {
      const start =
        clip.start > maxStart ? clampTime(Math.min(maxStart, effEnd - clip.duration), effStart, maxStart) : clip.start
      const maxDur = Math.max(MIN_TRIM_SPAN, roundTime(effEnd - start))
      const duration = clip.duration > maxDur ? clampTime(clip.duration, MIN_TRIM_SPAN, maxDur) : clip.duration
      const end =
        clip.end !== undefined && clip.end > effEnd ? clampTime(effEnd, start + MIN_TRIM_SPAN, effEnd) : clip.end
      if (start === clip.start && duration === clip.duration && end === clip.end) return clip
      changed = true
      return { ...clip, start, duration, ...(end !== undefined ? { end } : {}) }
    }
    const start =
      clip.start > maxStart ? clampTime(Math.min(maxStart, effEnd - clip.duration), effStart, maxStart) : clip.start
    const maxDur = Math.max(MIN_TRIM_SPAN, roundTime(effEnd - start))
    const duration = clip.duration > maxDur ? clampTime(clip.duration, MIN_TRIM_SPAN, maxDur) : clip.duration
    if (start === clip.start && duration === clip.duration) return clip
    changed = true
    return { ...clip, start, duration }
  })

  let nextPath = motion.path
  if (motion.path) {
    const start =
      motion.path.start > maxStart
        ? clampTime(Math.min(maxStart, effEnd - motion.path.duration), effStart, maxStart)
        : motion.path.start
    const maxDur = Math.max(MIN_TRIM_SPAN, roundTime(effEnd - start))
    const duration =
      motion.path.duration > maxDur ? clampTime(motion.path.duration, MIN_TRIM_SPAN, maxDur) : motion.path.duration
    if (start !== motion.path.start || duration !== motion.path.duration) {
      changed = true
      nextPath = { ...motion.path, start, duration }
    }
  }

  if (!changed) return motion
  const next: LayerMotion = { ...motion, clips: nextClips }
  if (clampedStart !== undefined) next.trimStart = clampedStart
  if (clampedEnd !== undefined) next.trimEnd = clampedEnd
  if (nextPath !== undefined) next.path = nextPath
  return next
}

/**
 * Latest end timestamp (clamped to `[MIN_TIMELINE_DURATION, MAX_TIMELINE_DURATION]`) of a frame's
 * content when every visible non-group layer has an explicit active-span end (`trimEnd` on itself
 * or an ancestor). Returns `null` when the frame has no content or any visible layer spans the full frame.
 */
export function explicitContentEndOfFrame(
  design: Design,
  frameId: string,
  readMotion: (layerId: string) => LayerMotion | undefined,
  isLayerLive: (layerId: string) => boolean,
  audio: readonly AudioClip[],
): number | null {
  let maxEnd = 0
  let hasContent = false

  for (const clip of audio) {
    hasContent = true
    maxEnd = Math.max(maxEnd, clip.start + clip.duration)
  }

  const visit = (parentId: string, inheritedEnd: number | undefined): boolean => {
    for (const [id, node] of childrenOf(design, parentId)) {
      if (!isLayerLive(id) || node.props.visible === false) continue
      const motion = readMotion(id)
      const ownEnd = motion?.trimEnd
      const effectiveEnd =
        ownEnd !== undefined && inheritedEnd !== undefined ? Math.min(ownEnd, inheritedEnd) : (ownEnd ?? inheritedEnd)

      if (node.type === 'group') {
        const hasVisibleChild = childrenOf(design, id).some(
          ([cid, child]) => isLayerLive(cid) && child.props.visible !== false,
        )
        if (!hasVisibleChild) continue
        if (!visit(id, effectiveEnd)) return false
        if (effectiveEnd !== undefined) {
          hasContent = true
          maxEnd = Math.max(maxEnd, effectiveEnd)
        }
        continue
      }

      if (effectiveEnd === undefined) return false
      hasContent = true
      maxEnd = Math.max(maxEnd, effectiveEnd)
      if (motion) {
        for (const clip of motion.clips) {
          maxEnd = Math.max(maxEnd, Math.min(effectiveEnd, clipBoundsOf(clip).end))
        }
        if (motion.path) {
          maxEnd = Math.max(maxEnd, Math.min(effectiveEnd, motion.path.start + motion.path.duration))
        }
      }
      if (!visit(id, effectiveEnd)) return false
    }
    return true
  }

  if (!visit(frameId, undefined)) return null
  if (!hasContent) return null
  return clampTime(maxEnd, MIN_TIMELINE_DURATION, MAX_TIMELINE_DURATION)
}

/**
 * Shrinks a frame's timeline duration to match its latest explicit content end when every visible
 * layer has an explicit `trimEnd` (no full-frame untrimmed layer remains) and content ends earlier
 * than the current frame duration. Writes inside the caller's atomic transaction.
 */
export function shrinkFrameDurationToContent(
  w: Pick<StoreWrite, 'field' | 'has' | 'prop' | 'set'>,
  design: Design,
  frameId: string,
  audioOverride?: readonly AudioClip[],
): void {
  if (!design.frames[frameId]) return
  const liveTimeline = w.field('frame', frameId, 'timeline') as FrameTimeline | undefined
  const resolved = resolveFrameTimeline(liveTimeline)
  const audio = audioOverride ?? resolved.audio
  const target = explicitContentEndOfFrame(
    design,
    frameId,
    (id) => w.prop(id, 'motion') as LayerMotion | undefined,
    (id) => w.has('layer', id),
    audio,
  )
  if (target === null || target >= resolved.duration - 1e-6) return
  const next: FrameTimeline = {
    duration: target,
    fps: resolved.fps,
    loop: resolved.loop,
    ...(audio.length > 0 ? { audio: [...audio] } : {}),
  }
  w.set('frame', frameId, 'timeline', next)
}

function clampClipToSpan(clip: MotionClip, effStart: number, effEnd: number): MotionClip {
  const maxStart = Math.max(effStart, roundTime(effEnd - MIN_TRIM_SPAN))
  const start = clampTime(clip.start, effStart, maxStart)
  const maxDur = Math.max(MIN_TRIM_SPAN, roundTime(effEnd - start))
  const duration = clampTime(clip.duration, MIN_TRIM_SPAN, maxDur)
  if (clip.kind === 'loop' && clip.end !== undefined) {
    const end = clampTime(clip.end, start + MIN_TRIM_SPAN, effEnd)
    if (start === clip.start && duration === clip.duration && end === clip.end) return clip
    return { ...clip, start, duration, end }
  }
  if (start === clip.start && duration === clip.duration) return clip
  return { ...clip, start, duration }
}
