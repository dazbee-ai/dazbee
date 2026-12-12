// Lightweight ISO-BMFF (MP4 / MOV) video track demuxer for CPU-accurate WebCodecs VideoDecoder export.
// Parses moov/trak/mdia/minf/stbl sample tables (stsd/avcC/hvcC/vpcC/av1C, stts, ctts, stss, stsc, stsz, stco/co64).

export interface Mp4VideoSample {
  /** Byte offset in the MP4 buffer. */
  offset: number
  /** Sample payload length in bytes. */
  size: number
  /** Presentation timestamp in microseconds. */
  timestampUs: number
  /** Sample duration in microseconds. */
  durationUs: number
  /** Whether this sample is a random-access keyframe (sync sample). */
  isKey: boolean
}

export interface DemuxedMp4Video {
  /** WebCodecs codec string (e.g. "avc1.64002a", "vp09.00.10.08", "av01.0.04M.08"). */
  codec: string
  codedWidth: number
  codedHeight: number
  durationSec: number
  /** Codec-specific configuration record (avcC/hvcC/vpcC/av1C bytes) passed to VideoDecoder.configure. */
  description?: Uint8Array
  /** Samples in decode order (with presentation timestamps in timestampUs). */
  samples: Mp4VideoSample[]
}

interface Box {
  type: string
  start: number
  dataStart: number
  end: number
}

interface StscEntry {
  firstChunk: number
  samplesPerChunk: number
}

/** Upper bound on parsed MP4 samples to prevent crafted stsz boxes from causing OOM. */
const MAX_MP4_SAMPLES = 2_000_000

/**
 * Demuxes the first video track from an MP4/MOV buffer into WebCodecs-ready config + sample table.
 * Returns null if the buffer is not an ISO-BMFF container or has no parseable video track.
 */
export function demuxMp4Video(bytes: Uint8Array): DemuxedMp4Video | null {
  if (bytes.byteLength < 16) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const topBoxes = listBoxes(view, 0, bytes.byteLength)
  if (!topBoxes.some((b) => b.type === 'ftyp')) return null
  const moov = topBoxes.find((b) => b.type === 'moov')
  if (!moov) return null

  for (const trak of listBoxes(view, moov.dataStart, moov.end)) {
    if (trak.type !== 'trak') continue
    const parsed = parseVideoTrack(bytes, view, trak)
    if (parsed) return parsed
  }
  return null
}

/** Finds the index of the latest keyframe at or before `sampleIndex` for backward seek recovery. */
export function keyframeAtOrBefore(samples: readonly Mp4VideoSample[], sampleIndex: number): number {
  for (let i = Math.min(sampleIndex, samples.length - 1); i >= 0; i -= 1) {
    if (samples[i]?.isKey) return i
  }
  return 0
}

/** Finds the sample index whose presentation timestamp is closest to (at or before) `timeUs`. */
export function sampleIndexForTime(samples: readonly Mp4VideoSample[], timeUs: number): number {
  if (samples.length === 0) return -1
  let bestIdx = 0
  let bestPts = -Infinity
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i]
    if (!s) continue
    if (s.timestampUs <= timeUs && s.timestampUs >= bestPts) {
      bestPts = s.timestampUs
      bestIdx = i
    }
  }
  return bestIdx
}

