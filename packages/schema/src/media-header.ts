// Lightweight zero-dependency magic-byte header reader for video (MP4/WebM/MOV) and audio (MP3/WAV/AAC/M4A/OGG) uploads.
import type { AudioType, MediaKind, VideoType } from './media-types.ts'

export interface MediaHeader {
  contentType: VideoType | AudioType
  mediaKind: Exclude<MediaKind, 'image'>
  /** Pixel width for video (or 0 for audio / when box metadata is deferred). */
  width: number
  /** Pixel height for video (or 0 for audio / when box metadata is deferred). */
  height: number
  /** Duration in milliseconds when readable from container headers, else null. */
  durationMs: number | null
}

const ascii = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, Math.min(bytes.length, at + length)))

/**
 * Inspects container magic bytes for MP4, QuickTime MOV, WebM, WAV, OGG, MP3, and ADTS AAC.
 * Returns null when bytes do not match any supported video or audio container.
 */
export function readMediaHeader(bytes: Uint8Array, hint?: string): MediaHeader | null {
  if (bytes.length < 4) return null

  // ISO BMFF (MP4 / QuickTime MOV / M4A): `ftyp` box at bytes 4..8.
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') {
    const brand = ascii(bytes, 8, 4)
    const meta = readIsoBmffMeta(bytes)
    const isAudio =
      brand === 'M4A ' ||
      brand === 'M4B ' ||
      hint === 'audio/mp4' ||
      (meta.width === 0 && meta.height === 0 && hasAudioCompatBrand(bytes))
    const isMov = brand === 'qt  '
    if (isAudio) {
      return {
        contentType: 'audio/mp4',
        mediaKind: 'audio',
        width: 0,
        height: 0,
        durationMs: meta.durationMs,
      }
    }
    return {
      contentType: isMov ? 'video/quicktime' : 'video/mp4',
      mediaKind: 'video',
      width: meta.width,
      height: meta.height,
      durationMs: meta.durationMs,
    }
  }

  // WebM / Matroska EBML header: 1A 45 DF A3.
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return {
      contentType: 'video/webm',
      mediaKind: 'video',
      width: 0,
      height: 0,
      durationMs: null,
    }
  }

  // WAV: RIFF .... WAVE.
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WAVE') {
    return {
      contentType: 'audio/wav',
      mediaKind: 'audio',
      width: 0,
      height: 0,
      durationMs: readWavDurationMs(bytes),
    }
  }

  // OGG container (`OggS`).
  if (ascii(bytes, 0, 4) === 'OggS') {
    return {
      contentType: 'audio/ogg',
      mediaKind: 'audio',
      width: 0,
      height: 0,
      durationMs: null,
    }
  }

  // MP3 with ID3v2 header (`ID3`).
  if (ascii(bytes, 0, 3) === 'ID3') {
    return {
      contentType: 'audio/mpeg',
      mediaKind: 'audio',
      width: 0,
      height: 0,
      durationMs: null,
    }
  }

  // Raw ADTS AAC sync word (FFF1 / FFF9) vs raw MPEG Layer-3 sync word (FFFB / FFF3 / FFF2 / FFE3).
  if (bytes[0] === 0xff) {
    const b1 = bytes[1] ?? 0
    if (b1 === 0xf1 || b1 === 0xf9) {
      return { contentType: 'audio/aac', mediaKind: 'audio', width: 0, height: 0, durationMs: null }
    }
    const b2 = bytes[2] ?? 0xff
    const validMpegVersion = (b1 & 0x18) !== 0x08
    const validMpegLayer = (b1 & 0x06) !== 0
    const validBitrate = (b2 & 0xf0) !== 0xf0
    const validSampleRate = (b2 & 0x0c) !== 0x0c
    if (
      bytes.length >= 3 &&
      (b1 & 0xe0) === 0xe0 &&
      validMpegVersion &&
      validMpegLayer &&
      validBitrate &&
      validSampleRate
    ) {
      return { contentType: 'audio/mpeg', mediaKind: 'audio', width: 0, height: 0, durationMs: null }
    }
  }

  return null
}

/** Parses WAV `fmt ` and `data` chunks to compute exact duration in ms. */
function readWavDurationMs(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = 12
  let byteRate = 0
  let dataBytes = 0
  while (offset + 8 <= bytes.length) {
    const id = ascii(bytes, offset, 4)
    const size = view.getUint32(offset + 4, true)
    if (id === 'fmt ' && offset + 24 <= bytes.length) {
      byteRate = view.getUint32(offset + 16, true)
    } else if (id === 'data') {
      dataBytes = Math.min(size, bytes.length - (offset + 8))
      break
    }
    offset += 8 + size + (size % 2)
  }
  if (byteRate <= 0 || dataBytes <= 0) return null
  return Math.round((dataBytes / byteRate) * 1000)
}

/** Scans top-level ISO BMFF `moov` -> `mvhd` & `trak` -> `tkhd` for duration & display dimensions. */
function readIsoBmffMeta(bytes: Uint8Array): { durationMs: number | null; width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let durationMs: number | null = null
  let width = 0
  let height = 0

  const scan = (start: number, end: number, depth: number) => {
    if (depth > 4) return
    let at = start
    while (at + 8 <= end) {
      const rawSize = view.getUint32(at)
      const type = ascii(bytes, at + 4, 4)
      const size =
        rawSize === 0 ? end - at : rawSize === 1 && at + 16 <= end ? Number(view.getBigUint64(at + 8)) : rawSize
      const header = rawSize === 1 ? 16 : 8
      if (size < header || at + size > end) break

      if (type === 'moov' || type === 'trak') {
        scan(at + header, at + size, depth + 1)
      } else if (type === 'mvhd' && at + header + 20 <= at + size) {
        const version = bytes[at + header] ?? 0
        if (version === 0 && at + header + 20 <= at + size) {
          const timescale = view.getUint32(at + header + 12)
          const duration = view.getUint32(at + header + 16)
          if (timescale > 0) durationMs = Math.round((duration / timescale) * 1000)
        } else if (version === 1 && at + header + 32 <= at + size) {
          const timescale = view.getUint32(at + header + 20)
          const duration = Number(view.getBigUint64(at + header + 24))
          if (timescale > 0) durationMs = Math.round((duration / timescale) * 1000)
        }
      } else if (type === 'tkhd') {
        const version = bytes[at + header] ?? 0
        const dimOffset = version === 1 ? at + header + 88 : at + header + 76
        if (dimOffset + 8 <= at + size) {
          const w = view.getUint32(dimOffset) >>> 16
          const h = view.getUint32(dimOffset + 4) >>> 16
          if (w > 0 && h > 0 && w > width) {
            width = w
            height = h
          }
        }
      }
      at += size
    }
  }

  scan(0, bytes.length, 0)
  return { durationMs, width, height }
}

/** Checks ISO BMFF `ftyp` compatible_brands (bytes 16..ftypEnd) for M4A/M4B audio brands. */
function hasAudioCompatBrand(bytes: Uint8Array): boolean {
  if (bytes.length < 20) return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ftypSize = Math.min(bytes.length, view.getUint32(0))
  for (let at = 16; at + 4 <= ftypSize; at += 4) {
    const compat = ascii(bytes, at, 4)
    if (compat === 'M4A ' || compat === 'M4B ') return true
  }
  return false
}
