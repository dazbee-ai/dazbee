import { describe, expect, it } from 'vitest'

import {
  AudioClip,
  ChoreographyStyleId,
  DEFAULT_TIMELINE_DURATION,
  DEFAULT_TIMELINE_FPS,
  EaseSpec,
  EnterClip,
  ExitClip,
  FrameTimeline,
  hasLayerMotion,
  LayerMotion,
  LoopClip,
  MotionClip,
  MotionPath,
  resolveFrameTimeline,
  TransformClip,
} from './animation.ts'
import { designAssetIds, imageAssetIds, isFrameAnimated, mediaAssetIds, parseDesign, SCHEMA_VERSION } from './design.ts'
import {
  ANIMATED_EXPORT_TYPES,
  animatedExportFits,
  ExportRequest,
  ExportType,
  isAnimatedExport,
  MAX_ANIMATED_EXPORT_PIXELS,
} from './export.ts'
import { Paint, VideoPaint } from './paint.ts'

const baseDesign = () => ({
  meta: { designId: 'd1', name: 'Ad Set' },
  pages: { p1: { name: 'Page 1', order: 'a0' } },
  frames: {
    f1: {
      pageId: 'p1',
      name: 'Square',
      width: 1080,
      height: 1080,
      x: 0,
      y: 0,
      fills: [],
      order: 'a0',
    },
  },
  nodes: {
    g1: {
      type: 'graphic' as const,
      parentId: 'f1',
      link: 'lk1',
      index: 'a0',
      name: 'Hero',
      props: {
        x: 100,
        y: 100,
        width: 400,
        height: 400,
        shape: { kind: 'rect' as const },
        fills: [{ type: 'solid' as const, color: '#FF0000FF' }],
      },
    },
  },
})

describe('EaseSpec', () => {
  it('accepts named curves, cubic bezier, steps, back, elastic, spring, and rough', () => {
    expect(EaseSpec.parse('power3.out')).toBe('power3.out')
    expect(EaseSpec.parse('rough')).toBe('rough')
    expect(EaseSpec.parse({ type: 'cubic', p: [0.22, 1, 0.36, 1] })).toEqual({
      type: 'cubic',
      p: [0.22, 1, 0.36, 1],
    })
    expect(EaseSpec.parse({ type: 'steps', count: 8 })).toEqual({ type: 'steps', count: 8 })
    expect(EaseSpec.parse({ type: 'back', mode: 'out', overshoot: 2.1 })).toEqual({
      type: 'back',
      mode: 'out',
      overshoot: 2.1,
    })
    expect(EaseSpec.parse({ type: 'elastic', mode: 'out' })).toEqual({
      type: 'elastic',
      mode: 'out',
      amplitude: 1,
      period: 0.35,
    })
    expect(EaseSpec.parse({ type: 'spring' })).toEqual({
      type: 'spring',
      mass: 1,
      stiffness: 220,
      damping: 18,
    })
    expect(EaseSpec.parse({ type: 'rough' })).toEqual({
      type: 'rough',
      strength: 1,
      points: 20,
      seed: 1,
    })
  })

  it('rejects out-of-range spring, cubic bezier x, and steps parameters', () => {
    expect(EaseSpec.safeParse({ type: 'spring', mass: 0 }).success).toBe(false)
    expect(EaseSpec.safeParse({ type: 'spring', stiffness: 5 }).success).toBe(false)
    expect(EaseSpec.safeParse({ type: 'steps', count: 0 }).success).toBe(false)
    expect(EaseSpec.safeParse({ type: 'cubic', p: [-0.1, 0, 0.5, 1] }).success).toBe(false)
    expect(EaseSpec.safeParse({ type: 'cubic', p: [0.2, -0.5, 1.2, 1.5] }).success).toBe(false)
    expect(EaseSpec.safeParse({ type: 'cubic', p: [0.2, -0.5, 0.8, 1.5] }).success).toBe(true)
    expect(EaseSpec.safeParse('unknownEase').success).toBe(false)
  })
})

