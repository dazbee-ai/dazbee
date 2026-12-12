import { afterEach, describe, expect, it } from 'vitest'

import { Design } from '@dazbee/schema'

import {
  collectFrameAudioSources,
  createPcmAudioMuxHook,
  decodeWavPcm,
  mixAudioTracksToPcm,
  type StereoPcm,
} from './audio-export.ts'

/** Builds a valid 16-bit stereo PCM WAV buffer filled with constant values (leftVal, rightVal). */
function makeStereoWav(sampleRate: number, frames: number, leftVal: number, rightVal: number): Uint8Array {
  const dataBytes = frames * 4
  const buf = new Uint8Array(44 + dataBytes)
  const v = new DataView(buf.buffer)
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) buf[off + i] = s.charCodeAt(i)
  }
  writeStr(0, 'RIFF')
  v.setUint32(4, 36 + dataBytes, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, 2, true) // stereo
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * 4, true)
  v.setUint16(32, 4, true)
  v.setUint16(34, 16, true)
  writeStr(36, 'data')
  v.setUint32(40, dataBytes, true)
  const l16 = Math.round(Math.max(-1, Math.min(1, leftVal)) * 32767)
  const r16 = Math.round(Math.max(-1, Math.min(1, rightVal)) * 32767)
  for (let i = 0; i < frames; i += 1) {
    v.setInt16(44 + i * 4, l16, true)
    v.setInt16(44 + i * 4 + 2, r16, true)
  }
  return buf
}

/** Builds a raw RIFF/WAVE buffer with custom formatTag and bitsPerSample for decoder edge tests. */
function makeFloatWav(sampleRate: number, samples: readonly number[], bitsPerSample = 32, formatTag = 3): Uint8Array {
  const bytesPerSample = bitsPerSample / 8
  const dataBytes = samples.length * bytesPerSample
  const buf = new Uint8Array(44 + dataBytes)
  const v = new DataView(buf.buffer)
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) buf[off + i] = s.charCodeAt(i)
  }
  writeStr(0, 'RIFF')
  v.setUint32(4, 36 + dataBytes, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, formatTag, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * bytesPerSample, true)
  v.setUint16(32, bytesPerSample, true)
  v.setUint16(34, bitsPerSample, true)
  writeStr(36, 'data')
  v.setUint32(40, dataBytes, true)
  for (let i = 0; i < samples.length; i += 1) {
    const val = samples[i] ?? 0
    if (bitsPerSample === 64) v.setFloat64(44 + i * 8, val, true)
    else if (bitsPerSample === 32) v.setFloat32(44 + i * 4, val, true)
    else if (bitsPerSample === 16) v.setInt16(44 + i * 2, val, true)
  }
  return buf
}

