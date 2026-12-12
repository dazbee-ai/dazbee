// Frame-level timeline, choreography, multi-frame timeline copy, and audio clip commands (ADR-0004, ADR-0027).
import { z } from 'zod'

import {
  AudioClip,
  ChoreographyStyleId,
  DEFAULT_TIMELINE_DURATION,
  DEFAULT_TIMELINE_FPS,
  type Frame,
  FrameId,
  type FrameTimeline,
  hasLayerMotion,
  type LayerMotion,
  MAX_AUDIO_CLIPS,
  MAX_TIMELINE_DURATION,
  MIN_TIMELINE_DURATION,
  TimelineFps,
} from '@dazbee/schema'

import { descendants } from '../children.ts'
import { copyIn, linkedFrames } from '../links.ts'
import { sameValue } from '../same-value.ts'
import { frameProblem } from './checks.ts'
import { defineCommand, strict } from './define.ts'
import { choreographFrame, scaleMotion } from './motion-scale.ts'
import { clampAudioClipToDuration, clampMotionToDuration, explicitContentEndOfFrame } from './motion-trim.ts'

/** Sets or clears a frame's timeline duration, frame rate, and loop flag while preserving its audio clips. */
export const frameSetTimeline = defineCommand({
  name: 'frame.setTimeline',
  description:
    'Sets a frame’s timeline duration, frame rate, or loop setting, or clears its timeline. It refuses a missing frame and an out-of-range duration.',
  step: 'editTimeline',
  batchable: true,
  input: z.strictObject({
    frameId: FrameId.describe('The frame whose timeline to update.'),
    duration: z
      .number()
      .min(MIN_TIMELINE_DURATION)
      .max(MAX_TIMELINE_DURATION)
      .optional()
      .describe('Timeline duration in seconds (0.5 to 60).'),
    fps: TimelineFps.optional().describe('Frame rate: 24, 30, or 60 frames per second.'),
    loop: z.boolean().optional().describe('Whether playback loops back to the start at the end of the timeline.'),
    clear: z.boolean().optional().describe('true removes the frame’s timeline settings (including audio clips).'),
  }),
  check: ({ design }, { frameId }) => frameProblem(design, frameId),
  apply: ({ w, design }, { frameId, duration, fps, loop, clear }) => {
    const prev = w.field('frame', frameId, 'timeline') as FrameTimeline | undefined
    const prevDur = prev?.duration ?? DEFAULT_TIMELINE_DURATION
    if (clear) {
      if (prev !== undefined) w.unset('frame', frameId, 'timeline')
      if (prevDur > DEFAULT_TIMELINE_DURATION) {
        for (const layerId of descendants(design, frameId)) {
          const motion = w.prop(layerId, 'motion') as LayerMotion | undefined
          if (!motion) continue
          const nextMotion = clampMotionToDuration(motion, DEFAULT_TIMELINE_DURATION)
          if (!sameValue(motion, nextMotion)) w.setProp(layerId, 'motion', nextMotion)
        }
      }
      return
    }
    const nextDur = duration ?? prevDur
    const nextAudio =
      prev?.audio !== undefined ? prev.audio.map((clip) => clampAudioClipToDuration(clip, nextDur)) : undefined
    const next = compactTimeline({
      duration: nextDur,
      fps: fps ?? prev?.fps ?? DEFAULT_TIMELINE_FPS,
      loop: loop ?? prev?.loop ?? false,
      ...(nextAudio !== undefined && { audio: nextAudio }),
    })
    if (!sameValue(prev, next)) w.set('frame', frameId, 'timeline', next)
    // Clamp any layer active spans, clips, and motion paths that exceed the frame's duration.
    for (const layerId of descendants(design, frameId)) {
      const motion = w.prop(layerId, 'motion') as LayerMotion | undefined
      if (!motion) continue
      const nextMotion = clampMotionToDuration(motion, next.duration)
      if (!sameValue(motion, nextMotion)) w.setProp(layerId, 'motion', nextMotion)
    }
  },
})

