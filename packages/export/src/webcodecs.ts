// Structural WebCodecs types and runtime capability probing for MP4 (H.264), WebM (VP9/VP8), AAC, and Opus.

export interface SupportedVideoFormats {
  /** Best supported H.264 codec string for MP4, or null when WebCodecs H.264 is unavailable. */
  mp4: string | null
  /** Best supported VP9/VP8 codec string for WebM, or null when unavailable. */
  webm: string | null
  /** GIF is always supported via pure-JS CPU gifenc. */
  gif: true
  /** Whether WebCodecs AAC audio encoding is supported for MP4 muxing. */
  aac: boolean
  /** Whether WebCodecs Opus audio encoding is supported for WebM muxing. */
  opus: boolean
}

export interface VideoEncoderConfigLike {
  codec: string
  width: number
  height: number
  bitrate?: number
  framerate?: number
  alpha?: 'keep' | 'discard'
  avc?: { format: 'annexb' | 'avc' }
}

export interface AudioEncoderConfigLike {
  codec: string
  sampleRate: number
  numberOfChannels: number
  bitrate?: number
}

export interface EncodedChunkLike {
  readonly type: 'key' | 'delta'
  readonly timestamp: number
  readonly duration: number | null
  readonly byteLength: number
  copyTo(destination: ArrayBufferView | ArrayBuffer): void
}

export interface VideoFrameLike {
  close(): void
}

export interface VideoEncoderLike {
  readonly encodeQueueSize: number
  readonly state: string
  configure(config: VideoEncoderConfigLike): void
  encode(frame: VideoFrameLike, options?: { keyFrame?: boolean }): void
  flush(): Promise<void>
  close(): void
}

export interface AudioDataLike {
  close(): void
}

export interface AudioEncoderLike {
  readonly encodeQueueSize: number
  readonly state: string
  configure(config: AudioEncoderConfigLike): void
  encode(data: AudioDataLike): void
  flush(): Promise<void>
  close(): void
}

export interface VideoEncoderCtor {
  new (init: {
    output: (chunk: EncodedChunkLike, meta?: Record<string, unknown>) => void
    error: (error: Error) => void
  }): VideoEncoderLike
  isConfigSupported(config: VideoEncoderConfigLike): Promise<{ supported?: boolean }>
}

export interface AudioEncoderCtor {
  new (init: {
    output: (chunk: EncodedChunkLike, meta?: Record<string, unknown>) => void
    error: (error: Error) => void
  }): AudioEncoderLike
  isConfigSupported(config: AudioEncoderConfigLike): Promise<{ supported?: boolean }>
}

export interface VideoFrameCtor {
  new (
    data: ArrayBufferView,
    init: {
      format: 'RGBA'
      codedWidth: number
      codedHeight: number
      timestamp: number
      duration?: number
    },
  ): VideoFrameLike
}

export interface AudioDataCtor {
  new (init: {
    format: 'f32-planar' | 'f32'
    sampleRate: number
    numberOfFrames: number
    numberOfChannels: number
    timestamp: number
    data: ArrayBufferView
  }): AudioDataLike
}

/** Codec fallback ladders matching ADR-0027 (filtered by H.264 level capacity in `pickSupportedVideoCodec`). */
export const MP4_CODECS = [
  'avc1.64002a', // High L4.2 (1080p60)
  'avc1.4d002a', // Main L4.2
  'avc1.640028', // High L4.0 (1080p30)
  'avc1.4d0028', // Main L4.0
  'avc1.420028', // Baseline L4.0
  'avc1.640033', // High L5.1 (4K30)
  'avc1.4d0033', // Main L5.1
  'avc1.640034', // High L5.2 (4K60)
  'avc1.4d0034', // Main L5.2
  'avc1.42001f', // Baseline L3.1 (<= 720p only)
] as const
export const WEBM_CODECS = ['vp09.00.10.08', 'vp8'] as const

/** ITU-T H.264 Annex A level caps (macroblocks per frame and per second) keyed by level byte (level * 10). */
const AVC_LEVEL_LIMITS: Readonly<Record<number, { maxFs: number; maxMbps: number }>> = {
  0x1f: { maxFs: 3_600, maxMbps: 108_000 }, // L3.1 (720p30)
  0x28: { maxFs: 8_192, maxMbps: 245_760 }, // L4.0 (1080p30)
  0x2a: { maxFs: 8_704, maxMbps: 522_240 }, // L4.2 (1080p60)
  0x32: { maxFs: 22_080, maxMbps: 589_824 }, // L5.0
  0x33: { maxFs: 36_864, maxMbps: 983_040 }, // L5.1 (4K30)
  0x34: { maxFs: 36_864, maxMbps: 2_073_600 }, // L5.2 (4K60)
}