describe('collectFrameAudioSources', () => {
  it('collects unmuted AudioClips and unmuted visible VideoPaint audio, skipping muted and hidden ones', () => {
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
      nodes: {
        v1: {
          type: 'graphic',
          parentId: 'f1',
          name: 'Video loud',
          link: 'l1',
          index: 'a0',
          props: {
            x: 0,
            y: 0,
            width: 200,
            height: 200,
            shape: { kind: 'rect' },
            fills: [{ type: 'video', assetId: 'vid-loud', fit: 'fill', volume: 0.5, muted: false }],
            motion: { trimStart: 1, trimEnd: 4, clips: [] },
          },
        },
        v2: {
          type: 'graphic',
          parentId: 'f1',
          name: 'Video muted',
          link: 'l2',
          index: 'a1',
          props: {
            x: 0,
            y: 0,
            width: 200,
            height: 200,
            shape: { kind: 'rect' },
            fills: [{ type: 'video', assetId: 'vid-muted', fit: 'fill', muted: true }],
          },
        },
      },
    })

    const sources = collectFrameAudioSources(design, 'f1', 5)
    expect(sources.map((s) => s.assetId)).toEqual(['bgm', 'vid-loud'])
    expect(sources[0]).toMatchObject({ start: 0, duration: 5, sourceStart: 1, volume: 0.8, fadeIn: 0.5, fadeOut: 1 })
    expect(sources[1]).toMatchObject({ start: 1, duration: 3, volume: 0.5 })
  })

  it('keeps video audio across full frame when motion.disabled is true and skips hidden ancestor groups', () => {
    const design = Design.parse({
      meta: { designId: 'd2', name: 'Motion disabled audio' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: {
        f1: { pageId: 'p1', name: 'Main', order: 'a0', x: 0, y: 0, width: 400, height: 400 },
      },
      nodes: {
        vDisabledMotion: {
          type: 'graphic',
          parentId: 'f1',
          name: 'Disabled motion video',
          link: 'l1',
          index: 'a0',
          props: {
            x: 0,
            y: 0,
            width: 200,
            height: 200,
            shape: { kind: 'rect' },
            fills: [{ type: 'video', assetId: 'vid-active', fit: 'fill', volume: 0.9 }],
            motion: { disabled: true, trimStart: 2, trimEnd: 3, clips: [] },
          },
        },
        hiddenGroup: {
          type: 'group',
          parentId: 'f1',
          name: 'Hidden group',
          link: 'l2',
          index: 'a1',
          props: { x: 0, y: 0, width: 200, height: 200, visible: false },
        },
        nestedVideo: {
          type: 'graphic',
          parentId: 'hiddenGroup',
          name: 'Hidden nested video',
          link: 'l3',
          index: 'a0',
          props: {
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            shape: { kind: 'rect' },
            fills: [{ type: 'video', assetId: 'vid-hidden', fit: 'fill', volume: 1 }],
          },
        },
      },
    })

    const sources = collectFrameAudioSources(design, 'f1', 5)
    expect(sources.map((s) => s.assetId)).toEqual(['vid-active'])
    expect(sources[0]).toMatchObject({ start: 0, duration: 5, volume: 0.9 })
  })
})

describe('decodeWavPcm', () => {
  it('decodes 16-bit stereo WAV bytes into planar Float32 stereo PCM', () => {
    const wav = makeStereoWav(48_000, 240, 0.5, -0.25)
    const pcm = decodeWavPcm(wav)
    expect(pcm).not.toBeNull()
    expect(pcm?.sampleRate).toBe(48_000)
    expect(pcm?.left.length).toBe(240)
    expect(pcm?.left[0]).toBeCloseTo(0.5, 3)
    expect(pcm?.right[0]).toBeCloseTo(-0.25, 3)
  })

  it('rejects IEEE float WAV with invalid bit depth and sanitizes NaN/Infinity float samples to 0', () => {
    expect(decodeWavPcm(makeFloatWav(48_000, [0, 0], 16, 3))).toBeNull()

    const f32 = decodeWavPcm(makeFloatWav(48_000, [0.5, Number.NaN, Number.POSITIVE_INFINITY, -0.25], 32, 3))
    expect(f32).not.toBeNull()
    expect(Array.from(f32?.left ?? []).map((v) => Math.round(v * 100) / 100)).toEqual([0.5, 0, 0, -0.25])

    const f64 = decodeWavPcm(makeFloatWav(48_000, [0.25, Number.NEGATIVE_INFINITY], 64, 3))
    expect(f64).not.toBeNull()
    expect(Array.from(f64?.left ?? []).map((v) => Math.round(v * 100) / 100)).toEqual([0.25, 0])
  })
})

