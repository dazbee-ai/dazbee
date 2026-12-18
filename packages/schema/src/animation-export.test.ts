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
  batchExportPath,
  ExportBatchRequest,
  exportFits,
  ExportRequest,
  ExportType,
  isAnimatedExport,
  MAX_ANIMATED_EXPORT_PIXELS,
  MAX_EXPORT_PIXELS,
  MAX_EXPORT_SIDE,
  numberedFrameNames,
  safeFileName,
} from './export.ts'
import { Paint, VideoPaint } from './paint.ts'

const baseDesign = () => ({
  meta: { designId: 'd1', name: 'Ad Set' },
  pages: { p1: { name: 'Page 1', order: 'a0' } },
  frames: {
    f1: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, fills: [], order: 'a0' },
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

const namedFrame = (pageId: string, name: string, order: string) => ({
  pageId,
  name,
  width: 100,
  height: 100,
  x: 0,
  y: 0,
  fills: [],
  order,
})

describe('animation schemas & v23/v24 compatibility', () => {
  it('validates EaseSpec variants, defaults, and range rejections', () => {
    expect(EaseSpec.parse('power3.out')).toBe('power3.out')
    expect(EaseSpec.parse({ type: 'cubic', p: [0.22, -0.5, 0.36, 1.5] })).toEqual({
      type: 'cubic',
      p: [0.22, -0.5, 0.36, 1.5],
    })
    expect(EaseSpec.parse({ type: 'elastic', mode: 'out' })).toEqual({
      type: 'elastic',
      mode: 'out',
      amplitude: 1,
      period: 0.35,
    })
    expect(EaseSpec.parse({ type: 'spring' })).toEqual({ type: 'spring', mass: 1, stiffness: 220, damping: 18 })
    expect(EaseSpec.parse({ type: 'rough' })).toEqual({ type: 'rough', strength: 1, points: 20, seed: 1 })
    for (const bad of [
      { type: 'spring', mass: 0 },
      { type: 'spring', stiffness: 5 },
      { type: 'steps', count: 0 },
      { type: 'cubic', p: [-0.1, 0, 0.5, 1] },
      { type: 'cubic', p: [0.2, 0, 1.2, 1] },
      'unknownEase',
    ])
      expect(EaseSpec.safeParse(bad).success).toBe(false)
  })

  it('validates MotionClip kinds, duration/loop bounds, and MotionPath point minimums', () => {
    const enter = EnterClip.parse({ id: 'c1', kind: 'enter', style: 'slideIn', start: 0, duration: 0.6 })
    const loop = LoopClip.parse({ id: 'c2', kind: 'loop', style: 'float', start: 0.6, duration: 2 })
    const exit = ExitClip.parse({ id: 'c3', kind: 'exit', style: 'fadeOut', start: 4.4, duration: 0.6 })
    const transform = TransformClip.parse({ id: 'c4', kind: 'transform', start: 1.5, duration: 0.8, dx: 120 })
    expect([enter.holdBefore, exit.holdAfter, transform.scaleX, transform.opacity, transform.holdAfter]).toEqual([
      true,
      true,
      1,
      1,
      true,
    ])
    for (const clip of [enter, loop, exit, transform]) expect(MotionClip.parse(clip)).toEqual(clip)

    expect(EnterClip.safeParse({ id: 'c1', kind: 'enter', style: 'fadeIn', start: 0, duration: 0.01 }).success).toBe(
      false,
    )
    expect(EnterClip.safeParse({ id: 'c1', kind: 'enter', style: 'fadeIn', start: 0, duration: 61 }).success).toBe(
      false,
    )
    expect(
      LoopClip.safeParse({ id: 'c2', kind: 'loop', style: 'float', start: 2, duration: 1, end: 1.5 }).success,
    ).toBe(false)

    const path = MotionPath.parse({
      points: [
        { x: 0, y: 0 },
        { x: 200, y: -120 },
      ],
    })
    expect(path.points[0]).toEqual({ x: 0, y: 0, inX: 0, inY: 0, outX: 0, outY: 0 })
    expect(MotionPath.safeParse({ points: [{ x: 0, y: 0 }] }).success).toBe(false)
  })

  it('validates LayerMotion spans/uniqueness and FrameTimeline / AudioClip defaults', () => {
    const motion = LayerMotion.parse({
      trimStart: 0.5,
      trimEnd: 5,
      clips: [{ id: 'c1', kind: 'enter', style: 'slideIn', start: 0.5, duration: 0.6 }],
      path: {
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 50 },
        ],
      },
    })
    expect([hasLayerMotion(motion), hasLayerMotion(LayerMotion.parse({})), hasLayerMotion(undefined)]).toEqual([
      true,
      false,
      false,
    ])
    expect(LayerMotion.safeParse({ trimStart: 3, trimEnd: 2 }).success).toBe(false)
    expect(
      LayerMotion.safeParse({
        clips: [
          { id: 'dup', kind: 'enter', style: 'fadeIn', start: 0, duration: 0.5 },
          { id: 'dup', kind: 'exit', style: 'fadeOut', start: 1, duration: 0.5 },
        ],
      }).success,
    ).toBe(false)

    const audio = AudioClip.parse({ id: 'a1', assetId: 'aud_1', name: 'Track', start: 0, duration: 8 })
    expect(audio).toMatchObject({ lane: 0, sourceStart: 0, volume: 1, playbackRate: 1 })
    expect(resolveFrameTimeline(undefined)).toEqual({
      duration: DEFAULT_TIMELINE_DURATION,
      fps: DEFAULT_TIMELINE_FPS,
      loop: false,
      audio: [],
    })
    expect(ChoreographyStyleId.options).toEqual(['energetic', 'elegant', 'snappy', 'editorial', 'minimal', 'dramatic'])
    expect(
      FrameTimeline.safeParse({
        audio: [audio, { ...audio, assetId: 'aud_2' }],
      }).success,
    ).toBe(false)
  })

  it('keeps SCHEMA_VERSION >= 24, v23 static design compatibility, VideoPaint bounds, and animated mediaAssetIds', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(24)
    const video = VideoPaint.parse({ type: 'video', assetId: 'vid_1', posterAssetId: 'img_poster' })
    expect(Paint.parse(video)).toMatchObject({ type: 'video', fit: 'fill', loop: true, playbackRate: 1 })
    expect(VideoPaint.safeParse({ type: 'video', assetId: 'vid_1', sourceEnd: -1 }).success).toBe(false)
    expect(VideoPaint.safeParse({ type: 'video', assetId: 'vid_1', sourceStart: 5, sourceEnd: 3 }).success).toBe(false)

    const v23 = baseDesign()
    const staticParsed = parseDesign(v23)
    if (!staticParsed.success) throw new Error(staticParsed.errors.join('\n'))
    expect(isFrameAnimated(staticParsed.design, 'f1')).toBe(false)
    expect(mediaAssetIds(staticParsed.design)).toEqual({ images: [], videos: [], audio: [] })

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
            motion: { clips: [{ id: 'c1', kind: 'enter', style: 'popIn', start: 0, duration: 0.5 }] },
          },
        },
      },
    })
    if (!animated.success) throw new Error(animated.errors.join('\n'))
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