describe('MotionClip', () => {
  it('parses enter, loop, exit, and transform clips with defaults', () => {
    const enter = EnterClip.parse({ id: 'c1', kind: 'enter', style: 'slideIn', start: 0, duration: 0.6 })
    expect(enter.holdBefore).toBe(true)
    expect(enter.ease).toBe('power3.out')

    const loop = LoopClip.parse({ id: 'c2', kind: 'loop', style: 'float', start: 0.6, duration: 2 })
    expect(loop.end).toBeUndefined()
    expect(loop.repeat).toBeUndefined()

    const exit = ExitClip.parse({ id: 'c3', kind: 'exit', style: 'fadeOut', start: 4.4, duration: 0.6 })
    expect(exit.holdAfter).toBe(true)

    const transform = TransformClip.parse({
      id: 'c4',
      kind: 'transform',
      start: 1.5,
      duration: 0.8,
      dx: 120,
      rotation: -15,
      ease: { type: 'spring', mass: 1, stiffness: 300, damping: 20 },
    })
    expect(transform.dx).toBe(120)
    expect(transform.dy).toBe(0)
    expect(transform.scaleX).toBe(1)
    expect(transform.opacity).toBe(1)
    expect(transform.blur).toBe(0)
    expect(transform.holdAfter).toBe(true)

    expect(MotionClip.parse(enter)).toEqual(enter)
    expect(MotionClip.parse(loop)).toEqual(loop)
    expect(MotionClip.parse(exit)).toEqual(exit)
    expect(MotionClip.parse(transform)).toEqual(transform)
  })

  it('rejects clip durations below 0.05s or above 60s and loop end before start', () => {
    expect(EnterClip.safeParse({ id: 'c1', kind: 'enter', style: 'fadeIn', start: 0, duration: 0.01 }).success).toBe(
      false,
    )
    expect(EnterClip.safeParse({ id: 'c1', kind: 'enter', style: 'fadeIn', start: 0, duration: 61 }).success).toBe(
      false,
    )
    expect(
      LoopClip.safeParse({ id: 'c2', kind: 'loop', style: 'float', start: 2, duration: 1, end: 1.5 }).success,
    ).toBe(false)
  })
})

describe('MotionPath', () => {
  it('requires at least two points and defaults handles to zero', () => {
    const parsed = MotionPath.parse({
      points: [
        { x: 0, y: 0 },
        { x: 200, y: -120, inX: -40, inY: 0 },
      ],
    })
    expect(parsed.points[0]).toEqual({ x: 0, y: 0, inX: 0, inY: 0, outX: 0, outY: 0 })
    expect(parsed.closed).toBe(false)
    expect(parsed.autoRotate).toBe(false)
    expect(parsed.duration).toBe(1.5)
    expect(MotionPath.safeParse({ points: [{ x: 0, y: 0 }] }).success).toBe(false)
  })
})

describe('LayerMotion', () => {
  it('validates active spans, stackable clips, and motion path together', () => {
    const motion = LayerMotion.parse({
      trimStart: 0.5,
      trimEnd: 5,
      origin: { x: 0.5, y: 1 },
      clips: [
        { id: 'c1', kind: 'enter', style: 'slideIn', start: 0.5, duration: 0.6, direction: 'left', distancePct: 12 },
        { id: 'c2', kind: 'enter', style: 'blurIn', start: 0.5, duration: 0.5, intensity: 1.5 },
        { id: 'c3', kind: 'transform', start: 2, duration: 1, dx: 80, dy: -40 },
      ],
      path: {
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 50 },
        ],
      },
    })
    expect(motion.clips).toHaveLength(3)
    expect(motion.trimStart).toBe(0.5)
    expect(motion.trimEnd).toBe(5)
    expect(hasLayerMotion(motion)).toBe(true)
    expect(hasLayerMotion(LayerMotion.parse({}))).toBe(false)
    expect(hasLayerMotion(undefined)).toBe(false)
    expect(LayerMotion.safeParse({ trimStart: 3, trimEnd: 2 }).success).toBe(false)
    expect(
      LayerMotion.safeParse({
        clips: [
          { id: 'dup', kind: 'enter', style: 'fadeIn', start: 0, duration: 0.5 },
          { id: 'dup', kind: 'exit', style: 'fadeOut', start: 1, duration: 0.5 },
        ],
      }).success,
    ).toBe(false)
  })
})

describe('AudioClip and FrameTimeline', () => {
  it('parses audio clips and frame timeline with defaults', () => {
    const clip = AudioClip.parse({ id: 'a1', assetId: 'aud_1', name: 'Upbeat Track', start: 0, duration: 8 })
    expect(clip).toMatchObject({
      lane: 0,
      sourceStart: 0,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      playbackRate: 1,
    })

    const timeline = FrameTimeline.parse({ duration: 10, fps: 60, loop: false, audio: [clip] })
    expect(timeline.duration).toBe(10)
    expect(timeline.fps).toBe(60)
    expect(timeline.audio).toHaveLength(1)

    expect(FrameTimeline.parse({}).loop).toBe(false)
    expect(resolveFrameTimeline(undefined)).toEqual({
      duration: DEFAULT_TIMELINE_DURATION,
      fps: DEFAULT_TIMELINE_FPS,
      loop: false,
      audio: [],
    })
    expect(ChoreographyStyleId.options).toEqual(['energetic', 'elegant', 'snappy', 'editorial', 'minimal', 'dramatic'])
    expect(
      FrameTimeline.safeParse({
        audio: [
          { id: 'dup', assetId: 'aud_1', name: 'A', start: 0, duration: 1 },
          { id: 'dup', assetId: 'aud_2', name: 'B', start: 1, duration: 1 },
        ],
      }).success,
    ).toBe(false)
  })
})