describe('mixAudioTracksToPcm', () => {
  it('applies fade-in, fade-out, volume, looping, and soft-knee limiting cleanly', () => {
    const sr = 1000
    const tone: StereoPcm = {
      sampleRate: sr,
      left: new Float32Array(500).fill(0.8),
      right: new Float32Array(500).fill(0.4),
    }
    const mixed = mixAudioTracksToPcm(
      [
        {
          assetId: 'a1',
          pcm: tone,
          start: 0,
          duration: 1,
          sourceStart: 0,
          playbackRate: 1,
          volume: 1,
          fadeIn: 0.2,
          fadeOut: 0.2,
          loop: true,
        },
      ],
      1,
      sr,
    )

    // Sample 0 is at the start of the fade-in ramp (near 0)
    expect(mixed.left[0]).toBeCloseTo(0, 3)
    // Mid-point (0.5s) is full volume (0.8) and looped past 0.5s cleanly
    expect(mixed.left[500]).toBeCloseTo(0.8, 3)
    expect(mixed.right[500]).toBeCloseTo(0.4, 3)
    // Near end (0.9s = halfway through 0.2s fade-out) is ~0.4
    expect(mixed.left[900]).toBeCloseTo(0.4, 2)
    // Multi-track clipping stays bounded <= 1
    const loud = mixAudioTracksToPcm(
      [
        {
          assetId: 'a',
          pcm: tone,
          start: 0,
          duration: 0.2,
          sourceStart: 0,
          playbackRate: 1,
          volume: 2,
          fadeIn: 0,
          fadeOut: 0,
          loop: false,
        },
        {
          assetId: 'b',
          pcm: tone,
          start: 0,
          duration: 0.2,
          sourceStart: 0,
          playbackRate: 1,
          volume: 2,
          fadeIn: 0,
          fadeOut: 0,
          loop: false,
        },
      ],
      0.2,
      sr,
    )
    const loudVal = loud.left[50] ?? 0
    expect(loudVal).toBeLessThanOrEqual(1)
    expect(loudVal).toBeGreaterThan(0.98)
  })

  it('preserves asymmetric fades past duration/2 and scales proportionally only when fadeIn + fadeOut > duration', () => {
    const sr = 1000
    const tone: StereoPcm = {
      sampleRate: sr,
      left: new Float32Array(2000).fill(1),
      right: new Float32Array(2000).fill(1),
    }

    // 1.0 s clip with fadeIn=0, fadeOut=0.8: at t=0.6s, remain=0.4s → 0.4/0.8 = 0.5 (not clamped to 0.5s fadeOut!)
    const asym = mixAudioTracksToPcm(
      [
        {
          assetId: 'a1',
          pcm: tone,
          start: 0,
          duration: 1,
          sourceStart: 0,
          playbackRate: 1,
          volume: 0.8,
          fadeIn: 0,
          fadeOut: 0.8,
          loop: false,
        },
      ],
      1,
      sr,
    )
    expect(asym.left[100]).toBeCloseTo(0.8, 2)
    expect(asym.left[600]).toBeCloseTo(0.4, 2)

    // Overlapping fades (fadeIn=0.9, fadeOut=0.3 on 1s clip → scaled 3:1 to 0.75s and 0.25s)
    const overlap = mixAudioTracksToPcm(
      [
        {
          assetId: 'a2',
          pcm: tone,
          start: 0,
          duration: 1,
          sourceStart: 0,
          playbackRate: 1,
          volume: 0.8,
          fadeIn: 0.9,
          fadeOut: 0.3,
          loop: false,
        },
      ],
      1,
      sr,
    )
    expect(overlap.left[750]).toBeCloseTo(0.8, 2)
    expect(overlap.left[875]).toBeCloseTo(0.4, 2)
  })
})

