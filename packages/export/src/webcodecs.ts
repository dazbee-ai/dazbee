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

/** Codec fallback ladders matching ADR-0027. */
export const MP4_CODECS = ['avc1.64002a', 'avc1.4d0034', 'avc1.42001f'] as const
export const WEBM_CODECS = ['vp09.00.10.08', 'vp8'] as const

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
