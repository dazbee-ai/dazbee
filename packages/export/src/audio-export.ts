// Offline stereo audio mixing and WebCodecs AAC/Opus mux hook for animated MP4 & WebM exports.
import { type Design, frameIdOf, type VideoPaint } from '@dazbee/schema'

import type { AudioTrackMuxHook } from './video-export.ts'
import { type EncodedChunkLike, webCodecsGlobals } from './webcodecs.ts'

/** Raw planar stereo PCM buffer ([-1, 1] float samples per channel). */
export interface StereoPcm {
  sampleRate: number
  left: Float32Array
  right: Float32Array
}

/** Normalized audible clip descriptor collected from frame audio lanes and unmuted video layers. */
export interface FrameAudioSource {
  assetId: string
  start: number
  duration: number
  sourceStart: number
  sourceEnd?: number | undefined
  playbackRate: number
  volume: number
  fadeIn: number
  fadeOut: number
  loop: boolean
}

/** One decoded audio track placed on the frame timeline for stereo PCM mixing. */
export interface MixableAudioTrack extends FrameAudioSource {
  pcm: StereoPcm
}

export const EXPORT_AUDIO_SAMPLE_RATE = 48_000

const AUDIO_FRAME_CHUNK = 1024
const AUDIO_BITRATE_BPS = 128_000
/** Maximum in-flight chunks queued in WebCodecs AudioEncoder before backpressure yields. */
const MAX_AUDIO_ENCODE_QUEUE = 8

/**
 * Collects every audible audio clip on `frameId`: frame bottom-lane `AudioClip`s plus unmuted
 * visible `VideoPaint` fills on active layers inside the frame.
 */
export function collectFrameAudioSources(design: Design, frameId: string, frameDuration: number): FrameAudioSource[] {
  const frame = design.frames[frameId]
  if (!frame) return []
  const sources: FrameAudioSource[] = []

  for (const clip of frame.timeline?.audio ?? []) {
    if (clip.muted || clip.volume <= 0) continue
    sources.push({
      assetId: clip.assetId,
      start: clip.start,
      duration: clip.duration,
      sourceStart: clip.sourceStart,
      playbackRate: clip.playbackRate ?? 1,
      volume: clip.volume,
      fadeIn: clip.fadeIn,
      fadeOut: clip.fadeOut,
      loop: clip.loop === true,
    })
  }

  for (let i = frame.fills.length - 1; i >= 0; i -= 1) {
    const fill = frame.fills[i]
    if (fill?.type !== 'video' || fill.visible === false) continue
    if (fill.muted || (fill.volume ?? 1) <= 0) break
    if (frameDuration > 0.01) {
      sources.push({
        assetId: fill.assetId,
        start: 0,
        duration: frameDuration,
        sourceStart: fill.sourceStart ?? 0,
        sourceEnd: fill.sourceEnd,
        playbackRate: fill.playbackRate ?? 1,
        volume: fill.volume ?? 1,
        fadeIn: 0,
        fadeOut: 0,
        loop: fill.loop !== false,
      })
    }
    break
  }

  for (const [id, node] of Object.entries(design.nodes)) {
    if (frameIdOf(design, id) !== frameId) continue
    if (!isNodeVisibleInTree(design, id)) continue
    const fills = (node.props as { fills?: readonly { type?: string; visible?: boolean }[] }).fills
    if (!fills) continue
    for (let i = fills.length - 1; i >= 0; i -= 1) {
      const fill = fills[i]
      if (fill?.type !== 'video' || fill.visible === false) continue
      const vp = fill as VideoPaint
      if (vp.muted || (vp.volume ?? 1) <= 0) break
      const activeMotion = node.props.motion && !node.props.motion.disabled ? node.props.motion : undefined
      const trimStart = activeMotion?.trimStart ?? 0
      const trimEnd = activeMotion?.trimEnd ?? frameDuration
      const dur = Math.max(0, trimEnd - trimStart)
      if (dur > 0.01) {
        sources.push({
          assetId: vp.assetId,
          start: trimStart,
          duration: dur,
          sourceStart: vp.sourceStart ?? 0,
          sourceEnd: vp.sourceEnd,
          playbackRate: vp.playbackRate ?? 1,
          volume: vp.volume ?? 1,
          fadeIn: 0,
          fadeOut: 0,
          loop: vp.loop !== false,
        })
      }
      break
    }
  }

  return sources
}

