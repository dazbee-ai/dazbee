import { afterEach, beforeAll, describe, expect, it } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import type { ResourceBytes } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { Design, parseDesign, type VideoPaint } from '@dazbee/schema'

import {
  collectFrameAudioSources,
  createPcmAudioMuxHook,
  decodeWavPcm,
  mixAudioTracksToPcm,
  type StereoPcm,
} from './audio-export.ts'
import { exportDesign } from './export.ts'
import { createVideoFrameProvider, videoMediaTimeAt } from './media-decode.ts'
import { demuxMp4Video, keyframeAtOrBefore, sampleIndexForTime } from './mp4-demux.ts'
import {
  animatedFixture,
  concatBytes,
  fullBox,
  installFailingSecondDecoder,
  installFakeAudioEncoder,
  installFakeWebmEncoder,
  installStreamingVideoDecoder,
  makeFloatWav,
  makeStereoWav,
  makeSyntheticMp4,
  parseGifGces,
  saveRestoreGlobals,
  u32,
} from './test-media-fixtures.ts'
import { exportAnimatedDesign, exportGif, exportVideo } from './video-export.ts'
import { MP4_CODECS, pickSupportedVideoCodec, probeVideoFormats, type VideoEncoderCtor } from './webcodecs.ts'
import { readZip } from './zip.ts'

let ck: CanvasKit
const bytes: ResourceBytes = { fonts: [], fallbackFamilies: [], images: {} }

beforeAll(async () => {
  ck = await loadCanvasKit()
})