function parseVideoTrack(bytes: Uint8Array, view: DataView, trak: Box): DemuxedMp4Video | null {
  const mdia = listBoxes(view, trak.dataStart, trak.end).find((b) => b.type === 'mdia')
  if (!mdia) return null
  const mdiaChildren = listBoxes(view, mdia.dataStart, mdia.end)

  const hdlr = mdiaChildren.find((b) => b.type === 'hdlr')
  if (!hdlr || hdlr.end - hdlr.dataStart < 12) return null
  const handler = fourCC(view, hdlr.dataStart + 8)
  if (handler !== 'vide') return null

  const mdhd = mdiaChildren.find((b) => b.type === 'mdhd')
  const mdhdInfo = mdhd ? parseMdhd(view, mdhd) : null
  if (!mdhdInfo || mdhdInfo.timescale <= 0) return null

  const minf = mdiaChildren.find((b) => b.type === 'minf')
  if (!minf) return null
  const stbl = listBoxes(view, minf.dataStart, minf.end).find((b) => b.type === 'stbl')
  if (!stbl) return null
  const stblChildren = listBoxes(view, stbl.dataStart, stbl.end)

  const stsd = stblChildren.find((b) => b.type === 'stsd')
  const stts = stblChildren.find((b) => b.type === 'stts')
  const stsc = stblChildren.find((b) => b.type === 'stsc')
  const stsz = stblChildren.find((b) => b.type === 'stsz')
  const stco = stblChildren.find((b) => b.type === 'stco' || b.type === 'co64')
  if (!stsd || !stts || !stsc || !stsz || !stco) return null

  const codecInfo = parseStsd(bytes, view, stsd)
  if (!codecInfo) return null

  const sizes = parseStsz(view, stsz, bytes.byteLength)
  const sampleCount = sizes.length
  if (sampleCount === 0) return null

  const chunkOffsets = parseChunkOffsets(view, stco)
  const stscEntries = parseStsc(view, stsc)
  const offsets = computeSampleOffsets(sizes, chunkOffsets, stscEntries)
  if (offsets.length !== sampleCount) return null

  const dtsDurations = parseStts(view, stts, sampleCount)
  const ctts = stblChildren.find((b) => b.type === 'ctts')
  const ctsOffsets = ctts ? parseCtts(view, ctts, sampleCount) : null
  const stss = stblChildren.find((b) => b.type === 'stss')
  const keySet = stss ? parseStss(view, stss) : null

  const samples: Mp4VideoSample[] = []
  let dts = 0
  let maxEndUs = 0
  for (let i = 0; i < sampleCount; i += 1) {
    const dur = dtsDurations[i] ?? 0
    const cts = ctsOffsets ? (ctsOffsets[i] ?? 0) : 0
    const pts = Math.max(0, dts + cts)
    const timestampUs = Math.round((pts / mdhdInfo.timescale) * 1_000_000)
    const durationUs = Math.max(1, Math.round((dur / mdhdInfo.timescale) * 1_000_000))
    const offset = offsets[i] ?? 0
    const size = sizes[i] ?? 0
    if (offset + size > bytes.byteLength) return null
    samples.push({
      offset,
      size,
      timestampUs,
      durationUs,
      // When stss is absent per ISO-14496-12, every sample is a sync sample.
      isKey: keySet ? keySet.has(i + 1) : true,
    })
    maxEndUs = Math.max(maxEndUs, timestampUs + durationUs)
    dts += dur
  }

  const durationSec = mdhdInfo.duration > 0 ? mdhdInfo.duration / mdhdInfo.timescale : maxEndUs / 1_000_000
  return {
    codec: codecInfo.codec,
    codedWidth: codecInfo.width,
    codedHeight: codecInfo.height,
    durationSec,
    ...(codecInfo.description ? { description: codecInfo.description } : {}),
    samples,
  }
}

function listBoxes(view: DataView, start: number, end: number): Box[] {
  const boxes: Box[] = []
  let pos = start
  while (pos + 8 <= end) {
    const rawSize = view.getUint32(pos)
    const type = fourCC(view, pos + 4)
    let size = rawSize
    let headerSize = 8
    if (rawSize === 1) {
      if (pos + 16 > end) break
      const hi = view.getUint32(pos + 8)
      const lo = view.getUint32(pos + 12)
      size = hi * 0x1_0000_0000 + lo
      headerSize = 16
    } else if (rawSize === 0) {
      size = end - pos
    }
    if (size < headerSize || pos + size > end) break
    boxes.push({ type, start: pos, dataStart: pos + headerSize, end: pos + size })
    pos += size
  }
  return boxes
}

function fourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  )
}

function parseMdhd(view: DataView, box: Box): { timescale: number; duration: number } | null {
  const p = box.dataStart
  if (box.end - p < 24) return null
  const version = view.getUint8(p)
  if (version === 0) {
    const timescale = view.getUint32(p + 12)
    const rawDuration = view.getUint32(p + 16)
    const duration = rawDuration === 0xffff_ffff ? 0 : rawDuration
    return { timescale, duration }
  }
  if (version === 1) {
    if (box.end - p < 32) return null
    const timescale = view.getUint32(p + 20)
    const hi = view.getUint32(p + 24)
    const lo = view.getUint32(p + 28)
    const duration = hi === 0xffff_ffff && lo === 0xffff_ffff ? 0 : hi * 0x1_0000_0000 + lo
    return { timescale, duration }
  }
  return null
}

function parseStsd(
  bytes: Uint8Array,
  view: DataView,
  box: Box,
): { codec: string; width: number; height: number; description?: Uint8Array } | null {
  const p = box.dataStart
  if (box.end - p < 8) return null
  const entryCount = view.getUint32(p + 4)
  if (entryCount < 1) return null
  const entries = listBoxes(view, p + 8, box.end)
  const entry = entries[0]
  if (!entry || entry.end - entry.dataStart < 78) return null

  const width = view.getUint16(entry.dataStart + 24)
  const height = view.getUint16(entry.dataStart + 26)
  const children = listBoxes(view, entry.dataStart + 78, entry.end)

  if (entry.type === 'avc1' || entry.type === 'avc3') {
    const avcC = children.find((b) => b.type === 'avcC')
    if (!avcC || avcC.end - avcC.dataStart < 4) return null
    const desc = bytes.slice(avcC.dataStart, avcC.end)
    const profile = hex2(desc[1] ?? 0x42)
    const compat = hex2(desc[2] ?? 0x00)
    const level = hex2(desc[3] ?? 0x1f)
    return { codec: `${entry.type}.${profile}${compat}${level}`, width, height, description: desc }
  }
  if (entry.type === 'vp09') {
    const vpcC = children.find((b) => b.type === 'vpcC')
    const desc = vpcC ? bytes.slice(vpcC.dataStart, vpcC.end) : undefined
    const profile = desc && desc.length >= 6 ? String(desc[4]).padStart(2, '0') : '00'
    const level = desc && desc.length >= 6 ? String(desc[5]).padStart(2, '0') : '10'
    return { codec: `vp09.${profile}.${level}.08`, width, height, ...(desc ? { description: desc } : {}) }
  }
  if (entry.type === 'av01') {
    const av1C = children.find((b) => b.type === 'av1C')
    const desc = av1C ? bytes.slice(av1C.dataStart, av1C.end) : undefined
    return { codec: 'av01.0.04M.08', width, height, ...(desc ? { description: desc } : {}) }
  }
  if (entry.type === 'hvc1' || entry.type === 'hev1') {
    const hvcC = children.find((b) => b.type === 'hvcC')
    const desc = hvcC ? bytes.slice(hvcC.dataStart, hvcC.end) : undefined
    return { codec: `${entry.type}.1.6.L93.B0`, width, height, ...(desc ? { description: desc } : {}) }
  }
  return null
}

function parseStsz(view: DataView, box: Box, totalBytes: number): number[] {
  const p = box.dataStart
  if (box.end - p < 12) return []
  const uniformSize = view.getUint32(p + 4)
  const count = view.getUint32(p + 8)
  if (uniformSize > 0) {
    const maxByBytes = Math.ceil(totalBytes / uniformSize)
    if (count > maxByBytes || count > MAX_MP4_SAMPLES) return []
    return Array.from({ length: count }, () => uniformSize)
  }
  const maxInBox = Math.floor((box.end - (p + 12)) / 4)
  const limit = Math.min(count, maxInBox)
  if (limit > MAX_MP4_SAMPLES) return []
  const sizes: number[] = []
  let cur = p + 12
  for (let i = 0; i < limit; i += 1) {
    sizes.push(view.getUint32(cur))
    cur += 4
  }
  return sizes
}

