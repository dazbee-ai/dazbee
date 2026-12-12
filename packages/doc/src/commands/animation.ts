// Layer-level motion, stackable clip, active-span trim, and linked-copy commands (ADR-0004, ADR-0027).
import { z } from 'zod'

import {
  DEFAULT_TIMELINE_FPS,
  type Design,
  frameIdOf,
  type FrameTimeline,
  hasLayerMotion,
  type Layer,
  LayerMotion,
  MAX_LAYER_CLIPS,
  MAX_TIMELINE_DURATION,
  MotionClip,
  NodeId,
  type Paint,
  resolveFrameTimeline,
} from '@dazbee/schema'

import { copiesOf } from '../links.ts'
import { sameValue } from '../same-value.ts'
import type { StoreWrite } from '../store.ts'
import { lockProblem, missingLayer } from './checks.ts'
import { defineCommand, strict } from './define.ts'
import { compactMotion, scaleMotion } from './motion-scale.ts'
import {
  adjustMotionForTrim,
  expandMotionSpans,
  MIN_TRIM_SPAN,
  requiredFrameDurationOf,
  roundTime,
  shrinkFrameDurationToContent,
  ZERO_TRIM_SNAP,
} from './motion-trim.ts'

/** Sets or clears `props.motion` on one or more layers. */
export const nodeSetMotion = defineCommand({
  name: 'node.setMotion',
  description:
    'Sets or clears motion settings (active span, stackable clips, and motion path) on one or more layers. It refuses a missing layer, a layer whose style is locked, and an inverted active span.',
  step: 'animate',
  batchable: true,
  input: z.strictObject({
    ids: NodeId.array().min(1).describe('The layers whose motion settings to update.'),
    motion: strict(LayerMotion)
      .nullable()
      .describe('The motion settings to apply, or null to clear all animation from the layers.'),
  }),
  check: ({ w, design }, { ids, motion }) => {
    const missing = missingLayer(design, ids)
    if (missing) return missing
    const locked = lockedStyleLayer(design, ids)
    if (locked) return locked
    if (motion) {
      if (new Set(motion.clips.map((c) => c.id)).size !== motion.clips.length) {
        return 'motion clip ids must be unique on a layer'
      }
      for (const id of ids) {
        const fid = frameIdOf(design, id)
        const frameDur = liveFrameDuration(w, fid)
        const rangeErr = trimRangeProblem(motion.trimStart, motion.trimEnd, frameDur)
        if (rangeErr) return rangeErr
      }
    }
    return undefined
  },
  apply: ({ w, design }, { ids, motion }) => {
    const expandedByFrame = new Map<string, { nodeId: string; requiredEnd: number }>()
    const shrinkCandidates = new Set<string>()
    for (const id of ids) {
      const fid = frameIdOf(design, id)
      const frameDur = liveFrameDuration(w, fid)
      const expanded = motion ? expandMotionSpans(motion, frameDur) : null
      const next = expanded && hasLayerMotion(expanded) ? compactMotion(expanded) : undefined
      const prev = w.prop(id, 'motion') as LayerMotion | undefined
      if (!sameValue(prev, next)) {
        if (next === undefined) w.unsetProp(id, 'motion')
        else w.setProp(id, 'motion', next)
      }
      if (next && fid) {
        const requiredEnd = requiredFrameDurationOf(next)
        if (requiredEnd > frameDur + 1e-6) {
          const cur = expandedByFrame.get(fid)
          if (!cur || requiredEnd > cur.requiredEnd) expandedByFrame.set(fid, { nodeId: id, requiredEnd })
        } else if (next.trimEnd !== undefined) {
          shrinkCandidates.add(fid)
        }
      }
    }
    for (const { nodeId, requiredEnd } of expandedByFrame.values()) {
      ensureFrameDuration(w, design, nodeId, requiredEnd)
    }
    for (const fid of shrinkCandidates) {
      if (!expandedByFrame.has(fid)) shrinkFrameDurationToContent(w, design, fid)
    }
  },
})

