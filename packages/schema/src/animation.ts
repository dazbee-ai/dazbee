// Animation, timeline, motion path, and audio clip contracts shared across doc, renderer, export, and editor.
import { z } from 'zod'

import { AssetId } from './primitives.ts'

/** Shortest allowed frame timeline duration, in seconds. */
export const MIN_TIMELINE_DURATION = 0.5
/** Longest allowed frame timeline and animated export duration, in seconds. */
export const MAX_TIMELINE_DURATION = 60
/** Default frame timeline duration when a frame has no explicit timeline, in seconds. */
export const DEFAULT_TIMELINE_DURATION = 5
/** Supported frame rates for timeline playback and animated export. */
export const TIMELINE_FPS = [24, 30, 60] as const
/** Default frame rate when a frame has no explicit timeline. */
export const DEFAULT_TIMELINE_FPS = 30
/** Maximum number of stackable motion clips on one layer. */
export const MAX_LAYER_CLIPS = 24
/** Maximum number of audio clips on one frame timeline. */
export const MAX_AUDIO_CLIPS = 32
/** Maximum number of waypoints on one motion path. */
export const MAX_MOTION_PATH_POINTS = 50
/** Maximum audio lane index (0–8, up to 9 lanes). */
export const MAX_AUDIO_LANE = 8

export const NamedEase = z.enum([
  'none',
  'power1.in',
  'power1.out',
  'power1.inOut',
  'power2.in',
  'power2.out',
  'power2.inOut',
  'power3.in',
  'power3.out',
  'power3.inOut',
  'power4.in',
  'power4.out',
  'power4.inOut',
  'back.in',
  'back.out',
  'back.inOut',
  'elastic.in',
  'elastic.out',
  'elastic.inOut',
  'bounce.in',
  'bounce.out',
  'bounce.inOut',
  'expo.in',
  'expo.out',
  'expo.inOut',
  'circ.in',
  'circ.out',
  'circ.inOut',
  'sine.in',
  'sine.out',
  'sine.inOut',
  'slow',
  'rough',
])
export type NamedEase = z.infer<typeof NamedEase>

export const EaseSpec = z.union([
  NamedEase,
  z.object({
    type: z.literal('cubic'),
    p: z.tuple([z.number().min(0).max(1), z.number(), z.number().min(0).max(1), z.number()]),
  }),
  z.object({ type: z.literal('steps'), count: z.number().int().min(1).max(60) }),
  z.object({ type: z.literal('back'), mode: z.enum(['in', 'out', 'inOut']), overshoot: z.number().min(0.5).max(5) }),
  z.object({
    type: z.literal('elastic'),
    mode: z.enum(['in', 'out', 'inOut']),
    amplitude: z.number().min(0.5).max(3).default(1),
    period: z.number().min(0.1).max(2).default(0.35),
  }),
  z.object({
    type: z.literal('spring'),
    mass: z.number().min(0.1).max(20).default(1),
    stiffness: z.number().min(10).max(2000).default(220),
    damping: z.number().min(1).max(200).default(18),
  }),
  z.object({
    type: z.literal('rough'),
    strength: z.number().min(0.1).max(5).default(1),
    points: z.number().int().min(4).max(80).default(20),
    seed: z.number().int().min(0).default(1),
  }),
])
export type EaseSpec = z.infer<typeof EaseSpec>

export const EnterStyleId = z.enum([
  'fadeIn',
  'slideIn',
  'popIn',
  'springPop',
  'elasticPop',
  'bounceIn',
  'zoomIn',
  'blurIn',
  'flipIn',
  'swingIn',
  'skewSlide',
  'dropIn',
  'wipeReveal',
  'irisReveal',
  'blindsReveal',
  'strokeDraw',
  'typewriter',
  'letterDrop',
  'wordRise',
  'waveIn',
  'glitchIn',
])
export type EnterStyleId = z.infer<typeof EnterStyleId>

export const LoopStyleId = z.enum([
  'pulse',
  'float',
  'breathe',
  'wiggle',
  'shake',
  'jello',
  'spin',
  'heartbeat',
  'pendulum',
  'shimmer',
])
export type LoopStyleId = z.infer<typeof LoopStyleId>

export const ExitStyleId = z.enum([
  'fadeOut',
  'slideOut',
  'popOut',
  'zoomOut',
  'blurOut',
  'flipOut',
  'wipeHide',
  'irisHide',
  'strokeErase',
  'letterFall',
])
export type ExitStyleId = z.infer<typeof ExitStyleId>

export const Direction = z.enum(['up', 'down', 'left', 'right', 'upLeft', 'upRight', 'downLeft', 'downRight'])
export type Direction = z.infer<typeof Direction>