/**
 * Decodes an uncompressed RIFF/WAVE file (8/16/24/32-bit PCM or 32/64-bit IEEE float, mono or
 * stereo) into planar stereo Float32 PCM without requiring browser Web Audio APIs.
 */
export function decodeWavPcm(bytes: Uint8Array): StereoPcm | null {
  if (bytes.byteLength < 44) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (readAscii(view, 0, 4) !== 'RIFF' || readAscii(view, 8, 4) !== 'WAVE') return null

  let formatTag = 0
  let channels = 0
  let sampleRate = 0
  let bitsPerSample = 0
  let dataStart = -1
  let dataSize = 0

  let pos = 12
  while (pos + 8 <= bytes.byteLength) {
    const id = readAscii(view, pos, 4)
    const size = view.getUint32(pos + 4, true)
    const body = pos + 8
    if (body + size > bytes.byteLength) break
    if (id === 'fmt ' && size >= 16) {
      formatTag = view.getUint16(body, true)
      channels = view.getUint16(body + 2, true)
      sampleRate = view.getUint32(body + 4, true)
      bitsPerSample = view.getUint16(body + 14, true)
    } else if (id === 'data') {
      dataStart = body
      dataSize = size
    }
    pos = body + size + (size % 2)
  }

  if (dataStart < 0 || channels < 1 || sampleRate < 1000) return null
  if (formatTag === 1) {
    if (bitsPerSample !== 8 && bitsPerSample !== 16 && bitsPerSample !== 24 && bitsPerSample !== 32) return null
  } else if (formatTag === 3) {
    if (bitsPerSample !== 32 && bitsPerSample !== 64) return null
  } else {
    return null
  }
  const bytesPerSample = bitsPerSample / 8

  const frameSize = bytesPerSample * channels
  const totalFrames = Math.floor(dataSize / frameSize)
  const left = new Float32Array(totalFrames)
  const right = new Float32Array(totalFrames)

  for (let i = 0; i < totalFrames; i += 1) {
    const base = dataStart + i * frameSize
    const l = readWavSample(view, base, formatTag, bitsPerSample)
    const r = channels >= 2 ? readWavSample(view, base + bytesPerSample, formatTag, bitsPerSample) : l
    left[i] = l
    right[i] = r
  }
  return { sampleRate, left, right }
}

/**
 * Pure deterministic stereo PCM mixer: resamples each track with linear interpolation, applies
 * source trims, playback rate, looping, volume, smooth fade-in/fade-out ramps, and soft limiting.
 */