/** Adds or replaces one motion clip on a layer by its clip id. */
export const nodeUpsertClip = defineCommand({
  name: 'node.upsertClip',
  description:
    'Adds a motion clip to a layer or replaces the existing clip with the same id. It refuses a missing layer, a layer whose style is locked, and adding past the 24-clip cap.',
  step: 'animate',
  batchable: true,
  input: z.strictObject({
    id: NodeId.describe('The layer to add or update the motion clip on.'),
    clip: strict(MotionClip).describe('The motion clip to insert or replace by its id.'),
  }),
  check: ({ w, design }, { id, clip }) => {
    const node = design.nodes[id]
    if (!node) return missingLayer(design, [id])
    const locked = lockProblem(id, node, 'style')
    if (locked) return locked
    const clips = (w.prop(id, 'motion') as LayerMotion | undefined)?.clips ?? []
    const exists = clips.some((c) => c.id === clip.id)
    if (!exists && clips.length >= MAX_LAYER_CLIPS) return `layer "${id}" already has ${MAX_LAYER_CLIPS} motion clips`
    return undefined
  },
  apply: ({ w, design }, { id, clip }) => {
    const prev = w.prop(id, 'motion') as LayerMotion | undefined
    const clips = prev?.clips ?? []
    const index = clips.findIndex((c) => c.id === clip.id)
    const nextClips = index >= 0 ? clips.map((c, i) => (i === index ? clip : c)) : [...clips, clip]
    const fid = frameIdOf(design, id)
    const frameDur = liveFrameDuration(w, fid)
    const next = compactMotion(expandMotionSpans({ ...prev, clips: nextClips }, frameDur, clip.id))
    if (!sameValue(prev, next)) w.setProp(id, 'motion', next)
    ensureFrameDuration(w, design, id, requiredFrameDurationOf(next))
  },
})

/** Removes one motion clip from a layer by its clip id. */
export const nodeDeleteClip = defineCommand({
  name: 'node.deleteClip',
  description:
    'Removes a motion clip from a layer by id, clearing the layer’s motion if nothing remains. It refuses a missing layer, a locked style, and a clip id the layer does not hold.',
  step: 'animate',
  batchable: true,
  input: z.strictObject({
    id: NodeId.describe('The layer holding the motion clip.'),
    clipId: z.string().min(1).max(64).describe('The id of the motion clip to remove.'),
  }),
  check: ({ w, design }, { id, clipId }) => {
    const node = design.nodes[id]
    if (!node) return missingLayer(design, [id])
    const locked = lockProblem(id, node, 'style')
    if (locked) return locked
    const clips = (w.prop(id, 'motion') as LayerMotion | undefined)?.clips ?? []
    if (!clips.some((c) => c.id === clipId)) return `layer "${id}" has no motion clip "${clipId}"`
    return undefined
  },
  apply: ({ w }, { id, clipId }) => {
    const prev = w.prop(id, 'motion') as LayerMotion | undefined
    if (!prev) return
    const next = compactMotion({ ...prev, clips: prev.clips.filter((c) => c.id !== clipId) })
    if (!hasLayerMotion(next)) w.unsetProp(id, 'motion')
    else w.setProp(id, 'motion', next)
  },
})