describe('createPcmAudioMuxHook', () => {
  const origEncoder = (globalThis as Record<string, unknown>).AudioEncoder
  const origData = (globalThis as Record<string, unknown>).AudioData
  const origVideoEnc = (globalThis as Record<string, unknown>).VideoEncoder
  const origVideoFrame = (globalThis as Record<string, unknown>).VideoFrame

  afterEach(() => {
    const g = globalThis as Record<string, unknown>
    g.AudioEncoder = origEncoder
    g.AudioData = origData
    g.VideoEncoder = origVideoEnc
    g.VideoFrame = origVideoFrame
  })

  it('slices planar stereo AudioData chunks and encodes AAC and Opus through WebCodecs AudioEncoder', async () => {
    const codecsConfigured: string[] = []
    let closedAudioData = 0
    const chunks: number[] = []

    class FakeAudioData {
      readonly timestamp: number
      constructor(init: { timestamp: number }) {
        this.timestamp = init.timestamp
      }
      close() {
        closedAudioData += 1
      }
    }

    class FakeAudioEncoder {
      state = 'unconfigured'
      encodeQueueSize = 0
      private output: (chunk: unknown) => void
      constructor(init: { output: (chunk: unknown) => void }) {
        this.output = init.output
      }
      static async isConfigSupported() {
        return { supported: true }
      }
      configure(cfg: { codec: string }) {
        codecsConfigured.push(cfg.codec)
        this.state = 'configured'
      }
      encode(data: { timestamp: number }) {
        this.output({ type: 'key', timestamp: data.timestamp, duration: 21_333, byteLength: 4, copyTo() {} })
      }
      async flush() {}
      close() {
        this.state = 'closed'
      }
    }

    const g = globalThis as Record<string, unknown>
    g.VideoEncoder = function FakeVideoEncoder() {}
    g.VideoFrame = function FakeVideoFrame() {}
    g.AudioEncoder = FakeAudioEncoder
    g.AudioData = FakeAudioData

    const pcm: StereoPcm = {
      sampleRate: 48_000,
      left: new Float32Array(2500),
      right: new Float32Array(2500),
    }
    const hook = createPcmAudioMuxHook(pcm)
    expect(hook).toBeDefined()
    if (!hook) return

    await hook.encodeInto('aac', (c) => chunks.push(c.timestamp))
    await hook.encodeInto('opus', (c) => chunks.push(c.timestamp))

    expect(codecsConfigured).toEqual(['mp4a.40.2', 'opus'])
    // 2500 samples / 1024 chunk = 3 chunks per encode × 2 encodes = 6 chunks
    expect(chunks).toHaveLength(6)
    expect(closedAudioData).toBe(6)
  })

  it('captures errors thrown by addChunk and honors AbortSignal during encodeQueueSize backpressure', async () => {
    class FakeAudioData {
      close() {}
    }

    class BackpressureAudioEncoder {
      state = 'configured'
      encodeQueueSize = 0
      private output: (chunk: unknown) => void
      constructor(init: { output: (chunk: unknown) => void }) {
        this.output = init.output
      }
      static async isConfigSupported() {
        return { supported: true }
      }
      configure() {}
      encode() {
        this.encodeQueueSize += 10
        this.output({ type: 'key', timestamp: 0, duration: 21_333, byteLength: 4, copyTo() {} })
      }
      async flush() {}
      close() {
        this.state = 'closed'
      }
    }

    const g = globalThis as Record<string, unknown>
    g.VideoEncoder = function FakeVideoEncoder() {}
    g.VideoFrame = function FakeVideoFrame() {}
    g.AudioEncoder = BackpressureAudioEncoder
    g.AudioData = FakeAudioData

    const pcm: StereoPcm = {
      sampleRate: 48_000,
      left: new Float32Array(2500),
      right: new Float32Array(2500),
    }
    const hook = createPcmAudioMuxHook(pcm)
    expect(hook).toBeDefined()
    if (!hook) return

    // Throw inside output callback → captured into encodeError and rejected cleanly
    await expect(
      hook.encodeInto('aac', () => {
        throw new Error('muxer rejected audio chunk')
      }),
    ).rejects.toThrow(/muxer rejected audio chunk/)

    // Backpressure honors AbortSignal
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 10)
    await expect(hook.encodeInto('aac', () => {}, controller.signal)).rejects.toThrow(/cancelled/i)
  })
})
