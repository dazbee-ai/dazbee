// Synthetic WAV and ISO-BMFF MP4 byte builders for export-media tests. Test-only.
import { parseDesign } from '@dazbee/schema'

export function animatedFixture() {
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
          motion: { clips: [{ id: 'c1', kind: 'transform', start: 0, duration: 0.5, dx: 60, ease: 'none' }] },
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

export function parseGifGces(data: Uint8Array): { delayCs: number; dispose: number; transparent: boolean }[] {
  const out: { delayCs: number; dispose: number; transparent: boolean }[] = []
  for (let i = 0; i < data.length - 7; i += 1) {
    if (data[i] === 0x21 && data[i + 1] === 0xf9 && data[i + 2] === 0x04 && data[i + 7] === 0x00) {
      const packed = data[i + 3] ?? 0
      const delayCs = (data[i + 4] ?? 0) | ((data[i + 5] ?? 0) << 8)
      out.push({ delayCs, dispose: (packed >> 2) & 7, transparent: (packed & 1) === 1 })
      i += 7
    }
  }
  return out
}

export function makeStereoWav(sampleRate: number, frames: number, leftVal: number, rightVal: number): Uint8Array {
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
  v.setUint16(20, 1, true)
  v.setUint16(22, 2, true)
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

export function makeFloatWav(
  sampleRate: number,
  samples: readonly number[],
  bitsPerSample = 32,
  formatTag = 3,
): Uint8Array {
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

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
export const u32 = (v: number) => {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, v)
  return out
}
export const concatBytes = (parts: readonly Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}
const mp4Box = (type: string, body: Uint8Array) => {
  const out = new Uint8Array(8 + body.length)
  new DataView(out.buffer).setUint32(0, out.length)
  out.set(ascii(type), 4)
  out.set(body, 8)
  return out
}
export const fullBox = (type: string, version: number, body: Uint8Array) => {
  const out = new Uint8Array(4 + body.length)
  out[0] = version
  out.set(body, 4)
  return mp4Box(type, out)
}

export function makeSyntheticMp4(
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
  const ftyp = mp4Box('ftyp', concatBytes([ascii('isom'), u32(0), ascii('isom')]))
  const mdat = mp4Box('mdat', concatBytes(samplePayloads))
  const dataOffset = ftyp.length + 8

  const avcC = mp4Box('avcC', new Uint8Array([1, 0x64, 0x00, 0x2a, 0xff, 0xe1, 0x00, 0x00]))
  const avc1Body = new Uint8Array(78 + avcC.length)
  const avc1View = new DataView(avc1Body.buffer)
  avc1View.setUint16(24, width)
  avc1View.setUint16(26, height)
  avc1Body.set(avcC, 78)
  const stsd = fullBox('stsd', 0, concatBytes([u32(1), mp4Box('avc1', avc1Body)]))

  const mdhdVersion = opts.mdhdVersion ?? 0
  const mdhd =
    mdhdVersion === 1
      ? fullBox(
          'mdhd',
          1,
          concatBytes([
            u32(0),
            u32(0),
            u32(0),
            u32(0),
            u32(1000),
            u32(Array.isArray(opts.mdhdDuration) ? opts.mdhdDuration[0] : 0),
            u32(Array.isArray(opts.mdhdDuration) ? opts.mdhdDuration[1] : count * 100),
            u32(0),
          ]),
        )
      : fullBox(
          'mdhd',
          mdhdVersion,
          concatBytes([
            u32(0),
            u32(0),
            u32(1000),
            u32(typeof opts.mdhdDuration === 'number' ? opts.mdhdDuration : count * 100),
            u32(0),
          ]),
        )
  const hdlr = fullBox('hdlr', 0, concatBytes([u32(0), ascii('vide'), u32(0), u32(0), u32(0), new Uint8Array([0])]))
  const stts = fullBox('stts', 0, concatBytes([u32(1), u32(count), u32(100)]))
  const stss = fullBox('stss', 0, concatBytes([u32(1), u32(1)]))
  const stsc = fullBox('stsc', 0, concatBytes([u32(1), u32(1), u32(count), u32(1)]))
  const stsz =
    opts.stszOverride ??
    fullBox('stsz', 0, concatBytes([u32(0), u32(count), ...samplePayloads.map((p) => u32(p.length))]))
  const stco = fullBox('stco', 0, concatBytes([u32(1), u32(dataOffset)]))
  const stbl = mp4Box('stbl', concatBytes([stsd, stts, stss, stsc, stsz, stco]))
  return concatBytes([
    ftyp,
    mdat,
    mp4Box('moov', mp4Box('trak', mp4Box('mdia', concatBytes([mdhd, hdlr, mp4Box('minf', stbl)])))),
  ])
}

const globals = globalThis as Record<string, unknown>

export function saveRestoreGlobals(keys: readonly string[]) {
  const saved = keys.map((k) => [k, globals[k]] as const)
  return () => {
    for (const [k, v] of saved) {
      if (v === undefined) Reflect.deleteProperty(globals, k)
      else globals[k] = v
    }
  }
}

export function installFakeWebmEncoder() {
  const state = { emitInvalidChunk: false }
  class FakeVideoFrame {
    close() {}
  }
  class FakeEncodedVideoChunk {
    readonly byteLength = 4
    readonly type: 'key' | 'delta'
    readonly timestamp: number
    readonly duration: number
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
      this.output(new FakeEncodedVideoChunk(opts?.keyFrame ? 'key' : 'delta', 0, 33_333, state.emitInvalidChunk))
    }
    async flush() {}
    close() {
      this.state = 'closed'
    }
  }
  globals.VideoEncoder = FakeVideoEncoder
  globals.VideoFrame = FakeVideoFrame
  globals.EncodedVideoChunk = FakeEncodedVideoChunk
  return state
}

export function installFakeAudioEncoder() {
  const stats = { codecsConfigured: [] as string[], closedAudioData: 0, queueStep: 0 }
  class FakeAudioData {
    readonly timestamp: number
    constructor(init: { timestamp: number }) {
      this.timestamp = init.timestamp
    }
    close() {
      stats.closedAudioData += 1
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
      stats.codecsConfigured.push(cfg.codec)
      this.state = 'configured'
    }
    encode(data: { timestamp: number }) {
      this.encodeQueueSize += stats.queueStep
      this.output({ type: 'key', timestamp: data.timestamp, duration: 21_333, byteLength: 4, copyTo() {} })
    }
    async flush() {}
    close() {
      this.state = 'closed'
    }
  }
  globals.VideoEncoder = function FakeVideoEncoder() {}
  globals.VideoFrame = function FakeVideoFrame() {}
  globals.AudioEncoder = FakeAudioEncoder
  globals.AudioData = FakeAudioData
  return stats
}

export function installStreamingVideoDecoder() {
  const stats = {
    totalDecodes: 0,
    flushCalls: 0,
    openFrames: 0,
    peakOpenFrames: 0,
    throwOnCopy: false,
    decoderClosed: false,
  }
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
      stats.totalDecodes += 1
      this.decodeQueueSize += 1
      queueMicrotask(() => {
        this.decodeQueueSize -= 1
        stats.openFrames += 1
        stats.peakOpenFrames = Math.max(stats.peakOpenFrames, stats.openFrames)
        let closed = false
        this.output({
          codedWidth: 4,
          codedHeight: 8,
          displayWidth: 4,
          displayHeight: 6,
          timestamp: chunk.timestamp,
          async copyTo(dest: Uint8Array) {
            if (stats.throwOnCopy) throw new Error('simulated readback failure')
            dest.fill(180)
          },
          close() {
            if (!closed) {
              closed = true
              stats.openFrames -= 1
            }
          },
        })
      })
    }
    async flush() {
      stats.flushCalls += 1
      this.needsKey = true
    }
    reset() {
      this.needsKey = true
    }
    close() {
      stats.decoderClosed = true
      this.state = 'closed'
    }
  }
  globals.VideoDecoder = StreamingVideoDecoder
  globals.EncodedVideoChunk = FakeChunk
  return stats
}

export function installFailingSecondDecoder() {
  const stats = { created: 0, closed: 0 }
  class FailingSecondDecoder {
    state = 'unconfigured'
    private idx = ++stats.created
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
        stats.closed += 1
      }
    }
  }
  globals.VideoDecoder = FailingSecondDecoder
  globals.EncodedVideoChunk = function FakeChunk() {}
  return stats
}
