import { afterEach, describe, expect, it } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'
import { Design, type VideoPaint } from '@dazbee/schema'

import { createVideoFrameProvider, videoMediaTimeAt } from './media-decode.ts'
import { demuxMp4Video, keyframeAtOrBefore, sampleIndexForTime } from './mp4-demux.ts'

/** Builds a minimal valid ISO-BMFF MP4 container holding an H.264 (`avc1`) video track. */
function makeSyntheticMp4(
  width = 64,
  height = 48,
  opts: {
    sampleCount?: number
    mdhdVersion?: number
    mdhdDuration?: [number, number] | number
    stszOverride?: Uint8Array
  } = {},
): Uint8Array {
  const count = opts.sampleCount ?? 3
  const samplePayloads = Array.from({ length: count }, (_, i) =>
    i === 0 ? new Uint8Array([1, 2, 3, 4]) : i === 1 ? new Uint8Array([5, 6, 7]) : new Uint8Array([8, 9, 10, 11, 12]),
  )
  const mdatPayload = concatBytes(samplePayloads)

  const ftyp = box('ftyp', concatBytes([ascii('isom'), u32(0), ascii('isom')]))
  const mdat = box('mdat', mdatPayload)
  // Chunk offset will point right to mdat's payload: ftyp.length + 8
  const dataOffset = ftyp.length + 8

  const avcC = box('avcC', new Uint8Array([1, 0x64, 0x00, 0x2a, 0xff, 0xe1, 0x00, 0x00]))
  const avc1Body = new Uint8Array(78 + avcC.length)
  const avc1View = new DataView(avc1Body.buffer)
  avc1View.setUint16(24, width)
  avc1View.setUint16(26, height)
  avc1Body.set(avcC, 78)
  const avc1 = box('avc1', avc1Body)
  const stsd = fullBox('stsd', 0, concatBytes([u32(1), avc1]))

  // Timescale 1000: each sample = 100 ms
  const mdhdVersion = opts.mdhdVersion ?? 0
  let mdhd: Uint8Array
  if (mdhdVersion === 1) {
    const [hi, lo] = Array.isArray(opts.mdhdDuration) ? opts.mdhdDuration : [0, count * 100]
    mdhd = fullBox('mdhd', 1, concatBytes([u32(0), u32(0), u32(0), u32(0), u32(1000), u32(hi), u32(lo), u32(0)]))
  } else {
    const dur = typeof opts.mdhdDuration === 'number' ? opts.mdhdDuration : count * 100
    mdhd = fullBox('mdhd', mdhdVersion, concatBytes([u32(0), u32(0), u32(1000), u32(dur), u32(0)]))
  }
  const hdlr = fullBox('hdlr', 0, concatBytes([u32(0), ascii('vide'), u32(0), u32(0), u32(0), new Uint8Array([0])]))
  const stts = fullBox('stts', 0, concatBytes([u32(1), u32(count), u32(100)]))
  const stss = fullBox('stss', 0, concatBytes([u32(1), u32(1)]))
  const stsc = fullBox('stsc', 0, concatBytes([u32(1), u32(1), u32(count), u32(1)]))
  const stsz =
    opts.stszOverride ??
    fullBox('stsz', 0, concatBytes([u32(0), u32(count), ...samplePayloads.map((p) => u32(p.length))]))
  const stco = fullBox('stco', 0, concatBytes([u32(1), u32(dataOffset)]))

  const stbl = box('stbl', concatBytes([stsd, stts, stss, stsc, stsz, stco]))
  const minf = box('minf', stbl)
  const mdia = box('mdia', concatBytes([mdhd, hdlr, minf]))
  const trak = box('trak', mdia)
  const moov = box('moov', trak)

  return concatBytes([ftyp, mdat, moov])
}

function box(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length)
  new DataView(out.buffer).setUint32(0, out.length)
  out.set(ascii(type), 4)
  out.set(body, 8)
  return out
}

function fullBox(type: string, version: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + body.length)
  out[0] = version
  out.set(body, 4)
  return box(type, out)
}

function ascii(s: string): Uint8Array {
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

function u32(v: number): Uint8Array {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, v)
  return out
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}