/** Copies a frame's timeline settings and all linked layers' motion across linked frames on the page. */
export const frameCopyTimelineToLinked = defineCommand({
  name: 'frame.copyTimelineToLinked',
  description:
    'Copies a frame’s timeline settings and every linked layer’s motion (proportionally scaled) to all linked frames on the page in one undo step. Returns the updated frame ids. Refuses a missing frame or one with no linked frames.',
  step: 'copyMotion',
  batchable: true,
  input: z.strictObject({
    frameId: FrameId.describe('The source frame whose timeline and layer animations to copy.'),
    includeAudio: z
      .boolean()
      .optional()
      .describe('Whether to also copy the source frame’s audio clips (defaults to true).'),
  }),
  check: ({ design }, { frameId }) => {
    const problem = frameProblem(design, frameId)
    if (problem) return problem
    if (linkedFrames(design, frameId).length === 0) return `frame "${frameId}" has no linked frames`
    return undefined
  },
  apply: ({ w, design }, { frameId, includeAudio = true }): string[] => {
    const srcFrame = design.frames[frameId] as Frame
    const targets = linkedFrames(design, frameId)
    const srcLayerIds = descendants(design, frameId)
    const srcTimeline = w.field('frame', frameId, 'timeline') as FrameTimeline | undefined
    for (const dstFrameId of targets) {
      const dstFrame = design.frames[dstFrameId] as Frame
      const dstTimeline = w.field('frame', dstFrameId, 'timeline') as FrameTimeline | undefined
      const nextTimeline = srcTimeline
        ? compactTimeline({
            duration: srcTimeline.duration,
            fps: srcTimeline.fps,
            loop: srcTimeline.loop,
            ...(includeAudio && srcTimeline.audio !== undefined
              ? { audio: srcTimeline.audio.map(compactAudioClip) }
              : dstTimeline?.audio !== undefined
                ? {
                    audio: dstTimeline.audio.map((clip) => clampAudioClipToDuration(clip, srcTimeline.duration)),
                  }
                : {}),
          })
        : undefined
      if (!sameValue(dstTimeline, nextTimeline)) {
        if (nextTimeline === undefined) w.unset('frame', dstFrameId, 'timeline')
        else w.set('frame', dstFrameId, 'timeline', nextTimeline)
      }
      for (const srcLayerId of srcLayerIds) {
        const srcLayer = design.nodes[srcLayerId]
        if (!srcLayer) continue
        const dstLayerId = copyIn(design, dstFrameId, srcLayer.link)
        if (!dstLayerId) continue
        const dstLayer = design.nodes[dstLayerId]
        if (!dstLayer || dstLayer.lock?.style) continue
        const srcMotion = w.prop(srcLayerId, 'motion') as LayerMotion | undefined
        const dstMotion = w.prop(dstLayerId, 'motion') as LayerMotion | undefined
        const scaled = scaleMotion(srcMotion, srcFrame, dstFrame)
        const nextMotion = scaled && hasLayerMotion(scaled) ? scaled : undefined
        if (!sameValue(dstMotion, nextMotion)) {
          if (nextMotion === undefined) w.unsetProp(dstLayerId, 'motion')
          else w.setProp(dstLayerId, 'motion', nextMotion)
        }
      }
    }
    return targets
  },
})

/** Applies a one-click role-aware choreography across all unlocked visible layers of a frame. */
export const frameApplyChoreography = defineCommand({
  name: 'frame.applyChoreography',
  description:
    'Applies a role-aware animation choreography across all unlocked visible top-level layers of a frame and ensures the frame has a timeline. Returns the count of animated layers. Refuses a missing frame.',
  step: 'animate',
  batchable: true,
  input: z.strictObject({
    frameId: FrameId.describe('The frame to animate.'),
    style: ChoreographyStyleId.describe(
      'Choreography style: energetic, elegant, snappy, editorial, minimal, or dramatic.',
    ),
    duration: z
      .number()
      .min(MIN_TIMELINE_DURATION)
      .max(MAX_TIMELINE_DURATION)
      .optional()
      .describe('Optional frame duration in seconds; keeps existing duration or defaults to 5 s when omitted.'),
  }),
  check: ({ design }, { frameId }) => frameProblem(design, frameId),
  apply: ({ w, design, newId }, { frameId, style, duration }): number => {
    const prevTimeline = w.field('frame', frameId, 'timeline') as FrameTimeline | undefined
    const prevDur = prevTimeline?.duration ?? DEFAULT_TIMELINE_DURATION
    const resolvedDuration = duration ?? prevDur
    const nextAudio =
      prevTimeline?.audio !== undefined
        ? resolvedDuration < prevDur
          ? prevTimeline.audio.map((clip) => clampAudioClipToDuration(clip, resolvedDuration))
          : prevTimeline.audio
        : undefined
    const nextTimeline = compactTimeline({
      duration: resolvedDuration,
      fps: prevTimeline?.fps ?? DEFAULT_TIMELINE_FPS,
      loop: prevTimeline?.loop ?? false,
      ...(nextAudio !== undefined && { audio: nextAudio }),
    })
    if (!sameValue(prevTimeline, nextTimeline)) w.set('frame', frameId, 'timeline', nextTimeline)
    const planned = choreographFrame(design, frameId, style, resolvedDuration, newId)
    for (const [layerId, motion] of planned) {
      const prevMotion = w.prop(layerId, 'motion') as LayerMotion | undefined
      if (!sameValue(prevMotion, motion)) w.setProp(layerId, 'motion', motion)
    }
    if (resolvedDuration < prevDur) {
      for (const layerId of descendants(design, frameId)) {
        if (planned.has(layerId)) continue
        const motion = w.prop(layerId, 'motion') as LayerMotion | undefined
        if (!motion) continue
        const nextMotion = clampMotionToDuration(motion, resolvedDuration)
        if (!sameValue(motion, nextMotion)) w.setProp(layerId, 'motion', nextMotion)
      }
    }
    return planned.size
  },
})