function parseChunkOffsets(view: DataView, box: Box): number[] {
  const p = box.dataStart
  if (box.end - p < 8) return []
  const count = view.getUint32(p + 4)
  const offsets: number[] = []
  let cur = p + 8
  if (box.type === 'co64') {
    for (let i = 0; i < count && cur + 8 <= box.end; i += 1) {
      const hi = view.getUint32(cur)
      const lo = view.getUint32(cur + 4)
      offsets.push(hi * 0x1_0000_0000 + lo)
      cur += 8
    }
  } else {
    for (let i = 0; i < count && cur + 4 <= box.end; i += 1) {
      offsets.push(view.getUint32(cur))
      cur += 4
    }
  }
  return offsets
}

function parseStsc(view: DataView, box: Box): StscEntry[] {
  const p = box.dataStart
  if (box.end - p < 8) return []
  const count = view.getUint32(p + 4)
  const entries: StscEntry[] = []
  let cur = p + 8
  for (let i = 0; i < count && cur + 12 <= box.end; i += 1) {
    entries.push({ firstChunk: view.getUint32(cur), samplesPerChunk: view.getUint32(cur + 4) })
    cur += 12
  }
  return entries
}

function computeSampleOffsets(
  sizes: readonly number[],
  chunkOffsets: readonly number[],
  stsc: readonly StscEntry[],
): number[] {
  const out: number[] = []
  let sampleIdx = 0
  for (let c = 0; c < chunkOffsets.length && sampleIdx < sizes.length; c += 1) {
    const chunkNum = c + 1
    let spc = stsc[0]?.samplesPerChunk ?? 0
    for (const entry of stsc) {
      if (entry.firstChunk <= chunkNum) spc = entry.samplesPerChunk
      else break
    }
    let byteOffset = chunkOffsets[c] ?? 0
    for (let k = 0; k < spc && sampleIdx < sizes.length; k += 1) {
      out.push(byteOffset)
      byteOffset += sizes[sampleIdx] ?? 0
      sampleIdx += 1
    }
  }
  return out
}

function parseStts(view: DataView, box: Box, expected: number): number[] {
  const p = box.dataStart
  if (box.end - p < 8) return []
  const count = view.getUint32(p + 4)
  const durations: number[] = []
  let cur = p + 8
  for (let i = 0; i < count && cur + 8 <= box.end && durations.length < expected; i += 1) {
    const n = view.getUint32(cur)
    const delta = view.getUint32(cur + 4)
    for (let k = 0; k < n && durations.length < expected; k += 1) durations.push(delta)
    cur += 8
  }
  return durations
}

function parseCtts(view: DataView, box: Box, expected: number): number[] {
  const p = box.dataStart
  if (box.end - p < 8) return []
  const version = view.getUint8(p)
  const count = view.getUint32(p + 4)
  const offsets: number[] = []
  let cur = p + 8
  for (let i = 0; i < count && cur + 8 <= box.end && offsets.length < expected; i += 1) {
    const n = view.getUint32(cur)
    const offset = version === 1 ? view.getInt32(cur + 4) : view.getUint32(cur + 4)
    for (let k = 0; k < n && offsets.length < expected; k += 1) offsets.push(offset)
    cur += 8
  }
  return offsets
}

function parseStss(view: DataView, box: Box): Set<number> {
  const p = box.dataStart
  const keys = new Set<number>()
  if (box.end - p < 8) return keys
  const count = view.getUint32(p + 4)
  let cur = p + 8
  for (let i = 0; i < count && cur + 4 <= box.end; i += 1) {
    keys.add(view.getUint32(cur))
    cur += 4
  }
  return keys
}

function hex2(value: number): string {
  return value.toString(16).padStart(2, '0')
}