describe('export requests, limits & file naming', () => {
  it('validates static, animated, snapshot, and batch ExportRequest schemas and batchExportPath formats', () => {
    expect(ExportType.options).toEqual(['png', 'jpg', 'webp', 'pdf', 'svg', 'mp4', 'webm', 'gif'])
    expect(ANIMATED_EXPORT_TYPES).toEqual(['mp4', 'webm', 'gif'])
    expect([isAnimatedExport('mp4'), isAnimatedExport('gif'), isAnimatedExport('png')]).toEqual([true, true, false])

    expect(ExportRequest.parse({ frameIds: ['f'], type: 'webp' })).toMatchObject({
      type: 'webp',
      scale: 1,
      quality: 90,
    })
    expect(ExportRequest.parse({ frameIds: ['f'], type: 'mp4', fps: 60, duration: 10, scale: 2 })).toMatchObject({
      fps: 60,
      duration: 10,
    })
    expect(ExportRequest.parse({ frameIds: ['f'], type: 'png', at: 2.5, atMode: 'live' })).toMatchObject({
      at: 2.5,
      atMode: 'live',
    })
    for (const scale of [0, 4, 1.5, '2'])
      expect(ExportRequest.safeParse({ frameIds: ['f'], type: 'png', scale }).success).toBe(false)

    const batch = ExportBatchRequest.parse({
      frameIds: ['f1'],
      variants: [{ id: 'v1', label: 'Matcha Latte', frameVariables: { f1: { 'var:headline': 'Matcha' } } }],
      type: 'png',
    })
    expect(batch).toMatchObject({ scale: 1, quality: 90, folderStructure: 'by-variant' })
    expect(batchExportPath('by-variant', 'Matcha Latte', 'Story 9:16', 'png', 1)).toBe('Matcha Latte/Story 9-16.png')
    expect(batchExportPath('by-size', 'Matcha Latte', 'Story 9:16', 'png', 2)).toBe('Story 9-16/Matcha Latte@2x.png')
    expect(batchExportPath('flat', 'Matcha Latte', 'Story 9:16', 'pdf', 2)).toBe('Story 9-16_Matcha Latte.pdf')
  })

  it('enforces exportFits and animatedExportFits pixel and side caps', () => {
    expect([MAX_EXPORT_SIDE, MAX_EXPORT_PIXELS, MAX_ANIMATED_EXPORT_PIXELS]).toEqual([16_383, 50_000_000, 8_300_000])
    expect([
      exportFits({ width: 16_383, height: 100 }, 1),
      exportFits({ width: 16_384, height: 100 }, 1),
      exportFits({ width: 5_461, height: 100 }, 3),
      exportFits({ width: 5_462, height: 100 }, 3),
      exportFits({ width: 10_000, height: 5_000 }, 1),
      exportFits({ width: 10_000, height: 5_001 }, 1),
      animatedExportFits({ width: 1920, height: 1080 }, 2),
      animatedExportFits({ width: 1920, height: 1080 }, 3),
    ]).toEqual([true, false, true, false, true, false, true, false])
  })

  it('sanitizes safeFileName idempotently and deduplicates numberedFrameNames per page without collisions', () => {
    expect([
      safeFileName('Sale/Promo: 50%'),
      safeFileName('  Big    sale  '),
      safeFileName('. . Story'),
      safeFileName('...'),
    ]).toEqual(['Sale-Promo- 50%', 'Big sale', 'Story', 'untitled'])
    for (const raw of ['Sale/Promo', ' . Story ', '.. x', 'a  \u0001 b'])
      expect(safeFileName(safeFileName(raw))).toBe(safeFileName(raw))

    const frames = {
      a: namedFrame('p1', 'Sale', 'a0'),
      b: namedFrame('p1', 'sale', 'a1'),
      c: namedFrame('p1', 'Sale 2', 'a2'),
      d: namedFrame('p1', 'Sale/Promo', 'a3'),
      e: namedFrame('p1', 'Sale-Promo', 'a4'),
      f: namedFrame('p1', '..', 'a5'),
      g: namedFrame('p1', 'untitled', 'a6'),
      other: namedFrame('p2', 'Sale', 'a0'),
    }
    expect(Object.fromEntries(numberedFrameNames({ frames }, 'p1'))).toEqual({
      a: { name: 'Sale', number: null },
      b: { name: 'sale 3', number: 3 },
      c: { name: 'Sale 2', number: null },
      d: { name: 'Sale-Promo', number: null },
      e: { name: 'Sale-Promo 2', number: 2 },
      f: { name: 'untitled', number: null },
      g: { name: 'untitled 2', number: 2 },
    })
    expect([...numberedFrameNames({ frames }, 'p2').values()]).toEqual([{ name: 'Sale', number: null }])
    expect(numberedFrameNames({ frames }, 'p3').size).toBe(0)
  })
})