describe('VideoPaint and design v24 compatibility', () => {
  it('parses VideoPaint inside Paint union and bumps SCHEMA_VERSION to at least 24', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(24)
    const video = VideoPaint.parse({ type: 'video', assetId: 'vid_1', posterAssetId: 'img_poster' })
    expect(video).toMatchObject({
      type: 'video',
      assetId: 'vid_1',
      posterAssetId: 'img_poster',
      fit: 'fill',
      opacity: 1,
      sourceStart: 0,
      volume: 1,
      playbackRate: 1,
      loop: true,
    })
    expect(Paint.parse(video)).toEqual(video)
    expect(VideoPaint.safeParse({ type: 'video', assetId: 'vid_1', sourceEnd: -1 }).success).toBe(false)
    expect(VideoPaint.safeParse({ type: 'video', assetId: 'vid_1', sourceStart: 5, sourceEnd: 3 }).success).toBe(false)
  })

  it('keeps existing v23 static designs parsing unchanged and reports animation & media assets', () => {
    const v23 = baseDesign()
    const parsed = parseDesign(v23)
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(isFrameAnimated(parsed.design, 'f1')).toBe(false)
    expect(mediaAssetIds(parsed.design)).toEqual({ images: [], videos: [], audio: [] })

    const animated = parseDesign({
      ...v23,
      frames: {
        f1: {
          ...v23.frames.f1,
          timeline: {
            duration: 10,
            fps: 30,
            loop: true,
            audio: [{ id: 'a1', assetId: 'aud_bgm', name: 'BGM', start: 0, duration: 10 }],
          },
        },
      },
      nodes: {
        g1: {
          ...v23.nodes.g1,
          props: {
            ...v23.nodes.g1.props,
            fills: [{ type: 'video', assetId: 'vid_hero', posterAssetId: 'img_poster' }],
            motion: {
              trimStart: 0,
              trimEnd: 5,
              clips: [{ id: 'c1', kind: 'enter', style: 'popIn', start: 0, duration: 0.5 }],
            },
          },
        },
      },
    })
    expect(animated.success).toBe(true)
    if (!animated.success) return
    expect(isFrameAnimated(animated.design, 'f1')).toBe(true)
    expect(imageAssetIds(animated.design)).toEqual(['img_poster'])
    expect(mediaAssetIds(animated.design)).toEqual({
      images: ['img_poster'],
      videos: ['vid_hero'],
      audio: ['aud_bgm'],
    })
    expect(designAssetIds(animated.design)).toEqual(['aud_bgm', 'img_poster', 'vid_hero'])
  })
})

describe('Animated and snapshot ExportRequest', () => {
  it('supports mp4, webm, gif and static snapshot timestamp options', () => {
    expect(ExportType.options).toEqual(['png', 'jpg', 'webp', 'pdf', 'svg', 'mp4', 'webm', 'gif'])
    expect(ANIMATED_EXPORT_TYPES).toEqual(['mp4', 'webm', 'gif'])
    expect(isAnimatedExport('mp4')).toBe(true)
    expect(isAnimatedExport('webm')).toBe(true)
    expect(isAnimatedExport('gif')).toBe(true)
    expect(isAnimatedExport('png')).toBe(false)

    const videoReq = ExportRequest.parse({ frameIds: ['f1'], type: 'mp4', fps: 60, duration: 10, scale: 2 })
    expect(videoReq.fps).toBe(60)
    expect(videoReq.duration).toBe(10)

    const snapReq = ExportRequest.parse({ frameIds: ['f1'], type: 'png', at: 2.5, atMode: 'live' })
    expect(snapReq.at).toBe(2.5)
    expect(snapReq.atMode).toBe('live')

    expect(MAX_ANIMATED_EXPORT_PIXELS).toBe(8_300_000)
    expect(animatedExportFits({ width: 1920, height: 1080 }, 2)).toBe(true)
    expect(animatedExportFits({ width: 1920, height: 1080 }, 3)).toBe(false)
  })
})