export const TextSplitUnit = z.enum(['none', 'lines', 'words', 'chars'])
export type TextSplitUnit = z.infer<typeof TextSplitUnit>

export const StaggerFrom = z.enum(['start', 'center', 'end', 'edges', 'random'])
export type StaggerFrom = z.infer<typeof StaggerFrom>

export const StaggerSpec = z.object({
  each: z.number().min(0).max(2).default(0.04),
  from: StaggerFrom.default('start'),
  seed: z.number().int().min(0).default(1),
})
export type StaggerSpec = z.infer<typeof StaggerSpec>

const clipCommon = {
  id: z.string().min(1).max(64),
  /** Start time in seconds (relative to frame 0). */
  start: z.number().min(0).max(MAX_TIMELINE_DURATION),
  /** Duration of one cycle in seconds. */
  duration: z.number().min(0.05).max(MAX_TIMELINE_DURATION),
  ease: EaseSpec.default('power3.out'),
  disabled: z.boolean().optional(),
}

const styleKnobs = {
  direction: Direction.optional(),
  /** Travel distance as % of the frame's matching dimension (0–200%, default ~10%). Auto-adapts across ad sizes. */
  distancePct: z.number().min(0).max(200).optional(),
  /** Generic strength (0.1–3: bounce height, wiggle angle, blur radius, zoom factor). */
  intensity: z.number().min(0.1).max(3).optional(),
  split: TextSplitUnit.optional(),
  stagger: StaggerSpec.optional(),
}

export const EnterClip = z.object({
  ...clipCommon,
  ...styleKnobs,
  kind: z.literal('enter'),
  style: EnterStyleId,
  holdBefore: z.boolean().default(true),
})
export type EnterClip = z.infer<typeof EnterClip>

export const LoopClip = z
  .object({
    ...clipCommon,
    ...styleKnobs,
    kind: z.literal('loop'),
    style: LoopStyleId,
    /** Optional end time in seconds; omitted repeats until layer trimEnd or frame end. */
    end: z.number().min(0).max(MAX_TIMELINE_DURATION).optional(),
    repeat: z.number().int().min(-1).max(1000).optional(),
  })
  .refine((c) => c.end === undefined || c.end >= c.start, {
    message: 'loop clip end must be on or after start',
    path: ['end'],
  })
export type LoopClip = z.infer<typeof LoopClip>

export const ExitClip = z.object({
  ...clipCommon,
  ...styleKnobs,
  kind: z.literal('exit'),
  style: ExitStyleId,
  holdAfter: z.boolean().default(true),
})
export type ExitClip = z.infer<typeof ExitClip>

/** Stackable custom transform beat: moves, scales, rotates, skews, fades, or blurs by relative deltas. */
export const TransformClip = z.object({
  ...clipCommon,
  kind: z.literal('transform'),
  dx: z.number().default(0),
  dy: z.number().default(0),
  scaleX: z.number().min(0).max(10).default(1),
  scaleY: z.number().min(0).max(10).default(1),
  rotation: z.number().default(0),
  skewX: z.number().default(0),
  skewY: z.number().default(0),
  opacity: z.number().min(0).max(1).default(1),
  blur: z.number().min(0).max(200).default(0),
  holdAfter: z.boolean().default(true),
})
export type TransformClip = z.infer<typeof TransformClip>

export const MotionClip = z.discriminatedUnion('kind', [EnterClip, LoopClip, ExitClip, TransformClip])
export type MotionClip = z.infer<typeof MotionClip>
export type MotionClipInput = z.input<typeof MotionClip>

export const MotionPathPoint = z.object({
  x: z.number(),
  y: z.number(),
  inX: z.number().default(0),
  inY: z.number().default(0),
  outX: z.number().default(0),
  outY: z.number().default(0),
})
export type MotionPathPoint = z.infer<typeof MotionPathPoint>

export const MotionPath = z.object({
  points: MotionPathPoint.array().min(2).max(MAX_MOTION_PATH_POINTS),
  closed: z.boolean().default(false),
  autoRotate: z.boolean().default(false),
  rotateOffset: z.number().default(0),
  start: z.number().min(0).max(MAX_TIMELINE_DURATION).default(0),
  duration: z.number().min(0.05).max(MAX_TIMELINE_DURATION).default(1.5),
  ease: EaseSpec.default('power2.inOut'),
})
export type MotionPath = z.infer<typeof MotionPath>

export const MotionOrigin = z.object({
  x: z.number().min(-1).max(2).default(0.5),
  y: z.number().min(-1).max(2).default(0.5),
})
export type MotionOrigin = z.infer<typeof MotionOrigin>