export function mixAudioTracksToPcm(
  tracks: readonly MixableAudioTrack[],
  durationSec: number,
  targetSampleRate = EXPORT_AUDIO_SAMPLE_RATE,
): StereoPcm {
  const totalSamples = Math.max(1, Math.round(durationSec * targetSampleRate))
  const left = new Float32Array(totalSamples)
  const right = new Float32Array(totalSamples)

  for (const track of tracks) {
    if (track.volume <= 0 || track.duration <= 0 || track.pcm.left.length === 0) continue
    const srcLen = track.pcm.left.length
    const srcRate = track.pcm.sampleRate
    const srcDur = srcLen / srcRate
    const srcStartSec = Math.max(0, Math.min(srcDur, track.sourceStart))
    const srcEndSec =
      track.sourceEnd !== undefined && track.sourceEnd > srcStartSec ? Math.min(srcDur, track.sourceEnd) : srcDur
    const srcSpanSec = Math.max(0, srcEndSec - srcStartSec)
    if (srcSpanSec <= 1e-4) continue

    const startSample = Math.max(0, Math.floor(track.start * targetSampleRate))
    const endSample = Math.min(totalSamples, Math.ceil((track.start + track.duration) * targetSampleRate))
    const rate = Math.max(0.25, Math.min(4, track.playbackRate))
    let fadeIn = Math.max(0, track.fadeIn)
    let fadeOut = Math.max(0, track.fadeOut)
    const fadeSum = fadeIn + fadeOut
    if (fadeSum > track.duration && fadeSum > 0) {
      const fadeScale = track.duration / fadeSum
      fadeIn *= fadeScale
      fadeOut *= fadeScale
    }

    for (let i = startSample; i < endSample; i += 1) {
      const localSec = i / targetSampleRate - track.start
      if (localSec < 0 || localSec > track.duration) continue
      const mediaOffset = localSec * rate
      let mediaSec: number
      if (track.loop) {
        mediaSec = srcStartSec + (mediaOffset % srcSpanSec)
      } else {
        if (mediaOffset >= srcSpanSec) break
        mediaSec = srcStartSec + mediaOffset
      }

      const srcPos = mediaSec * srcRate
      const i0 = Math.floor(srcPos)
      const i1 = Math.min(srcLen - 1, i0 + 1)
      const frac = srcPos - i0
      if (i0 < 0 || i0 >= srcLen) continue

      const l = (track.pcm.left[i0] ?? 0) * (1 - frac) + (track.pcm.left[i1] ?? 0) * frac
      const r = (track.pcm.right[i0] ?? 0) * (1 - frac) + (track.pcm.right[i1] ?? 0) * frac

      let env = track.volume
      if (fadeIn > 1e-4 && localSec < fadeIn) env *= localSec / fadeIn
      const remain = track.duration - localSec
      if (fadeOut > 1e-4 && remain < fadeOut) env *= Math.max(0, remain / fadeOut)

      left[i] = (left[i] ?? 0) + l * env
      right[i] = (right[i] ?? 0) + r * env
    }
  }

  // Soft-knee limiting past 0.98 keeps multi-track mixes clean without harsh digital clipping.
  for (let i = 0; i < totalSamples; i += 1) {
    left[i] = softLimit(left[i] ?? 0)
    right[i] = softLimit(right[i] ?? 0)
  }

  return { sampleRate: targetSampleRate, left, right }
}

/**
 * Wraps mixed stereo PCM into a WebCodecs `AudioTrackMuxHook` that encodes AAC (`mp4a.40.2`) for
 * MP4 or Opus (`opus`) for WebM and streams chunks straight into `mp4-muxer` / `webm-muxer`.
 */
export function createPcmAudioMuxHook(pcm: StereoPcm): AudioTrackMuxHook | undefined {
  const wc = webCodecsGlobals()
  if (!wc?.AudioEncoder || !wc.AudioData) return undefined
  const AudioEncoderClass = wc.AudioEncoder
  const AudioDataClass = wc.AudioData

  return {
    sampleRate: pcm.sampleRate,
    numberOfChannels: 2,
    async isSupported(codec: 'aac' | 'opus') {
      const codecString = codec === 'aac' ? 'mp4a.40.2' : 'opus'
      try {
        const support = await AudioEncoderClass.isConfigSupported({
          codec: codecString,
          sampleRate: pcm.sampleRate,
          numberOfChannels: 2,
          bitrate: AUDIO_BITRATE_BPS,
        })
        return Boolean(support.supported)
      } catch {
        return false
      }
    },
    async encodeInto(
      codec: 'aac' | 'opus',
      addChunk: (chunk: EncodedChunkLike, meta?: Record<string, unknown>) => void,
      signal?: AbortSignal,
    ) {
      const codecString = codec === 'aac' ? 'mp4a.40.2' : 'opus'
      const support = await AudioEncoderClass.isConfigSupported({
        codec: codecString,
        sampleRate: pcm.sampleRate,
        numberOfChannels: 2,
        bitrate: AUDIO_BITRATE_BPS,
      })
      if (!support.supported) return

      let encodeError: Error | null = null
      const encoder = new AudioEncoderClass({
        output: (chunk, meta) => {
          try {
            addChunk(chunk, meta)
          } catch (err) {
            encodeError = err instanceof Error ? err : new Error(String(err))
          }
        },
        error: (err) => {
          encodeError = err
        },
      })

      try {
        encoder.configure({
          codec: codecString,
          sampleRate: pcm.sampleRate,
          numberOfChannels: 2,
          bitrate: AUDIO_BITRATE_BPS,
        })

        const totalFrames = pcm.left.length
        for (let offset = 0, chunkIdx = 0; offset < totalFrames; offset += AUDIO_FRAME_CHUNK, chunkIdx += 1) {
          if (signal?.aborted) throw new Error('export cancelled')
          if (encodeError) throw encodeError
          while (encoder.encodeQueueSize > MAX_AUDIO_ENCODE_QUEUE) {
            if (signal?.aborted) throw new Error('export cancelled')
            if (encodeError) throw encodeError
            await yieldTick()
          }
          const count = Math.min(AUDIO_FRAME_CHUNK, totalFrames - offset)
          const planar = new Float32Array(count * 2)
          planar.set(pcm.left.subarray(offset, offset + count), 0)
          planar.set(pcm.right.subarray(offset, offset + count), count)
          const timestampUs = Math.round((offset / pcm.sampleRate) * 1_000_000)
          const data = new AudioDataClass({
            format: 'f32-planar',
            sampleRate: pcm.sampleRate,
            numberOfFrames: count,
            numberOfChannels: 2,
            timestamp: timestampUs,
            data: planar,
          })
          try {
            encoder.encode(data)
          } finally {
            data.close()
          }
          if (chunkIdx % 16 === 15) await yieldMacrotask()
        }
        if (encodeError) throw encodeError
        await encoder.flush()
        if (encodeError) throw encodeError
      } finally {
        if (encoder.state !== 'closed') encoder.close()
      }
    },
  }
}