/** Returns runtime WebCodecs constructors when present (browser / worker), or null in Node. */
export function webCodecsGlobals(): {
  VideoEncoder: VideoEncoderCtor
  VideoFrame: VideoFrameCtor
  AudioEncoder?: AudioEncoderCtor
  AudioData?: AudioDataCtor
} | null {
  const g = globalThis as unknown as {
    VideoEncoder?: VideoEncoderCtor
    VideoFrame?: VideoFrameCtor
    AudioEncoder?: AudioEncoderCtor
    AudioData?: AudioDataCtor
  }
  if (!g.VideoEncoder || !g.VideoFrame) return null
  return {
    VideoEncoder: g.VideoEncoder,
    VideoFrame: g.VideoFrame,
    ...(g.AudioEncoder ? { AudioEncoder: g.AudioEncoder } : {}),
    ...(g.AudioData ? { AudioData: g.AudioData } : {}),
  }
}

/**
 * Probes WebCodecs `VideoEncoder.isConfigSupported` and `AudioEncoder.isConfigSupported` for
 * MP4 (H.264), WebM (VP9/VP8), AAC, and Opus. Safe in Node (returns `mp4: null, webm: null, gif: true`).
 */
export async function probeVideoFormats(width = 1080, height = 1080, fps = 30): Promise<SupportedVideoFormats> {
  const wc = webCodecsGlobals()
  if (!wc) return { mp4: null, webm: null, gif: true, aac: false, opus: false }

  const evenW = Math.max(2, width % 2 === 0 ? width : width + 1)
  const evenH = Math.max(2, height % 2 === 0 ? height : height + 1)
  const mp4 = await pickSupportedVideoCodec(wc.VideoEncoder, MP4_CODECS, evenW, evenH, fps)
  const webm = await pickSupportedVideoCodec(wc.VideoEncoder, WEBM_CODECS, width, height, fps)

  let aac = false
  let opus = false
  if (wc.AudioEncoder) {
    aac = await isAudioCodecSupported(wc.AudioEncoder, 'mp4a.40.2')
    opus = await isAudioCodecSupported(wc.AudioEncoder, 'opus')
  }
  return { mp4, webm, gif: true, aac, opus }
}

/** Picks the first video codec in `candidates` accepted by WebCodecs at `width × height @ fps`. */
export async function pickSupportedVideoCodec(
  VideoEncoderClass: VideoEncoderCtor,
  candidates: readonly string[],
  width: number,
  height: number,
  fps: number,
): Promise<string | null> {
  const bitrate = estimateBitrate(width, height, fps)
  for (const codec of candidates) {
    if (!avcCodecFits(codec, width, height, fps)) continue
    try {
      const check = await VideoEncoderClass.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
      })
      if (check.supported) return codec
    } catch {
      // Try next fallback codec.
    }
  }
  return null
}

/** Estimates a crisp high-motion bitrate (bps) scaled by pixel area and frame rate. */
export function estimateBitrate(width: number, height: number, fps: number): number {
  const pixelsPerSec = width * height * fps
  // ~0.16 bits/pixel gives crisp ad typography & gradients without bloated files (clamped 1.5–25 Mbps).
  return Math.max(1_500_000, Math.min(25_000_000, Math.round(pixelsPerSec * 0.16)))
}

function avcCodecFits(codec: string, width: number, height: number, fps: number): boolean {
  const match = /^avc[13]\.[0-9a-f]{4}([0-9a-f]{2})$/i.exec(codec)
  if (!match?.[1]) return true
  const limit = AVC_LEVEL_LIMITS[Number.parseInt(match[1], 16)]
  if (!limit) return true
  const mbs = Math.ceil(width / 16) * Math.ceil(height / 16)
  return mbs <= limit.maxFs && mbs * fps <= limit.maxMbps
}

async function isAudioCodecSupported(AudioEncoderClass: AudioEncoderCtor, codec: string): Promise<boolean> {
  try {
    const check = await AudioEncoderClass.isConfigSupported({
      codec,
      sampleRate: 48_000,
      numberOfChannels: 2,
      bitrate: 128_000,
    })
    return Boolean(check.supported)
  } catch {
    return false
  }
}