export const LayerMotion = z
  .object({
    disabled: z.boolean().optional(),
    /** Optional layer active visibility span on the frame timeline (seconds). Omitted = full frame. */
    trimStart: z.number().min(0).max(MAX_TIMELINE_DURATION).optional(),
    trimEnd: z.number().min(0).max(MAX_TIMELINE_DURATION).optional(),
    origin: MotionOrigin.optional(),
    /** Stackable motion clips, evaluated in order and composed additively/multiplicatively. */
    clips: MotionClip.array().max(MAX_LAYER_CLIPS).default([]),
    path: MotionPath.optional(),
  })
  .refine((m) => m.trimStart === undefined || m.trimEnd === undefined || m.trimEnd > m.trimStart, {
    message: 'trimEnd must be greater than trimStart',
    path: ['trimEnd'],
  })
  .refine((m) => new Set(m.clips.map((c) => c.id)).size === m.clips.length, {
    message: 'motion clip ids must be unique on a layer',
    path: ['clips'],
  })
export type LayerMotion = z.infer<typeof LayerMotion>
export type LayerMotionInput = z.input<typeof LayerMotion>

/** Trimmed audio segment living on a frame's bottom audio lanes. */
export const AudioClip = z.object({
  id: z.string().min(1).max(64),
  assetId: AssetId,
  name: z.string().min(1).max(120),
  /** Lane index (0 = main music, 1 = voiceover, etc.). */
  lane: z.number().int().min(0).max(MAX_AUDIO_LANE).default(0),
  /** Start time on the frame's timeline (seconds). */
  start: z.number().min(0).max(MAX_TIMELINE_DURATION),
  /** Trimmed playback duration on the frame's timeline (seconds). */
  duration: z.number().min(0.05).max(MAX_TIMELINE_DURATION),
  /** Trim in-point inside the source audio file (seconds). */
  sourceStart: z.number().min(0).max(3600).default(0),
  volume: z.number().min(0).max(2).default(1),
  muted: z.boolean().optional(),
  fadeIn: z.number().min(0).max(15).default(0),
  fadeOut: z.number().min(0).max(15).default(0),
  loop: z.boolean().optional(),
  playbackRate: z.number().min(0.25).max(4).default(1),
})
export type AudioClip = z.infer<typeof AudioClip>
export type AudioClipInput = z.input<typeof AudioClip>

export const TimelineFps = z.union([z.literal(24), z.literal(30), z.literal(60)])
export type TimelineFps = z.infer<typeof TimelineFps>

/** Frame-level timeline settings; omitted on static frames (defaults: 5 s, 30 fps, loop: false). */
export const FrameTimeline = z
  .object({
    duration: z.number().min(MIN_TIMELINE_DURATION).max(MAX_TIMELINE_DURATION).default(DEFAULT_TIMELINE_DURATION),
    fps: TimelineFps.default(DEFAULT_TIMELINE_FPS),
    loop: z.boolean().default(false),
    audio: AudioClip.array().max(MAX_AUDIO_CLIPS).optional(),
  })
  .refine((t) => !t.audio || new Set(t.audio.map((c) => c.id)).size === t.audio.length, {
    message: 'audio clip ids must be unique on a frame',
    path: ['audio'],
  })
export type FrameTimeline = z.infer<typeof FrameTimeline>
export type FrameTimelineInput = z.input<typeof FrameTimeline>

export const ChoreographyStyleId = z.enum(['energetic', 'elegant', 'snappy', 'editorial', 'minimal', 'dramatic'])
export type ChoreographyStyleId = z.infer<typeof ChoreographyStyleId>

/** Normalized timeline settings for any frame, filling in defaults for static frames. */
export interface ResolvedFrameTimeline {
  duration: number
  fps: TimelineFps
  loop: boolean
  audio: readonly AudioClip[]
}

/** Returns a frame's resolved timeline settings with default duration (5 s), fps (30), and loop (false). */
export function resolveFrameTimeline(timeline: FrameTimeline | undefined): ResolvedFrameTimeline {
  return {
    duration: timeline?.duration ?? DEFAULT_TIMELINE_DURATION,
    fps: timeline?.fps ?? DEFAULT_TIMELINE_FPS,
    loop: timeline?.loop ?? false,
    audio: timeline?.audio ?? [],
  }
}

/** Whether a layer's motion settings define any active clip, motion path, or custom active span. */
export function hasLayerMotion(motion: LayerMotion | undefined): boolean {
  if (!motion) return false
  return (
    motion.clips.length > 0 ||
    motion.path !== undefined ||
    motion.trimStart !== undefined ||
    motion.trimEnd !== undefined
  )
}
