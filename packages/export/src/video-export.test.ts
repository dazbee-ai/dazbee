import { afterEach, describe, expect, it } from 'vitest'

import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { parseDesign } from '@dazbee/schema'

import { exportDesign } from './export.ts'
import { exportAnimatedDesign, exportGif, exportVideo } from './video-export.ts'
import { MP4_CODECS, pickSupportedVideoCodec, probeVideoFormats, type VideoEncoderCtor } from './webcodecs.ts'
import { readZip } from './zip.ts'

const ck = await loadCanvasKit()
const fonts = loadFontFiles()
const bytes = { fonts, fallbackFamilies: [...FALLBACK_FAMILIES], images: {} }

function animatedFixture() {
  const parsed = parseDesign({
    meta: { designId: 'd-exp', name: 'Export Motion' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      f1: {
        pageId: 'p1',
        name: 'Badge',
        width: 120,
        height: 80,
        x: 0,
        y: 0,
        fills: [],
        order: 'a0',
        timeline: { duration: 0.5, fps: 24, loop: true },
      },
      f2: {
        pageId: 'p1',
        name: 'Badge Alt',
        width: 120,
        height: 80,
        x: 160,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a1',
        timeline: { duration: 0.5, fps: 24, loop: true },
      },
    },
    nodes: {
      dot: {
        type: 'graphic',
        parentId: 'f1',
        link: 'lk1',
        index: 'a0',
        name: 'Dot',
        props: {
          x: 10,
          y: 20,
          width: 40,
          height: 40,
          shape: { kind: 'ellipse' },
          fills: [{ type: 'solid', color: '#FF4422FF' }],
          motion: {
            clips: [{ id: 'c1', kind: 'transform', start: 0, duration: 0.5, dx: 60, ease: 'none' }],
          },
        },
      },
      dot2: {
        type: 'graphic',
        parentId: 'f2',
        link: 'lk1',
        index: 'a0',
        name: 'Dot',
        props: {
          x: 10,
          y: 20,
          width: 40,
          height: 40,
          shape: { kind: 'ellipse' },
          fills: [{ type: 'solid', color: '#2244FFFF' }],
        },
      },
    },
  })
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  return parsed.design
}

/** Parses Graphic Control Extensions (0x21 0xF9 0x04) from a GIF89a byte stream. */
function parseGifGces(bytes: Uint8Array): { delayCs: number; dispose: number; transparent: boolean }[] {
  const out: { delayCs: number; dispose: number; transparent: boolean }[] = []
  for (let i = 0; i < bytes.length - 7; i += 1) {
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 0x04 && bytes[i + 7] === 0x00) {
      const packed = bytes[i + 3] ?? 0
      const delayCs = (bytes[i + 4] ?? 0) | ((bytes[i + 5] ?? 0) << 8)
      out.push({ delayCs, dispose: (packed >> 2) & 7, transparent: (packed & 1) === 1 })
      i += 7
    }
  }
  return out
}