/** Reorders a layer's stackable motion clips to match `clipIds`. */
export const nodeReorderClips = defineCommand({
  name: 'node.reorderClips',
  description:
    'Reorders a layer’s stackable motion clips to match the given clip id order. It refuses a missing layer, a locked style, and a list that does not name every clip on the layer once.',
  step: 'animate',
  batchable: true,
  input: z.strictObject({
    id: NodeId.describe('The layer whose motion clips to reorder.'),
    clipIds: z.string().min(1).max(64).array().min(1).describe('All clip ids on the layer, in their new order.'),
  }),
  check: ({ w, design }, { id, clipIds }) => {
    const node = design.nodes[id]
    if (!node) return missingLayer(design, [id])
    const locked = lockProblem(id, node, 'style')
    if (locked) return locked
    const clips = (w.prop(id, 'motion') as LayerMotion | undefined)?.clips ?? []
    if (clips.length !== clipIds.length) return `clipIds must list all ${clips.length} clips on layer "${id}"`
    const existing = new Set(clips.map((c) => c.id))
    const seen = new Set<string>()
    for (const cid of clipIds) {
      if (!existing.has(cid) || seen.has(cid)) return `clipIds does not match the clips on layer "${id}"`
      seen.add(cid)
    }
    return undefined
  },
  apply: ({ w }, { id, clipIds }) => {
    const prev = w.prop(id, 'motion') as LayerMotion | undefined
    if (!prev) return
    const byId = new Map(prev.clips.map((c) => [c.id, c]))
    const ordered = clipIds.map((cid) => byId.get(cid) as MotionClip)
    const next = compactMotion({ ...prev, clips: ordered })
    if (!sameValue(prev, next)) w.setProp(id, 'motion', next)
  },
})