/** Adds or replaces an audio clip on a frame's timeline. */
export const frameUpsertAudioClip = defineCommand({
  name: 'frame.upsertAudioClip',
  description:
    'Adds an audio clip to a frame’s timeline or replaces an existing audio clip with the same id. Refuses a missing frame and adding past the 32-clip cap.',
  step: 'editAudio',
  batchable: true,
  input: z.strictObject({
    frameId: FrameId.describe('The frame whose timeline holds the audio clip.'),
    clip: strict(AudioClip).describe('The audio clip to insert or replace by its id.'),
  }),
  check: ({ w, design }, { frameId, clip }) => {
    const problem = frameProblem(design, frameId)
    if (problem) return problem
    const existing = (w.field('frame', frameId, 'timeline') as FrameTimeline | undefined)?.audio ?? []
    const hasClip = existing.some((a) => a.id === clip.id)
    if (!hasClip && existing.length >= MAX_AUDIO_CLIPS)
      return `frame "${frameId}" already has ${MAX_AUDIO_CLIPS} audio clips`
    return undefined
  },
  apply: ({ w, design }, { frameId, clip }) => {
    const prev = w.field('frame', frameId, 'timeline') as FrameTimeline | undefined
    const list = prev?.audio ?? []
    const clean = compactAudioClip(clip)
    const index = list.findIndex((a) => a.id === clean.id)
    const prevClip = index >= 0 ? list[index] : undefined
    const nextAudio = index >= 0 ? list.map((a, i) => (i === index ? clean : a)) : [...list, clean]
    const prevDur = prev?.duration ?? DEFAULT_TIMELINE_DURATION
    const clipEnd = Math.min(MAX_TIMELINE_DURATION, Math.round((clean.start + clean.duration) * 1000) / 1000)
    let nextDur = Math.max(prevDur, clipEnd)
    // Only shrink when shortening an existing clip that previously defined the frame's end; never shrink a user-extended timeline on add.
    if (prevClip && prevClip.start + prevClip.duration >= prevDur - 1e-3 && clipEnd < prevDur - 1e-6) {
      const contentEnd = explicitContentEndOfFrame(
        design,
        frameId,
        (id) => w.prop(id, 'motion') as LayerMotion | undefined,
        (id) => w.has('layer', id),
        nextAudio,
      )
      if (contentEnd !== null && contentEnd < nextDur) nextDur = contentEnd
    }
    const next = compactTimeline({
      duration: nextDur,
      fps: prev?.fps ?? DEFAULT_TIMELINE_FPS,
      loop: prev?.loop ?? false,
      audio: nextAudio,
    })
    if (!sameValue(prev, next)) w.set('frame', frameId, 'timeline', next)
  },
})

/** Removes an audio clip from a frame's timeline by id. */
export const frameDeleteAudioClip = defineCommand({
  name: 'frame.deleteAudioClip',
  description:
    'Removes an audio clip from a frame’s timeline by id. Refuses a missing frame and an audio clip id the frame does not hold.',
  step: 'editAudio',
  batchable: true,
  input: z.strictObject({
    frameId: FrameId.describe('The frame holding the audio clip.'),
    clipId: z.string().min(1).max(64).describe('The id of the audio clip to remove.'),
  }),
  check: ({ w, design }, { frameId, clipId }) => {
    const problem = frameProblem(design, frameId)
    if (problem) return problem
    const list = (w.field('frame', frameId, 'timeline') as FrameTimeline | undefined)?.audio ?? []
    if (!list.some((a) => a.id === clipId)) return `frame "${frameId}" has no audio clip "${clipId}"`
    return undefined
  },
  apply: ({ w, design }, { frameId, clipId }) => {
    const prev = w.field('frame', frameId, 'timeline') as FrameTimeline | undefined
    if (!prev?.audio) return
    const nextAudio = prev.audio.filter((a) => a.id !== clipId)
    let nextDur = prev.duration
    const contentEnd = explicitContentEndOfFrame(
      design,
      frameId,
      (id) => w.prop(id, 'motion') as LayerMotion | undefined,
      (id) => w.has('layer', id),
      nextAudio,
    )
    if (contentEnd !== null && contentEnd < nextDur) nextDur = contentEnd
    const next = compactTimeline({
      duration: nextDur,
      fps: prev.fps,
      loop: prev.loop,
      ...(nextAudio.length > 0 && { audio: nextAudio }),
    })
    if (!sameValue(prev, next)) w.set('frame', frameId, 'timeline', next)
  },
})

function compactAudioClip(clip: AudioClip): AudioClip {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(clip)) {
    if (value !== undefined) out[key] = value
  }
  return out as AudioClip
}

function compactTimeline(timeline: FrameTimeline): FrameTimeline {
  const out: FrameTimeline = {
    duration: timeline.duration,
    fps: timeline.fps,
    loop: timeline.loop,
  }
  if (timeline.audio !== undefined) out.audio = timeline.audio.map(compactAudioClip)
  return out
}