/**
 * Builds an `AudioTrackMuxHook` for `frameId` from either main-thread predecoded PCM (`decodedAudio`)
 * or raw WAV bytes in `mediaBytes`. Returns `undefined` when the frame has no audible tracks.
 */
export function buildFrameAudioHook(
  design: Design,
  frameId: string,
  frameDuration: number,
  decodedAudio?: Readonly<Record<string, StereoPcm>>,
  mediaBytes?: Readonly<Record<string, Uint8Array>>,
): AudioTrackMuxHook | undefined {
  const sources = collectFrameAudioSources(design, frameId, frameDuration)
  if (sources.length === 0) return undefined

  const tracks: MixableAudioTrack[] = []
  for (const src of sources) {
    let pcm = decodedAudio?.[src.assetId]
    const raw = mediaBytes?.[src.assetId]
    if (!pcm && raw) {
      pcm = decodeWavPcm(raw) ?? undefined
    }
    if (pcm && pcm.left.length > 0) tracks.push({ ...src, pcm })
  }
  if (tracks.length === 0) return undefined

  const mixed = mixAudioTracksToPcm(tracks, frameDuration, EXPORT_AUDIO_SAMPLE_RATE)
  return createPcmAudioMuxHook(mixed)
}

function isNodeVisibleInTree(design: Design, id: string): boolean {
  const seen = new Set<string>()
  for (let cur: string | undefined = id; cur !== undefined && !seen.has(cur); cur = design.nodes[cur]?.parentId) {
    if (Object.hasOwn(design.frames, cur)) return true
    const node = design.nodes[cur]
    if (!node || node.props.visible === false) return false
    seen.add(cur)
  }
  return false
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = ''
  for (let i = 0; i < length; i += 1) out += String.fromCharCode(view.getUint8(offset + i))
  return out
}

function readWavSample(view: DataView, offset: number, formatTag: number, bits: number): number {
  if (formatTag === 3) {
    const val = bits === 64 ? view.getFloat64(offset, true) : view.getFloat32(offset, true)
    return Number.isFinite(val) ? val : 0
  }
  if (bits === 8) return (view.getUint8(offset) - 128) / 128
  if (bits === 16) return view.getInt16(offset, true) / 32768
  if (bits === 24) {
    const b0 = view.getUint8(offset)
    const b1 = view.getUint8(offset + 1)
    const b2 = view.getUint8(offset + 2)
    let val = b0 | (b1 << 8) | (b2 << 16)
    if (val & 0x800000) val |= ~0xffffff
    return val / 8388608
  }
  if (bits === 32) return view.getInt32(offset, true) / 2147483648
  return 0
}

function softLimit(x: number): number {
  if (!Number.isFinite(x)) return 0
  if (x > 0.98) return 0.98 + 0.02 * Math.tanh((x - 0.98) / 0.02)
  if (x < -0.98) return -0.98 + 0.02 * Math.tanh((x + 0.98) / 0.02)
  return x
}

function yieldTick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 4))
}

function yieldMacrotask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}
