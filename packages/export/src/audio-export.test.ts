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
})