/** Updates a layer's active visibility span `[trimStart, trimEnd]` and optional video fill trim in one undo step. */
export const nodeSetTrim = defineCommand({
  name: 'node.setTrim',
  description:
    'Sets or clears a layer’s active visibility span on the frame timeline and optionally trims its topmost video fill in the same step. It refuses a missing layer, a locked style, and an inverted span.',
  step: 'trimMedia',
  batchable: true,
  input: z.strictObject({
    id: NodeId.describe('The layer to trim.'),
    trimStart: z
      .number()
      .min(0)
      .max(MAX_TIMELINE_DURATION)
      .nullable()
      .optional()
      .describe('Active span start in seconds, or null to clear back to frame start.'),
    trimEnd: z
      .number()
      .min(0)
      .max(MAX_TIMELINE_DURATION)
      .nullable()
      .optional()
      .describe('Active span end in seconds, or null to clear back to frame end.'),
    sourceStart: z
      .number()
      .min(0)
      .max(3600)
      .optional()
      .describe('Optional new source in-point (seconds) for the layer’s topmost visible video fill.'),
    sourceEnd: z
      .number()
      .min(0)
      .max(3600)
      .nullable()
      .optional()
      .describe(
        'Optional new source out-point (seconds) for the layer’s topmost visible video fill, or null to clear.',
      ),
  }),
  check: ({ w, design }, { id, trimStart, trimEnd, sourceStart, sourceEnd }) => {
    const node = design.nodes[id]
    if (!node) return missingLayer(design, [id])
    const locked = lockProblem(id, node, 'style')
    if (locked) return locked
    const prev = w.prop(id, 'motion') as LayerMotion | undefined
    const nextStart = trimStart === undefined ? prev?.trimStart : (trimStart ?? undefined)
    const nextEnd = trimEnd === undefined ? prev?.trimEnd : (trimEnd ?? undefined)
    const frameDur = liveFrameDuration(w, frameIdOf(design, id))
    const rangeErr = trimRangeProblem(nextStart, nextEnd, frameDur)
    if (rangeErr) return rangeErr
    if (sourceStart !== undefined || sourceEnd !== undefined) {
      const fills = 'fills' in node.props ? ((w.prop(id, 'fills') as Paint[] | undefined) ?? []) : []
      const video = fills.findLast((f) => f.type === 'video' && f.visible !== false)
      const effectiveStart = sourceStart ?? (video?.type === 'video' ? video.sourceStart : 0)
      const effectiveEnd =
        sourceEnd === undefined ? (video?.type === 'video' ? video.sourceEnd : undefined) : (sourceEnd ?? undefined)
      if (effectiveEnd !== undefined && effectiveEnd <= effectiveStart) {
        return 'video sourceEnd must be greater than sourceStart'
      }
    }
    return undefined
  },
  apply: ({ w, design }, { id, trimStart, trimEnd, sourceStart, sourceEnd }) => {
    const node = design.nodes[id] as Layer
    const prev = w.prop(id, 'motion') as LayerMotion | undefined
    const rawStart = trimStart === undefined ? prev?.trimStart : (trimStart ?? undefined)
    // Snap near-zero trimStart (<= 5ms) cleanly back to frame start so layers never vanish at t=0.00.
    const nextStart = rawStart !== undefined && rawStart <= ZERO_TRIM_SNAP ? undefined : rawStart
    const nextEnd = trimEnd === undefined ? prev?.trimEnd : (trimEnd ?? undefined)
    const fid = frameIdOf(design, id)
    const curFrameDur = liveFrameDuration(w, fid)
    const nextFrameDur =
      nextEnd !== undefined && nextEnd > curFrameDur ? Math.min(MAX_TIMELINE_DURATION, roundTime(nextEnd)) : curFrameDur
    const oldStart = prev?.trimStart ?? 0
    const oldEnd = prev?.trimEnd ?? curFrameDur
    const effStart = nextStart ?? 0
    const effEnd = nextEnd ?? nextFrameDur
    const adjusted = adjustMotionForTrim(
      prev?.clips ?? [],
      prev?.path,
      oldStart,
      oldEnd,
      effStart,
      effEnd,
      nextFrameDur,
    )
    const candidate: LayerMotion = {
      clips: adjusted.clips,
      ...(prev?.disabled !== undefined && { disabled: prev.disabled }),
      ...(prev?.origin !== undefined && { origin: prev.origin }),
      ...(adjusted.path !== undefined && { path: adjusted.path }),
      ...(nextStart !== undefined && { trimStart: nextStart }),
      ...(nextEnd !== undefined && { trimEnd: nextEnd }),
    }
    const nextMotion = hasLayerMotion(candidate) ? compactMotion(candidate) : undefined
    if (!sameValue(prev, nextMotion)) {
      if (nextMotion === undefined) w.unsetProp(id, 'motion')
      else w.setProp(id, 'motion', nextMotion)
    }
    if (nextFrameDur > curFrameDur + 1e-6) ensureFrameDuration(w, design, id, nextFrameDur)
    else if (fid && nextEnd !== undefined) shrinkFrameDurationToContent(w, design, fid)
    if ((sourceStart !== undefined || sourceEnd !== undefined) && 'fills' in node.props) {
      const fills = (w.prop(id, 'fills') as Paint[] | undefined) ?? []
      const videoIndex = fills.findLastIndex((f) => f.type === 'video' && f.visible !== false)
      if (videoIndex >= 0) {
        const video = fills[videoIndex]
        if (video?.type === 'video') {
          const updated: Paint = { ...video, ...(sourceStart !== undefined && { sourceStart }) }
          if (sourceEnd === null) delete updated.sourceEnd
          else if (sourceEnd !== undefined) updated.sourceEnd = sourceEnd
          const nextFills = fills.map((f, i) => (i === videoIndex ? updated : f))
          if (!sameValue(fills, nextFills)) w.setProp(id, 'fills', nextFills)
        }
      }
    }
  },
})