describe('GIF, video, and animated export', () => {
  const restore = saveRestoreGlobals(['VideoEncoder', 'VideoFrame', 'EncodedVideoChunk'])
  afterEach(restore)

  it('exports transparent GIF89a with progress, cancels on AbortSignal, and zips multi-frame exports', async () => {
    const design = animatedFixture()
    const ticks: [number, number][] = []
    const gifBytes = await exportGif(ck, design, 'f1', bytes, {
      fps: 24,
      duration: 0.5,
      onProgress: (done, total) => ticks.push([done, total]),
    })
    expect(new TextDecoder().decode(gifBytes.slice(0, 6))).toBe('GIF89a')
    expect(parseGifGces(gifBytes).some((g) => g.transparent)).toBe(true)
    expect(ticks).toHaveLength(12)
    expect(ticks.at(-1)).toEqual([12, 12])

    const controller = new AbortController()
    await expect(
      exportGif(ck, design, 'f1', bytes, {
        fps: 24,
        duration: 0.5,
        signal: controller.signal,
        onProgress: (done) => {
          if (done >= 3) controller.abort()
        },
      }),
    ).rejects.toThrow(/cancelled/i)

    const zipped = await exportAnimatedDesign(ck, design, { frameIds: ['f1', 'f2'], type: 'gif', duration: 0.5 }, bytes)
    expect(zipped.type).toBe('application/zip')
    expect(readZip(zipped.bytes).map((e) => e.path)).toEqual(['Badge.gif', 'Badge Alt.gif'])
  })

  it('uses error-diffused centisecond GIF delays, caps >50 fps, and sets dispose=2 before transparent frames', async () => {
    const design = animatedFixture()
    for (const [fps, expectedFrames] of [
      [24, 24],
      [60, 50],
    ] as const) {
      const gces = parseGifGces(await exportGif(ck, design, 'f2', bytes, { fps, duration: 1 }))
      expect(gces).toHaveLength(expectedFrames)
      expect(gces.reduce((sum, g) => sum + g.delayCs, 0)).toBe(100)
      for (const g of gces) expect(g.delayCs).toBeGreaterThanOrEqual(2)
    }

    const parsed = parseDesign({
      meta: { designId: 'd-disp', name: 'Disposal' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: {
        f1: { pageId: 'p1', name: 'Mixed', width: 24, height: 24, x: 0, y: 0, fills: [], order: 'a0' },
        fSemi: {
          pageId: 'p1',
          name: 'Semi',
          width: 24,
          height: 24,
          x: 40,
          y: 0,
          fills: [{ type: 'solid', color: '#FF0000C8' }],
          order: 'a1',
        },
      },
      nodes: {
        cover: {
          type: 'graphic',
          parentId: 'f1',
          link: 'lk1',
          index: 'a0',
          name: 'Cover',
          props: {
            x: 0,
            y: 0,
            width: 24,
            height: 24,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#22AA44FF' }],
            motion: { trimStart: 0, trimEnd: 0.2, clips: [] },
          },
        },
      },
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const mixedGces = parseGifGces(await exportGif(ck, parsed.design, 'f1', bytes, { fps: 10, duration: 0.5 }))
    const firstTrans = mixedGces.findIndex((g) => g.transparent)
    expect(firstTrans).toBeGreaterThan(0)
    expect(mixedGces[firstTrans - 1]).toMatchObject({ transparent: false, dispose: 2 })
    expect(
      parseGifGces(await exportGif(ck, parsed.design, 'fSemi', bytes, { fps: 10, duration: 0.2 })).every(
        (g) => !g.transparent,
      ),
    ).toBe(true)
  })

  it('supports static timestamped PNG/SVG snapshots, probes formats in Node, and enforces 4K ceiling', async () => {
    const design = animatedFixture()
    const atStart = exportDesign(ck, design, { frameIds: ['f1'], type: 'png', at: 0, atMode: 'live' }, bytes)
    const atEnd = exportDesign(ck, design, { frameIds: ['f1'], type: 'png', at: 0.5, atMode: 'live' }, bytes)
    expect(Buffer.compare(atStart.bytes, atEnd.bytes)).not.toBe(0)
    expect(
      Buffer.compare(
        atEnd.bytes,
        exportDesign(ck, design, { frameIds: ['f1'], type: 'png', at: 0.5, atMode: 'live' }, bytes).bytes,
      ),
    ).toBe(0)
    const svgSnap = exportDesign(ck, design, { frameIds: ['f1'], type: 'svg', at: 0.25, atMode: 'live' }, bytes)
    expect(svgSnap.type).toBe('image/svg+xml')
    expect(new TextDecoder().decode(svgSnap.bytes)).toContain('<svg')

    expect(await probeVideoFormats()).toEqual({ mp4: null, webm: null, gif: true, aac: false, opus: false })
    const baseFrame = design.frames['f1']
    if (!baseFrame) throw new Error('missing f1')
    const huge = { ...design, frames: { ...design.frames, f1: { ...baseFrame, width: 3000, height: 3000 } } }
    await expect(exportAnimatedDesign(ck, huge, { frameIds: ['f1'], type: 'gif', scale: 1 }, bytes)).rejects.toThrow(
      /max 4K/i,
    )
  })

  it('filters H.264 levels by resolution, writes opaque WebM without AlphaMode, and propagates muxer errors', async () => {
    const probed: string[] = []
    const FakeEnc = {
      async isConfigSupported(cfg: { codec: string }) {
        probed.push(cfg.codec)
        return { supported: cfg.codec === 'avc1.42001f' || cfg.codec === 'avc1.640033' }
      },
    } as unknown as VideoEncoderCtor
    expect(await pickSupportedVideoCodec(FakeEnc, MP4_CODECS, 1080, 1080, 30)).toBe('avc1.640033')
    expect(probed).not.toContain('avc1.42001f')
    probed.length = 0
    expect(await pickSupportedVideoCodec(FakeEnc, MP4_CODECS, 3840, 2160, 30)).toBe('avc1.640033')
    expect(probed).toEqual(['avc1.640033'])

    const OnlyL31 = {
      async isConfigSupported(cfg: { codec: string }) {
        return { supported: cfg.codec === 'avc1.42001f' }
      },
    } as unknown as VideoEncoderCtor
    expect(await pickSupportedVideoCodec(OnlyL31, MP4_CODECS, 1280, 720, 30)).toBe('avc1.42001f')
    expect(await pickSupportedVideoCodec(OnlyL31, MP4_CODECS, 1080, 1080, 30)).toBeNull()

    const encState = installFakeWebmEncoder()
    const design = animatedFixture()
    const webm = await exportVideo(ck, design, 'f2', 'webm', bytes, { fps: 10, duration: 0.1 })
    let hasAlphaMode = false
    for (let i = 0; i < webm.length - 3; i += 1) {
      if (webm[i] === 0x53 && webm[i + 1] === 0xc0 && webm[i + 2] === 0x81 && webm[i + 3] === 0x01) {
        hasAlphaMode = true
        break
      }
    }
    expect(hasAlphaMode).toBe(false)
    encState.emitInvalidChunk = true
    await expect(exportVideo(ck, design, 'f2', 'webm', bytes, { fps: 10, duration: 0.1 })).rejects.toThrow(
      /muxer copy failed/,
    )
  })
})

describe('audio export', () => {
  const restore = saveRestoreGlobals(['AudioEncoder', 'AudioData', 'VideoEncoder', 'VideoFrame'])
  afterEach(restore)

  it('collects unmuted audio clips and visible video audio, honoring motion.disabled and hidden ancestors', () => {
    const vid = (id: string, parentId: string, index: string, assetId: string, fill: object, motion?: object) => [
      id,
      {
        type: 'graphic',
        parentId,
        name: id,
        link: id,
        index,
        props: {
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          shape: { kind: 'rect' },
          fills: [{ type: 'video', assetId, fit: 'fill', ...fill }],
          ...(motion ? { motion } : {}),
        },
      },
    ]
    const design = Design.parse({
      meta: { designId: 'd1', name: 'Audio mix' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: {
        f1: {
          pageId: 'p1',
          name: 'Main',
          order: 'a0',
          x: 0,
          y: 0,
          width: 400,
          height: 400,
          timeline: {
            duration: 5,
            fps: 30,
            loop: true,
            audio: [
              {
                id: 'a1',
                assetId: 'bgm',
                name: 'Music',
                lane: 0,
                start: 0,
                duration: 5,
                sourceStart: 1,
                volume: 0.8,
                fadeIn: 0.5,
                fadeOut: 1,
              },
              {
                id: 'a2',
                assetId: 'muted',
                name: 'Muted',
                lane: 1,
                start: 0,
                duration: 3,
                sourceStart: 0,
                volume: 1,
                muted: true,
              },
            ],
          },
        },
      },
      nodes: Object.fromEntries([
        vid('v1', 'f1', 'a0', 'vid-loud', { volume: 0.5, muted: false }, { trimStart: 1, trimEnd: 4, clips: [] }),
        vid('v2', 'f1', 'a1', 'vid-full', { volume: 0.9 }, { disabled: true, trimStart: 2, trimEnd: 3, clips: [] }),
        vid('v3', 'f1', 'a2', 'vid-muted', { muted: true }),
        [
          'hg',
          {
            type: 'group',
            parentId: 'f1',
            name: 'H',
            link: 'hg',
            index: 'a3',
            props: { x: 0, y: 0, width: 100, height: 100, visible: false },
          },
        ],
        vid('v4', 'hg', 'a0', 'vid-hidden', { volume: 1 }),
      ]),
    })
    const sources = collectFrameAudioSources(design, 'f1', 5)
    expect(sources.map((s) => s.assetId)).toEqual(['bgm', 'vid-loud', 'vid-full'])
    expect(sources[0]).toMatchObject({ start: 0, duration: 5, sourceStart: 1, volume: 0.8, fadeIn: 0.5, fadeOut: 1 })
    expect(sources[1]).toMatchObject({ start: 1, duration: 3, volume: 0.5 })
    expect(sources[2]).toMatchObject({ start: 0, duration: 5, volume: 0.9 })
  })

  it('decodes 16-bit/float WAV PCM, rejects invalid float depth, sanitizes NaN/Infinity, and mixes tracks', () => {
    const pcm = decodeWavPcm(makeStereoWav(48_000, 240, 0.5, -0.25))
    expect([pcm?.sampleRate, pcm?.left.length]).toEqual([48_000, 240])
    expect(pcm?.left[0]).toBeCloseTo(0.5, 3)
    expect(pcm?.right[0]).toBeCloseTo(-0.25, 3)

    expect(decodeWavPcm(makeFloatWav(48_000, [0, 0], 16, 3))).toBeNull()
    const f32 = decodeWavPcm(makeFloatWav(48_000, [0.5, Number.NaN, Number.POSITIVE_INFINITY, -0.25], 32, 3))
    expect(Array.from(f32?.left ?? []).map((v) => Math.round(v * 100) / 100)).toEqual([0.5, 0, 0, -0.25])
    const f64 = decodeWavPcm(makeFloatWav(48_000, [0.25, Number.NEGATIVE_INFINITY], 64, 3))
    expect(Array.from(f64?.left ?? []).map((v) => Math.round(v * 100) / 100)).toEqual([0.25, 0])

    const sr = 1000
    const tone: StereoPcm = {
      sampleRate: sr,
      left: new Float32Array(500).fill(0.8),
      right: new Float32Array(500).fill(0.4),
    }
    const track = (over: object) => ({
      assetId: 'a',
      pcm: tone,
      start: 0,
      duration: 1,
      sourceStart: 0,
      playbackRate: 1,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      loop: false,
      ...over,
    })
    const mixed = mixAudioTracksToPcm([track({ fadeIn: 0.2, fadeOut: 0.2, loop: true })], 1, sr)
    expect(mixed.left[0]).toBeCloseTo(0, 3)
    expect(mixed.left[500]).toBeCloseTo(0.8, 3)
    expect(mixed.left[900]).toBeCloseTo(0.4, 2)

    const loud = mixAudioTracksToPcm(
      [track({ duration: 0.2, volume: 2 }), track({ duration: 0.2, volume: 2 })],
      0.2,
      sr,
    )
    expect(loud.left[50]).toBeLessThanOrEqual(1)
    expect(loud.left[50]).toBeGreaterThan(0.98)

    const full: StereoPcm = {
      sampleRate: sr,
      left: new Float32Array(1000).fill(1),
      right: new Float32Array(1000).fill(1),
    }
    const asym = mixAudioTracksToPcm([track({ pcm: full, volume: 0.8, fadeOut: 0.8 })], 1, sr)
    expect([asym.left[100], asym.left[600]]).toEqual([expect.closeTo(0.8, 2), expect.closeTo(0.4, 2)])
    const overlap = mixAudioTracksToPcm([track({ pcm: full, volume: 0.8, fadeIn: 0.9, fadeOut: 0.3 })], 1, sr)
    expect([overlap.left[750], overlap.left[875]]).toEqual([expect.closeTo(0.8, 2), expect.closeTo(0.4, 2)])
  })

  it('encodes planar stereo AAC/Opus chunks, propagates callback throws, and honors AbortSignal backpressure', async () => {
    const stats = installFakeAudioEncoder()
    const chunks: number[] = []
    const hook = createPcmAudioMuxHook({
      sampleRate: 48_000,
      left: new Float32Array(2500),
      right: new Float32Array(2500),
    })
    if (!hook) throw new Error('expected hook')
    await hook.encodeInto('aac', (c) => chunks.push(c.timestamp))
    await hook.encodeInto('opus', (c) => chunks.push(c.timestamp))
    expect(stats.codecsConfigured).toEqual(['mp4a.40.2', 'opus'])
    expect([chunks.length, stats.closedAudioData]).toEqual([6, 6])

    await expect(
      hook.encodeInto('aac', () => {
        throw new Error('muxer rejected audio chunk')
      }),
    ).rejects.toThrow(/muxer rejected audio chunk/)

    stats.queueStep = 10
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 10)
    await expect(hook.encodeInto('aac', () => {}, controller.signal)).rejects.toThrow(/cancelled/i)
  })
})

describe('MP4 demux and video frame decoding', () => {
  const restore = saveRestoreGlobals(['VideoDecoder', 'EncodedVideoChunk'])
  afterEach(restore)

  it('demuxes H.264 MP4 samples, handles mdhd sentinels, rejects malformed buffers, and maps videoMediaTimeAt', () => {
    const mp4 = makeSyntheticMp4(320, 240)
    const demux = demuxMp4Video(mp4)
    if (!demux) throw new Error('expected demux')
    expect(demux).toMatchObject({ codec: 'avc1.64002a', codedWidth: 320, codedHeight: 240 })
    expect(demux.durationSec).toBeCloseTo(0.3, 4)
    const first = demux.samples[0]
    if (!first) throw new Error('expected sample')
    expect(Array.from(mp4.subarray(first.offset, first.offset + first.size))).toEqual([1, 2, 3, 4])
    expect([sampleIndexForTime(demux.samples, 150_000), keyframeAtOrBefore(demux.samples, 2)]).toEqual([1, 0])

    expect(demuxMp4Video(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBeNull()
    expect(
      demuxMp4Video(
        makeSyntheticMp4(64, 48, { stszOverride: fullBox('stsz', 0, concatBytes([u32(4), u32(0xffff_ffff)])) }),
      ),
    ).toBeNull()
    expect(
      demuxMp4Video(makeSyntheticMp4(64, 48, { mdhdVersion: 0, mdhdDuration: 0xffff_ffff }))?.durationSec,
    ).toBeCloseTo(0.3, 4)
    expect(
      demuxMp4Video(makeSyntheticMp4(64, 48, { mdhdVersion: 1, mdhdDuration: [0xffff_ffff, 0xffff_ffff] }))
        ?.durationSec,
    ).toBeCloseTo(0.3, 4)
    expect(demuxMp4Video(makeSyntheticMp4(64, 48, { mdhdVersion: 2 }))).toBeNull()

    const paint: VideoPaint = {
      type: 'video',
      assetId: 'v1',
      fit: 'fill',
      opacity: 1,
      visible: true,
      sourceStart: 1,
      sourceEnd: 3,
      volume: 1,
      playbackRate: 2,
      loop: true,
    }
    expect(videoMediaTimeAt(paint, { trimStart: 0.5, trimEnd: 3, clips: [] }, 5, 0.2)).toBeNull()
    expect(videoMediaTimeAt(paint, { trimStart: 0.5, trimEnd: 3, clips: [] }, 5, 1.0)).toBeCloseTo(2.0, 4)
    expect(videoMediaTimeAt(paint, { trimStart: 0.5, trimEnd: 3, clips: [] }, 5, 1.75)).toBeCloseTo(1.5, 4)
    expect(videoMediaTimeAt({ ...paint, loop: false }, { trimStart: 0.5, trimEnd: 3, clips: [] }, 5, 2.5)).toBe(3)
    expect(videoMediaTimeAt(paint, { disabled: true, trimStart: 2, trimEnd: 3, clips: [] }, 5, 0.25)).toBeCloseTo(
      1.5,
      4,
    )
    expect(videoMediaTimeAt({ ...paint, loop: false }, undefined, 5, 4, 2)).toBeCloseTo(2, 4)
  })

  it('decodes sequential GOP frames in O(N) CPU images, resets on backward seek, and cleans up on errors', async () => {
    const stats = installStreamingVideoDecoder()
    const makeDesign = (ids: string[]) =>
      Design.parse({
        meta: { designId: 'd2', name: 'GOP' },
        pages: { p1: { name: 'Page 1', order: 'a0' } },
        frames: { f1: { pageId: 'p1', name: 'Main', order: 'a0', x: 0, y: 0, width: 100, height: 100 } },
        nodes: Object.fromEntries(
          ids.map((assetId, i) => [
            `n${i}`,
            {
              type: 'graphic',
              parentId: 'f1',
              name: assetId,
              link: `l${i}`,
              index: `a${i}`,
              props: {
                x: 0,
                y: 0,
                width: 50,
                height: 50,
                shape: { kind: 'rect' },
                fills: [{ type: 'video', assetId, fit: 'fill' }],
              },
            },
          ]),
        ),
      })

    const provider = createVideoFrameProvider(ck, makeDesign(['v1']), 'f1', {
      v1: makeSyntheticMp4(4, 8, { sampleCount: 6 }),
    })
    if (!provider) throw new Error('expected provider')
    for (let i = 0; i < 5; i += 1) {
      const m = await provider.videoFramesAt(i * 0.1)
      expect([m?.get('v1')?.width(), m?.get('v1')?.height()]).toEqual([4, 6])
    }
    expect([stats.totalDecodes, stats.flushCalls, stats.openFrames]).toEqual([5, 0, 0])
    expect(stats.peakOpenFrames).toBeLessThanOrEqual(1)
    expect((await provider.videoFramesAt(0))?.get('v1')?.width()).toBe(4)

    stats.throwOnCopy = true
    await expect(provider.videoFramesAt(0.5)).rejects.toThrow(/simulated readback failure/)
    expect(stats.openFrames).toBe(0)
    provider.close()
    expect(stats.decoderClosed).toBe(true)

    const failStats = installFailingSecondDecoder()
    const mp4 = makeSyntheticMp4(4, 4)
    expect(() => createVideoFrameProvider(ck, makeDesign(['v1', 'v2']), 'f1', { v1: mp4, v2: mp4 })).toThrow(
      /unsupported codec/,
    )
    expect([failStats.created, failStats.closed]).toEqual([2, 2])
  })
})