describe('exportGif and exportAnimatedDesign', () => {
  it('exports a valid transparent GIF89a with frame-by-frame progress', async () => {
    const design = animatedFixture()
    const ticks: [number, number][] = []
    const gifBytes = await exportGif(ck, design, 'f1', bytes, {
      fps: 24,
      duration: 0.5,
      onProgress: (done, total) => ticks.push([done, total]),
    })
    // Valid GIF89a header
    expect(new TextDecoder().decode(gifBytes.slice(0, 6))).toBe('GIF89a')
    // Graphic Control Extension (0x21 0xF9) with transparent flag bit (bit 0) present
    let hasTransparentExt = false
    for (let i = 0; i < gifBytes.length - 4; i++) {
      if (gifBytes[i] === 0x21 && gifBytes[i + 1] === 0xf9 && ((gifBytes[i + 3] ?? 0) & 1) === 1) {
        hasTransparentExt = true
        break
      }
    }
    expect(hasTransparentExt).toBe(true)
    expect(ticks).toHaveLength(12)
    expect(ticks.at(-1)).toEqual([12, 12])
  })

  it('cancels immediately on AbortSignal and zips multi-frame animated exports', async () => {
    const design = animatedFixture()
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
    const entries = readZip(zipped.bytes)
    expect(entries.map((e) => e.path)).toEqual(['Badge.gif', 'Badge Alt.gif'])
  })

  it('supports static PNG and SVG timestamped snapshots via ExportRequest.at', () => {
    const design = animatedFixture()
    const atStart = exportDesign(ck, design, { frameIds: ['f1'], type: 'png', at: 0, atMode: 'live' }, bytes)
    const atEnd = exportDesign(ck, design, { frameIds: ['f1'], type: 'png', at: 0.5, atMode: 'live' }, bytes)
    const atEndRepeat = exportDesign(ck, design, { frameIds: ['f1'], type: 'png', at: 0.5, atMode: 'live' }, bytes)
    expect(Buffer.compare(atStart.bytes, atEnd.bytes)).not.toBe(0)
    expect(Buffer.compare(atEnd.bytes, atEndRepeat.bytes)).toBe(0)

    const svgSnap = exportDesign(ck, design, { frameIds: ['f1'], type: 'svg', at: 0.25, atMode: 'live' }, bytes)
    expect(svgSnap.type).toBe('image/svg+xml')
    expect(new TextDecoder().decode(svgSnap.bytes)).toContain('<svg')
  })

  it('probes video formats safely in Node and rejects frames exceeding 4K animated ceiling', async () => {
    const caps = await probeVideoFormats()
    expect(caps).toEqual({ mp4: null, webm: null, gif: true, aac: false, opus: false })

    const big = animatedFixture()
    const baseFrame = big.frames['f1']
    expect(baseFrame).toBeDefined()
    if (!baseFrame) return
    const huge = {
      ...big,
      frames: { ...big.frames, f1: { ...baseFrame, width: 3000, height: 3000 } },
    }
    await expect(exportAnimatedDesign(ck, huge, { frameIds: ['f1'], type: 'gif', scale: 1 }, bytes)).rejects.toThrow(
      /max 4K/i,
    )
  })

  it('uses error-diffused centisecond GIF delays for 24/30 fps and caps >50 fps cleanly', async () => {
    const design = animatedFixture()
    for (const [fps, expectedFrames] of [
      [24, 24],
      [30, 30],
      [60, 50],
    ] as const) {
      const gifBytes = await exportGif(ck, design, 'f2', bytes, { fps, duration: 1 })
      const gces = parseGifGces(gifBytes)
      expect(gces).toHaveLength(expectedFrames)
      const totalCs = gces.reduce((sum, g) => sum + g.delayCs, 0)
      expect(totalCs).toBe(100)
      for (const g of gces) expect(g.delayCs).toBeGreaterThanOrEqual(2)
    }
  })

  it('sets dispose=2 on opaque frames preceding transparent frames and aligns alpha threshold with oneBitAlpha (< 128)', async () => {
    // Frame with no background and a full-bleed opaque rect trimmed to [0, 0.25]:
    // early frames are fully opaque, later frames are fully transparent.
    const parsed = parseDesign({
      meta: { designId: 'd-disp', name: 'Disposal' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: {
        f1: {
          pageId: 'p1',
          name: 'Mixed',
          width: 24,
          height: 24,
          x: 0,
          y: 0,
          fills: [],
          order: 'a0',
          timeline: { duration: 0.5, fps: 24, loop: true },
        },
        fSemi: {
          pageId: 'p1',
          name: 'SemiOpaque',
          width: 24,
          height: 24,
          x: 40,
          y: 0,
          fills: [{ type: 'solid', color: '#FF0000C8' }], // alpha 200 (>= 128) → opaque under oneBitAlpha
          order: 'a1',
          timeline: { duration: 0.5, fps: 24, loop: true },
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
    expect(mixedGces.length).toBeGreaterThanOrEqual(4)
    // Last opaque frame right before the first transparent frame MUST have dispose === 2
    const firstTransIdx = mixedGces.findIndex((g) => g.transparent)
    expect(firstTransIdx).toBeGreaterThan(0)
    expect(mixedGces[firstTransIdx - 1]?.transparent).toBe(false)
    expect(mixedGces[firstTransIdx - 1]?.dispose).toBe(2)

    // Semi-opaque alpha 200 (>= 128) is not treated as transparent
    const semiGces = parseGifGces(await exportGif(ck, parsed.design, 'fSemi', bytes, { fps: 10, duration: 0.2 }))
    expect(semiGces.every((g) => !g.transparent)).toBe(true)
  })
})

describe('pickSupportedVideoCodec and exportVideo', () => {
  const origEncoder = (globalThis as Record<string, unknown>).VideoEncoder
  const origFrame = (globalThis as Record<string, unknown>).VideoFrame
  const origChunk = (globalThis as Record<string, unknown>).EncodedVideoChunk

  afterEach(() => {
    const g = globalThis as Record<string, unknown>
    if (origEncoder === undefined) delete g.VideoEncoder
    else g.VideoEncoder = origEncoder
    if (origFrame === undefined) delete g.VideoFrame
    else g.VideoFrame = origFrame
    if (origChunk === undefined) delete g.EncodedVideoChunk
    else g.EncodedVideoChunk = origChunk
  })

  it('filters H.264 codecs by level capacity so >720p never falls back to Level 3.1 and 4K uses Level 5.1/5.2', async () => {
    const probed: string[] = []
    const FakeEnc = {
      async isConfigSupported(cfg: { codec: string }) {
        probed.push(cfg.codec)
        return { supported: cfg.codec === 'avc1.42001f' || cfg.codec === 'avc1.640033' }
      },
    } as unknown as VideoEncoderCtor

    // 1080×1080 @ 30fps must skip avc1.42001f and pick avc1.640033 (never Level 3.1)
    probed.length = 0
    expect(await pickSupportedVideoCodec(FakeEnc, MP4_CODECS, 1080, 1080, 30)).toBe('avc1.640033')
    expect(probed).not.toContain('avc1.42001f')

    // 4K (3840×2160 @ 30fps) skips Level 4.x and 3.1 entirely
    probed.length = 0
    expect(await pickSupportedVideoCodec(FakeEnc, MP4_CODECS, 3840, 2160, 30)).toBe('avc1.640033')
    expect(probed).toEqual(['avc1.640033'])

    // 720p (1280×720 @ 30fps) still allows Level 3.1 when higher profiles fail
    const OnlyL31 = {
      async isConfigSupported(cfg: { codec: string }) {
        return { supported: cfg.codec === 'avc1.42001f' }
      },
    } as unknown as VideoEncoderCtor
    expect(await pickSupportedVideoCodec(OnlyL31, MP4_CODECS, 1280, 720, 30)).toBe('avc1.42001f')
    expect(await pickSupportedVideoCodec(OnlyL31, MP4_CODECS, 1080, 1080, 30)).toBeNull()
  })

  it('writes opaque WebM without AlphaMode header and captures muxer throws inside VideoEncoder output callback', async () => {
    let emitInvalidChunk = false

    class FakeVideoFrame {
      close() {}
    }

    class FakeEncodedVideoChunk {
      readonly type: 'key' | 'delta'
      readonly timestamp: number
      readonly duration: number
      readonly byteLength = 4
      private shouldThrow: boolean
      constructor(type: 'key' | 'delta', timestamp: number, duration: number, shouldThrow = false) {
        this.type = type
        this.timestamp = timestamp
        this.duration = duration
        this.shouldThrow = shouldThrow
      }
      copyTo(dest: ArrayBufferView) {
        if (this.shouldThrow) throw new Error('muxer copy failed')
        new Uint8Array(dest.buffer, dest.byteOffset, dest.byteLength).set([1, 2, 3, 4])
      }
    }

    class FakeVideoEncoder {
      state = 'configured'
      encodeQueueSize = 0
      private output: (chunk: unknown, meta?: unknown) => void
      constructor(init: { output: (chunk: unknown, meta?: unknown) => void }) {
        this.output = init.output
      }
      static async isConfigSupported() {
        return { supported: true }
      }
      configure() {}
      encode(_frame: unknown, opts?: { keyFrame?: boolean }) {
        this.output(new FakeEncodedVideoChunk(opts?.keyFrame ? 'key' : 'delta', 0, 33_333, emitInvalidChunk))
      }
      async flush() {}
      close() {
        this.state = 'closed'
      }
    }

    const g = globalThis as Record<string, unknown>
    g.VideoEncoder = FakeVideoEncoder
    g.VideoFrame = FakeVideoFrame
    g.EncodedVideoChunk = FakeEncodedVideoChunk

    const design = animatedFixture()
    const webm = await exportVideo(ck, design, 'f2', 'webm', bytes, { fps: 10, duration: 0.1 })
    // Matroska AlphaMode element ID is 0x53 0xC0 0x81 0x01; with alpha:false it must not be written
    let hasAlphaMode = false
    for (let i = 0; i < webm.length - 3; i += 1) {
      if (webm[i] === 0x53 && webm[i + 1] === 0xc0 && webm[i + 2] === 0x81 && webm[i + 3] === 0x01) {
        hasAlphaMode = true
        break
      }
    }
    expect(hasAlphaMode).toBe(false)

    // Muxer error thrown inside VideoEncoder output callback is captured and rejects cleanly
    emitInvalidChunk = true
    await expect(exportVideo(ck, design, 'f2', 'webm', bytes, { fps: 10, duration: 0.1 })).rejects.toThrow(
      /muxer copy failed/,
    )
  })
})