describe('demuxMp4Video', () => {
  it('parses H.264 codec config, dimensions, duration, keyframes, and exact sample byte ranges', () => {
    const mp4 = makeSyntheticMp4(320, 240)
    const demux = demuxMp4Video(mp4)
    expect(demux).not.toBeNull()
    expect(demux?.codec).toBe('avc1.64002a')
    expect(demux?.codedWidth).toBe(320)
    expect(demux?.codedHeight).toBe(240)
    expect(demux?.durationSec).toBeCloseTo(0.3, 4)
    expect(demux?.description?.length).toBeGreaterThan(4)
    expect(demux?.samples).toHaveLength(3)
    expect(demux?.samples.map((s) => s.isKey)).toEqual([true, false, false])
    expect(demux?.samples.map((s) => s.timestampUs)).toEqual([0, 100_000, 200_000])
    expect(demux?.samples.map((s) => s.size)).toEqual([4, 3, 5])

    const first = demux?.samples[0]
    expect(first).toBeDefined()
    if (!demux || !first) return
    expect(Array.from(mp4.subarray(first.offset, first.offset + first.size))).toEqual([1, 2, 3, 4])
    expect(sampleIndexForTime(demux.samples, 150_000)).toBe(1)
    expect(keyframeAtOrBefore(demux.samples, 2)).toBe(0)
  })

  it('returns null for non-MP4 buffers', () => {
    expect(demuxMp4Video(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull()
  })

  it('rejects crafted stsz uniformSize boxes with huge sample counts without allocating', () => {
    const evilStsz = fullBox('stsz', 0, concatBytes([u32(4), u32(0xffff_ffff)]))
    const mp4 = makeSyntheticMp4(64, 48, { stszOverride: evilStsz })
    expect(demuxMp4Video(mp4)).toBeNull()
  })

  it('handles mdhd unknown-duration sentinels for v0/v1 and rejects unknown mdhd versions', () => {
    const v0Unknown = demuxMp4Video(makeSyntheticMp4(64, 48, { mdhdVersion: 0, mdhdDuration: 0xffff_ffff }))
    expect(v0Unknown?.durationSec).toBeCloseTo(0.3, 4)

    const v1Unknown = demuxMp4Video(
      makeSyntheticMp4(64, 48, { mdhdVersion: 1, mdhdDuration: [0xffff_ffff, 0xffff_ffff] }),
    )
    expect(v1Unknown?.durationSec).toBeCloseTo(0.3, 4)

    const badVer = demuxMp4Video(makeSyntheticMp4(64, 48, { mdhdVersion: 2 }))
    expect(badVer).toBeNull()
  })
})

describe('videoMediaTimeAt', () => {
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

  it('maps trimmed timeline time into looping and non-looping source media time', () => {
    expect(videoMediaTimeAt(paint, { trimStart: 0.5, trimEnd: 3, clips: [] }, 5, 0.2)).toBeNull()
    expect(videoMediaTimeAt(paint, { trimStart: 0.5, trimEnd: 3, clips: [] }, 5, 1.0)).toBeCloseTo(2.0, 4)
    // 1.25s elapsed × 2x = 2.5s → wraps modulo 2s span → 1 + 0.5 = 1.5s
    expect(videoMediaTimeAt(paint, { trimStart: 0.5, trimEnd: 3, clips: [] }, 5, 1.75)).toBeCloseTo(1.5, 4)
    // Non-looping clamps at sourceEnd
    expect(videoMediaTimeAt({ ...paint, loop: false }, { trimStart: 0.5, trimEnd: 3, clips: [] }, 5, 2.5)).toBe(3)
  })

  it('ignores trimStart/trimEnd when motion.disabled is true and caps sourceEnd by mediaDurationSec', () => {
    // motion.disabled === true makes layer visible across the full frame (matching evaluator.ts)
    expect(videoMediaTimeAt(paint, { disabled: true, trimStart: 2, trimEnd: 3, clips: [] }, 5, 0.25)).toBeCloseTo(
      1.5,
      4,
    )
    // sourceEnd (3) capped by mediaDurationSec (2) → non-looping clamps to 2, looping wraps modulo 1
    expect(videoMediaTimeAt({ ...paint, loop: false }, undefined, 5, 4, 2)).toBeCloseTo(2, 4)
    expect(videoMediaTimeAt(paint, undefined, 5, 0.75, 2)).toBeCloseTo(1.5, 4)
  })
})

describe('createVideoFrameProvider', () => {
  const origDecoder = (globalThis as Record<string, unknown>).VideoDecoder
  const origChunk = (globalThis as Record<string, unknown>).EncodedVideoChunk

  afterEach(() => {
    if (origDecoder === undefined) delete (globalThis as Record<string, unknown>).VideoDecoder
    else (globalThis as Record<string, unknown>).VideoDecoder = origDecoder
    if (origChunk === undefined) delete (globalThis as Record<string, unknown>).EncodedVideoChunk
    else (globalThis as Record<string, unknown>).EncodedVideoChunk = origChunk
  })

  it('decodes CPU CanvasKit Images sequentially via WebCodecs VideoDecoder and closes cleanly', async () => {
    const ck = await loadCanvasKit()
    let closedFrames = 0
    let decoderClosed = false

    class FakeChunk {
      readonly type: string
      readonly timestamp: number
      constructor(init: { type: string; timestamp: number }) {
        this.type = init.type
        this.timestamp = init.timestamp
      }
    }

    class FakeVideoDecoder {
      state = 'unconfigured'
      private output: (frame: unknown) => void
      private error: (err: Error) => void
      private queued: { type: string; timestamp: number }[] = []
      private needsKey = true
      constructor(init: { output: (frame: unknown) => void; error: (err: Error) => void }) {
        this.output = init.output
        this.error = init.error
      }
      configure() {
        this.state = 'configured'
        this.needsKey = true
      }
      decode(chunk: { type: string; timestamp: number }) {
        // Enforce WebCodecs spec: first chunk after configure()/flush()/reset() MUST be a keyframe.
        if (this.needsKey && chunk.type !== 'key') {
          this.error(new Error('DataError: A key frame is required after configure() or flush()'))
          return
        }
        this.needsKey = false
        this.queued.push(chunk)
      }
      async flush() {
        for (const q of this.queued) {
          this.output({
            codedWidth: 4,
            codedHeight: 4,
            timestamp: q.timestamp,
            async copyTo(dest: Uint8Array) {
              dest.fill(200)
            },
            close() {
              closedFrames += 1
            },
          })
        }
        this.queued = []
        this.needsKey = true
      }
      reset() {
        this.queued = []
        this.needsKey = true
      }
      close() {
        decoderClosed = true
        this.state = 'closed'
      }
    }

    ;(globalThis as Record<string, unknown>).VideoDecoder = FakeVideoDecoder
    ;(globalThis as Record<string, unknown>).EncodedVideoChunk = FakeChunk

    const design = Design.parse({
      meta: { designId: 'd1', name: 'Video test' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: { f1: { pageId: 'p1', name: 'Main', order: 'a0', x: 0, y: 0, width: 100, height: 100 } },
      nodes: {
        n1: {
          type: 'graphic',
          parentId: 'f1',
          name: 'Hero video',
          link: 'l1',
          index: 'a0',
          props: {
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            shape: { kind: 'rect' },
            fills: [{ type: 'video', assetId: 'vid-1', fit: 'fill' }],
          },
        },
      },
    })

    const provider = createVideoFrameProvider(ck, design, 'f1', { 'vid-1': makeSyntheticMp4(4, 4) })
    expect(provider).toBeDefined()
    if (!provider) return

    const map0 = await provider.videoFramesAt(0)
    expect(map0?.get('vid-1')?.width()).toBe(4)
    const map1 = await provider.videoFramesAt(0.15)
    expect(map1?.get('vid-1')?.height()).toBe(4)
    // Backward seek (e.g. loop wrap) cleanly resets decoder to keyframe
    const mapWrap = await provider.videoFramesAt(0)
    expect(mapWrap?.get('vid-1')?.width()).toBe(4)

    provider.close()
    expect(closedFrames).toBeGreaterThanOrEqual(3)
    expect(decoderClosed).toBe(true)
  })

  it('decodes sequential GOP frames in O(N) without per-frame flush, closes unneeded frames immediately, and uses display dimensions', async () => {
    const ck = await loadCanvasKit()
    let totalDecodes = 0
    let flushCalls = 0
    let openFrames = 0
    let peakOpenFrames = 0
    let throwOnCopy = false

    class FakeChunk {
      readonly type: string
      readonly timestamp: number
      constructor(init: { type: string; timestamp: number }) {
        this.type = init.type
        this.timestamp = init.timestamp
      }
    }

    class StreamingVideoDecoder {
      state = 'configured'
      decodeQueueSize = 0
      private output: (frame: unknown) => void
      private needsKey = true
      constructor(init: { output: (frame: unknown) => void }) {
        this.output = init.output
      }
      configure() {
        this.state = 'configured'
        this.needsKey = true
      }
      decode(chunk: { type: string; timestamp: number }) {
        if (this.needsKey && chunk.type !== 'key') throw new Error('expected keyframe')
        this.needsKey = false
        totalDecodes += 1
        this.decodeQueueSize += 1
        queueMicrotask(() => {
          this.decodeQueueSize -= 1
          openFrames += 1
          peakOpenFrames = Math.max(peakOpenFrames, openFrames)
          let closed = false
          this.output({
            codedWidth: 4,
            codedHeight: 8,
            displayWidth: 4,
            displayHeight: 6,
            timestamp: chunk.timestamp,
            async copyTo(dest: Uint8Array) {
              if (throwOnCopy) throw new Error('simulated readback failure')
              dest.fill(180)
            },
            close() {
              if (!closed) {
                closed = true
                openFrames -= 1
              }
            },
          })
        })
      }
      async flush() {
        flushCalls += 1
        this.needsKey = true
      }
      reset() {
        this.needsKey = true
      }
      close() {
        this.state = 'closed'
      }
    }

    ;(globalThis as Record<string, unknown>).VideoDecoder = StreamingVideoDecoder
    ;(globalThis as Record<string, unknown>).EncodedVideoChunk = FakeChunk

    const design = Design.parse({
      meta: { designId: 'd2', name: 'Sequential GOP' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: { f1: { pageId: 'p1', name: 'Main', order: 'a0', x: 0, y: 0, width: 100, height: 100 } },
      nodes: {
        n1: {
          type: 'graphic',
          parentId: 'f1',
          name: 'Clip',
          link: 'l1',
          index: 'a0',
          props: {
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            shape: { kind: 'rect' },
            fills: [{ type: 'video', assetId: 'v1', fit: 'fill' }],
          },
        },
      },
    })

    const provider = createVideoFrameProvider(ck, design, 'f1', { v1: makeSyntheticMp4(4, 8, { sampleCount: 6 }) })
    expect(provider).toBeDefined()
    if (!provider) return

    // Decode 5 sequential frames across one 6-sample GOP without flushing or rewinding
    for (let i = 0; i < 5; i += 1) {
      const m = await provider.videoFramesAt(i * 0.1)
      expect(m?.get('v1')?.width()).toBe(4)
      expect(m?.get('v1')?.height()).toBe(6)
    }
    expect(totalDecodes).toBe(5)
    expect(flushCalls).toBe(0)
    expect(peakOpenFrames).toBeLessThanOrEqual(1)
    expect(openFrames).toBe(0)

    // Verify VideoFrame still closes cleanly if copyTo throws
    throwOnCopy = true
    await expect(provider.videoFramesAt(0.5)).rejects.toThrow(/simulated readback failure/)
    expect(openFrames).toBe(0)
    provider.close()
  })

  it('closes previously opened decoders when a later decoder.configure() throws', async () => {
    const ck = await loadCanvasKit()
    let created = 0
    let closed = 0

    class FailingSecondDecoder {
      state = 'unconfigured'
      private idx: number
      constructor() {
        created += 1
        this.idx = created
      }
      configure() {
        if (this.idx === 2) throw new Error('unsupported codec')
        this.state = 'configured'
      }
      decode() {}
      async flush() {}
      reset() {}
      close() {
        if (this.state !== 'closed') {
          this.state = 'closed'
          closed += 1
        }
      }
    }

    ;(globalThis as Record<string, unknown>).VideoDecoder = FailingSecondDecoder
    ;(globalThis as Record<string, unknown>).EncodedVideoChunk = function FakeChunk() {}

    const design = Design.parse({
      meta: { designId: 'd3', name: 'Cleanup test' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: { f1: { pageId: 'p1', name: 'Main', order: 'a0', x: 0, y: 0, width: 100, height: 100 } },
      nodes: {
        n1: {
          type: 'graphic',
          parentId: 'f1',
          name: 'First',
          link: 'l1',
          index: 'a0',
          props: {
            x: 0,
            y: 0,
            width: 50,
            height: 50,
            shape: { kind: 'rect' },
            fills: [{ type: 'video', assetId: 'v1', fit: 'fill' }],
          },
        },
        n2: {
          type: 'graphic',
          parentId: 'f1',
          name: 'Second',
          link: 'l2',
          index: 'a1',
          props: {
            x: 50,
            y: 0,
            width: 50,
            height: 50,
            shape: { kind: 'rect' },
            fills: [{ type: 'video', assetId: 'v2', fit: 'fill' }],
          },
        },
      },
    })

    const mp4 = makeSyntheticMp4(4, 4)
    expect(() => createVideoFrameProvider(ck, design, 'f1', { v1: mp4, v2: mp4 })).toThrow(/unsupported codec/)
    expect(created).toBe(2)
    expect(closed).toBe(2)
  })
})