/** Copies motion settings from selected layer(s) to all unlocked linked copies on the page, proportionally scaled. */
export const nodeCopyMotionToLinked = defineCommand({
  name: 'node.copyMotionToLinked',
  description:
    'Copies motion settings (active span, clips, and motion path) from layers to their unlocked linked copies in other frames on the page, scaling transform offsets and path points proportionally to each target frame. Returns the updated layer ids. Refuses missing layers or when no unlocked linked copy exists.',
  step: 'copyMotion',
  batchable: true,
  input: z.strictObject({
    ids: NodeId.array().min(1).describe('The source layers whose motion to copy to linked frames.'),
  }),
  check: ({ design }, { ids }) => {
    const missing = missingLayer(design, ids)
    if (missing) return missing
    const anyTarget = ids.some((id) =>
      copiesOf(design, id).some((copyId) => {
        const copy = design.nodes[copyId]
        return copy !== undefined && !copy.lock?.style
      }),
    )
    if (!anyTarget) return 'no unlocked linked copy exists in other frames'
    return undefined
  },
  apply: ({ w, design }, { ids }): string[] => {
    const updated: string[] = []
    for (const id of new Set(ids)) {
      const srcFrameId = frameIdOf(design, id)
      const srcFrame = srcFrameId ? design.frames[srcFrameId] : undefined
      if (!srcFrame) continue
      const srcMotion = w.prop(id, 'motion') as LayerMotion | undefined
      for (const copyId of copiesOf(design, id)) {
        const copy = design.nodes[copyId]
        if (!copy || copy.lock?.style) continue
        const dstFrameId = frameIdOf(design, copyId)
        const dstFrame = dstFrameId ? design.frames[dstFrameId] : undefined
        if (!dstFrame) continue
        const scaled = scaleMotion(srcMotion, srcFrame, dstFrame)
        const next = scaled && hasLayerMotion(scaled) ? scaled : undefined
        const prevCopy = w.prop(copyId, 'motion') as LayerMotion | undefined
        if (!sameValue(prevCopy, next)) {
          if (next === undefined) w.unsetProp(copyId, 'motion')
          else w.setProp(copyId, 'motion', next)
        }
        updated.push(copyId)
      }
    }
    return updated
  },
})

function lockedStyleLayer(design: Design, ids: readonly string[]): string | undefined {
  for (const id of ids) {
    const node = design.nodes[id]
    if (!node) continue
    const problem = lockProblem(id, node, 'style')
    if (problem) return problem
  }
  return undefined
}

function liveFrameDuration(w: Pick<StoreWrite, 'field'>, frameId: string | undefined): number {
  const timeline = frameId ? (w.field('frame', frameId, 'timeline') as FrameTimeline | undefined) : undefined
  return resolveFrameTimeline(timeline).duration
}

function trimRangeProblem(
  trimStart: number | undefined,
  trimEnd: number | undefined,
  frameDuration: number,
): string | undefined {
  if (trimEnd !== undefined && trimStart === undefined && trimEnd < MIN_TRIM_SPAN - 1e-9) {
    return `trimEnd (${trimEnd}) must be at least ${MIN_TRIM_SPAN}s`
  }
  if (trimStart !== undefined && trimEnd === undefined && frameDuration - trimStart < MIN_TRIM_SPAN - 1e-9) {
    return `trimStart (${trimStart}) must leave at least ${MIN_TRIM_SPAN}s before frame end (${frameDuration}s)`
  }
  if (trimStart !== undefined && trimEnd !== undefined && trimEnd - trimStart < MIN_TRIM_SPAN - 1e-9) {
    return `trimEnd (${trimEnd}) must be at least ${MIN_TRIM_SPAN}s after trimStart (${trimStart})`
  }
  return undefined
}

/** Auto-expands the owning frame's timeline duration in the same undo step when motion exceeds it. */
function ensureFrameDuration(
  w: Pick<StoreWrite, 'field' | 'set'>,
  design: Design,
  nodeId: string,
  requiredEnd: number,
): void {
  const fid = frameIdOf(design, nodeId)
  if (!fid || !design.frames[fid]) return
  const prev = w.field('frame', fid, 'timeline') as FrameTimeline | undefined
  const curDur = resolveFrameTimeline(prev).duration
  const target = Math.min(MAX_TIMELINE_DURATION, roundTime(requiredEnd))
  if (target <= curDur + 1e-6) return
  const next: FrameTimeline = {
    duration: target,
    fps: prev?.fps ?? DEFAULT_TIMELINE_FPS,
    loop: prev?.loop ?? false,
    ...(prev?.audio !== undefined ? { audio: prev.audio } : {}),
  }
  w.set('frame', fid, 'timeline', next)
}
