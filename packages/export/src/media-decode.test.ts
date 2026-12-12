import { afterEach, describe, expect, it } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'
import { Design, type VideoPaint } from '@dazbee/schema'

import { createVideoFrameProvider, videoMediaTimeAt } from './media-decode.ts'
import { demuxMp4Video, keyframeAtOrBefore, sampleIndexForTime } from './mp4-demux.ts'

/** Builds a minimal valid ISO-BMFF MP4 container holding an H.264 (`avc1`) video track with 3 samples. */
function makeSyntheticMp4(width = 64, height = 48): Uint8Array {
  const samplePayloads = [new Uint8Array([1, 2, 3, 4]), new Uint8Array([5, 6, 7]), new Uint8Array([8, 9, 10, 11, 12])]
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

  // Timescale 1000: 3 samples × 100 ms = 300 ms
  const mdhd = fullBox('mdhd', 0, concatBytes([u32(0), u32(0), u32(1000), u32(300), u32(0)]))
  const hdlr = fullBox('hdlr', 0, concatBytes([u32(0), ascii('vide'), u32(0), u32(0), u32(0), new Uint8Array([0])]))
  const stts = fullBox('stts', 0, concatBytes([u32(1), u32(3), u32(100)]))
  const stss = fullBox('stss', 0, concatBytes([u32(1), u32(1)]))
  const stsc = fullBox('stsc', 0, concatBytes([u32(1), u32(1), u32(3), u32(1)]))
  const stsz = fullBox('stsz', 0, concatBytes([u32(0), u32(3), u32(4), u32(3), u32(5)]))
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
})
