// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- ambient types for untyped `gifenc` needed when downstream workspaces typecheck source directly
/// <reference path="./gifenc.d.ts" />
// CPU-only animated GIF, MP4 (H.264), and WebM (VP9/VP8) exporters (ADR-0005, ADR-0027).
import * as gifencModule from 'gifenc'
import { ArrayBufferTarget as Mp4BufferTarget, Muxer as Mp4Muxer } from 'mp4-muxer'
import { ArrayBufferTarget as WebmBufferTarget, Muxer as WebmMuxer } from 'webm-muxer'

import type { CanvasKit, Image } from '@dazbee/canvaskit'
import { renderFrameSequence, type ResourceBytes, type ResourceCache } from '@dazbee/renderer'
import {
  animatedExportFits,
  type Design,
  ExportRequest,
  type Frame,
  isAnimatedExport,
  MAX_ANIMATED_DURATION,
  numberedFrameNames,
  type NumberedName,
  type Page,
  parseDesign,
  resolveFrameTimeline,
  safeFileName,
} from '@dazbee/schema'

import { buildFrameAudioHook, type StereoPcm } from './audio-export.ts'
import { type ExportedFile, fileName } from './export.ts'
import { createVideoFrameProvider } from './media-decode.ts'
import {
  type EncodedChunkLike,
  estimateBitrate,
  MP4_CODECS,
  pickSupportedVideoCodec,
  webCodecsGlobals,
  WEBM_CODECS,
} from './webcodecs.ts'
import { zip } from './zip.ts'

/** Hook populated by Phase B's offline audio mixer to mux AAC/Opus audio alongside video frames. */
export interface AudioTrackMuxHook {
  sampleRate: number
  numberOfChannels: number
  /** Optional probe verifying the runtime AudioEncoder supports `codec` before declaring the muxer track. */
  isSupported?(codec: 'aac' | 'opus'): Promise<boolean>
  /** Encodes and feeds all audio chunks for `codec` into `addChunk`. */
  encodeInto(
    codec: 'aac' | 'opus',
    addChunk: (chunk: EncodedChunkLike, meta?: Record<string, unknown>) => void,
    signal?: AbortSignal,
  ): Promise<void>
}

export interface AnimatedExportOptions {
  fps?: number
  duration?: number
  scale?: number
  loop?: boolean
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
  videoFramesAt?: (
    timeSec: number,
  ) => Promise<ReadonlyMap<string, Image> | undefined> | ReadonlyMap<string, Image> | undefined
  audioTrack?: AudioTrackMuxHook
}

export interface AnimatedDesignOptions {
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
  videoFramesFor?: (
    frameId: string,
  ) =>
    | ((timeSec: number) => Promise<ReadonlyMap<string, Image> | undefined> | ReadonlyMap<string, Image> | undefined)
    | undefined
  audioTrackFor?: (frameId: string, duration: number) => Promise<AudioTrackMuxHook | undefined>
  /** Raw video/audio asset bytes used to decode video fills & WAV audio during animated export. */
  mediaBytes?: Readonly<Record<string, Uint8Array>>
  /** Predecoded planar stereo PCM by assetId (from browser main-thread AudioContext.decodeAudioData). */
  decodedAudio?: Readonly<Record<string, StereoPcm>>
}

interface PendingGifFrame {
  index: number
  indexed: Uint8Array
  width: number
  height: number
  palette: number[][]
  delayMs: number
  transparentIndex: number
  hasAlpha: boolean
}

const gifenc: typeof gifencModule =
  'GIFEncoder' in gifencModule && typeof gifencModule.GIFEncoder === 'function'
    ? gifencModule
    : (gifencModule as unknown as { default: typeof gifencModule }).default

const ANIMATED_MIME = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  gif: 'image/gif',
  zip: 'application/zip',
} as const

/** Maximum in-flight frames queued in WebCodecs VideoEncoder before backpressure yields. */
const MAX_ENCODE_QUEUE = 5
/** Browsers clamp GIF delays < 2 cs (20 ms) to 10 cs; cap GIF playback rate at 50 fps. */
const MAX_GIF_FPS = 50
/** Matches gifenc `oneBitAlpha: true` threshold (`alpha <= 127` becomes transparent). */
const GIF_ALPHA_THRESHOLD = 128

/**
 * Exports one frame as an animated GIF on the CPU surface using `gifenc`.
 * Preserves 1-bit transparency (alpha < 128), uses error-diffused centisecond frame delays,
 * and works identically in Browser Worker & Node.
 */
export async function exportGif(
  ck: CanvasKit,
  design: Design,
  frameId: string,
  bytes: ResourceBytes,
  options: AnimatedExportOptions = {},
  cache?: ResourceCache,
): Promise<Uint8Array> {
  const frame = design.frames[frameId]
  if (!frame) throw new Error(`no frame "${frameId}"`)
  const timeline = resolveFrameTimeline(frame.timeline)
  const fps = options.fps ?? timeline.fps
  const effectiveFps = Math.min(MAX_GIF_FPS, Math.max(1, fps))
  const duration = Math.min(MAX_ANIMATED_DURATION, options.duration ?? timeline.duration)
  const loop = options.loop ?? timeline.loop
  const gif = gifenc.GIFEncoder()
  const gifState: { emittedCs: number; firstHasAlpha: boolean; pending: PendingGifFrame | null } = {
    emittedCs: 0,
    firstHasAlpha: false,
    pending: null,
  }

  await renderFrameSequence(
    ck,
    design,
    frameId,
    bytes,
    {
      fps: effectiveFps,
      duration,
      ...(options.scale !== undefined ? { scale: options.scale } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.videoFramesAt ? { videoFramesAt: options.videoFramesAt } : {}),
    },
    async ({ index, totalFrames, width, height, pixels }) => {
      const hasAlpha = hasTransparency(pixels)
      const palette = gifenc.quantize(
        pixels,
        256,
        hasAlpha ? { format: 'rgba4444', oneBitAlpha: true } : { format: 'rgb565' },
      )
      const indexed = gifenc.applyPalette(pixels, palette, hasAlpha ? 'rgba4444' : 'rgb565')
      const transparentIndex = hasAlpha ? findTransparentIndex(palette) : -1
      const targetEndCs = Math.round(((index + 1) * 100) / effectiveFps)
      const delayCs = Math.max(2, targetEndCs - gifState.emittedCs)
      gifState.emittedCs += delayCs
      const delayMs = delayCs * 10

      if (index === 0) gifState.firstHasAlpha = hasAlpha
      if (gifState.pending) writeGifFrame(gif, gifState.pending, loop, gifState.pending.hasAlpha || hasAlpha)
      gifState.pending = { index, indexed, width, height, palette, delayMs, transparentIndex, hasAlpha }
      options.onProgress?.(index + 1, totalFrames)
      // Yield a macrotask so worker onmessage (cancel events) is never starved during synchronous GIF encoding.
      await yieldMacrotask()
    },
    cache,
  )

  if (gifState.pending) {
    writeGifFrame(gif, gifState.pending, loop, gifState.pending.hasAlpha || (loop && gifState.firstHasAlpha))
  }
  gif.finish()
  return gif.bytes()
}

/**
 * Exports one frame as MP4 (H.264) or WebM (VP9/VP8) on the CPU surface via WebCodecs + muxer.
 * MP4 composites transparently over white and enforces even dimensions; WebM writes an opaque
 * VP9/VP8 track (`alpha: false` because `webm-muxer@5.1.4` cannot mux alpha BlockAdditions).
 * Applies backpressure (`encodeQueueSize <= 5`), 2 s keyframe cadence, immediate
 * `VideoFrame.close()`, and optional `AudioTrackMuxHook` muxing.
 */
export async function exportVideo(
  ck: CanvasKit,
  design: Design,
  frameId: string,
  format: 'mp4' | 'webm',
  bytes: ResourceBytes,
  options: AnimatedExportOptions = {},
  cache?: ResourceCache,
): Promise<Uint8Array> {
  const wc = webCodecsGlobals()
  if (!wc)
    throw new Error(`WebCodecs VideoEncoder is not available in this environment for ${format.toUpperCase()} export`)
  const frame = design.frames[frameId]
  if (!frame) throw new Error(`no frame "${frameId}"`)

  const timeline = resolveFrameTimeline(frame.timeline)
  const fps = options.fps ?? timeline.fps
  const duration = Math.min(MAX_ANIMATED_DURATION, options.duration ?? timeline.duration)
  const scale = options.scale ?? 1
  let width = Math.ceil(frame.width * scale)
  let height = Math.ceil(frame.height * scale)
  if (format === 'mp4') {
    width = Math.max(2, width % 2 === 0 ? width : width + 1)
    height = Math.max(2, height % 2 === 0 ? height : height + 1)
  }

  const codec = await pickSupportedVideoCodec(
    wc.VideoEncoder,
    format === 'mp4' ? MP4_CODECS : WEBM_CODECS,
    width,
    height,
    fps,
  )
  if (!codec) throw new Error(`No supported ${format.toUpperCase()} video codec found in this browser`)

  const isMp4 = format === 'mp4'
  const requestedAudio = options.audioTrack
  const audioTrack =
    requestedAudio && (!requestedAudio.isSupported || (await requestedAudio.isSupported(isMp4 ? 'aac' : 'opus')))
      ? requestedAudio
      : undefined
  const mp4Target = isMp4 ? new Mp4BufferTarget() : null
  const webmTarget = !isMp4 ? new WebmBufferTarget() : null

  const mp4Muxer = mp4Target
    ? new Mp4Muxer({
        target: mp4Target,
        video: { codec: 'avc', width, height },
        ...(audioTrack
          ? {
              audio: { codec: 'aac', numberOfChannels: audioTrack.numberOfChannels, sampleRate: audioTrack.sampleRate },
            }
          : {}),
        fastStart: 'in-memory',
        firstTimestampBehavior: 'offset',
      })
    : null

  const webmMuxer = webmTarget
    ? new WebmMuxer({
        target: webmTarget,
        video: {
          codec: codec.startsWith('vp09') ? 'V_VP9' : 'V_VP8',
          width,
          height,
          // webm-muxer@5.1.4 does not write Matroska BlockAdditions alpha side data and WebCodecs
          // VideoEncoder defaults to `alpha: 'discard'`; keep AlphaMode off so players do not treat
          // an opaque VP9/VP8 stream as broken alpha.
          alpha: false,
        },
        ...(audioTrack
          ? {
              audio: {
                codec: 'A_OPUS',
                numberOfChannels: audioTrack.numberOfChannels,
                sampleRate: audioTrack.sampleRate,
              },
            }
          : {}),
        firstTimestampBehavior: 'offset',
      })
    : null

  let encodeError: Error | null = null
  const encoder = new wc.VideoEncoder({
    output: (chunk, meta) => {
      try {
        if (mp4Muxer) mp4Muxer.addVideoChunk(chunk as never, meta as never)
        else if (webmMuxer) webmMuxer.addVideoChunk(chunk as never, meta as never)
      } catch (err) {
        encodeError = err instanceof Error ? err : new Error(String(err))
      }
    },
    error: (err) => {
      encodeError = err
    },
  })

  const frameDurationUs = Math.round(1_000_000 / fps)
  const keyframeInterval = Math.max(1, fps * 2)

  try {
    encoder.configure({
      codec,
      width,
      height,
      bitrate: estimateBitrate(width, height, fps),
      framerate: fps,
      ...(isMp4 ? { avc: { format: 'avc' } } : {}),
    })

    await renderFrameSequence(
      ck,
      design,
      frameId,
      bytes,
      {
        fps,
        duration,
        scale,
        evenDimensions: isMp4,
        ...(isMp4 ? { backgroundColor: [1, 1, 1, 1] as [number, number, number, number] } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
        ...(options.videoFramesAt ? { videoFramesAt: options.videoFramesAt } : {}),
      },
      async ({ index, totalFrames, width: fw, height: fh, pixels }) => {
        if (encodeError) throw encodeError
        while (encoder.encodeQueueSize > MAX_ENCODE_QUEUE) {
          if (options.signal?.aborted) throw new Error('export cancelled')
          if (encodeError) throw encodeError
          await yieldTick()
        }
        const videoFrame = new wc.VideoFrame(pixels, {
          format: 'RGBA',
          codedWidth: fw,
          codedHeight: fh,
          timestamp: index * frameDurationUs,
          duration: frameDurationUs,
        })
        try {
          encoder.encode(videoFrame, { keyFrame: index % keyframeInterval === 0 })
        } finally {
          videoFrame.close()
        }
        options.onProgress?.(index + 1, totalFrames)
        if (index % 4 === 3) await yieldMacrotask()
      },
      cache,
    )

    if (encodeError) throw encodeError
    await encoder.flush()
    if (encodeError) throw encodeError

    if (audioTrack) {
      await audioTrack.encodeInto(
        isMp4 ? 'aac' : 'opus',
        (chunk, meta) => {
          if (mp4Muxer) mp4Muxer.addAudioChunk(chunk as never, meta as never)
          else if (webmMuxer) webmMuxer.addAudioChunk(chunk as never, meta as never)
        },
        options.signal,
      )
    }

    if (mp4Muxer && mp4Target) {
      mp4Muxer.finalize()
      return new Uint8Array(mp4Target.buffer)
    }
    if (webmMuxer && webmTarget) {
      webmMuxer.finalize()
      return new Uint8Array(webmTarget.buffer)
    }
    throw new Error('muxer was not initialized')
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}

/**
 * Exports one or more animated frames as MP4, WebM, or GIF (zipped when multiple frames are
 * requested). Enforces pixel area (`animatedExportFits`) and 60s duration ceilings up front.
 */
export async function exportAnimatedDesign(
  ck: CanvasKit,
  json: unknown,
  input: unknown,
  bytes: ResourceBytes,
  options: AnimatedDesignOptions = {},
  cache?: ResourceCache,
): Promise<ExportedFile> {
  const parsed = parseDesign(json)
  if (!parsed.success) throw new Error(`invalid design:\n${parsed.errors.join('\n')}`)
  const design = parsed.design
  const request = ExportRequest.parse(input)
  if (!isAnimatedExport(request.type)) {
    throw new Error(`"${request.type}" is not an animated export format`)
  }
  const type = request.type as 'mp4' | 'webm' | 'gif'
  const missing = request.frameIds.find((frameId) => !Object.hasOwn(design.frames, frameId))
  if (missing !== undefined) throw new Error(`no frame "${missing}"`)

  const { scale } = request
  const tooBig = request.frameIds.filter((frameId) => !animatedExportFits(design.frames[frameId] as Frame, scale))
  if (tooBig.length > 0) {
    throw new Error(
      `too big for ${type.toUpperCase()} export at ${scale}x (max 4K): ${tooBig
        .map((id) => `"${design.frames[id]?.name}"`)
        .join(', ')}`,
    )
  }

  // Compute total frame count across all requested frames for smooth unified progress reporting.
  const frameTotals = request.frameIds.map((frameId) => {
    const tl = resolveFrameTimeline(design.frames[frameId]?.timeline)
    const rawFps = request.fps ?? tl.fps
    const fps = type === 'gif' ? Math.min(MAX_GIF_FPS, Math.max(1, rawFps)) : rawFps
    const dur = Math.min(MAX_ANIMATED_DURATION, request.duration ?? tl.duration)
    return Math.max(1, Math.round(dur * fps))
  })
  const grandTotal = frameTotals.reduce((a, b) => a + b, 0)
  let completedOffset = 0

  const suffix = scale !== 1 ? `@${scale}x.${type}` : `.${type}`
  const taken = new Set<string>()
  const numbered = new Map<string, Map<string, NumberedName>>()
  const files: ExportedFile[] = []

  for (const [idx, frameId] of request.frameIds.entries()) {
    if (options.signal?.aborted) throw new Error('export cancelled')
    const frame = design.frames[frameId] as Frame
    const page = design.pages[frame.pageId] as Page
    let names = numbered.get(frame.pageId)
    if (!names) numbered.set(frame.pageId, (names = numberedFrameNames(design, frame.pageId)))

    const tl = resolveFrameTimeline(frame.timeline)
    const duration = Math.min(MAX_ANIMATED_DURATION, request.duration ?? tl.duration)
    const audioTrack = options.audioTrackFor
      ? await options.audioTrackFor(frameId, duration)
      : type !== 'gif' && (options.decodedAudio || options.mediaBytes)
        ? buildFrameAudioHook(design, frameId, duration, options.decodedAudio, options.mediaBytes)
        : undefined
    const videoProvider =
      !options.videoFramesFor && options.mediaBytes
        ? createVideoFrameProvider(ck, design, frameId, options.mediaBytes)
        : undefined
    const videoFramesAt = options.videoFramesFor?.(frameId) ?? videoProvider?.videoFramesAt
    const offset = completedOffset
    const perFrameOpts: AnimatedExportOptions = {
      scale,
      ...(request.fps !== undefined ? { fps: request.fps } : {}),
      ...(request.duration !== undefined ? { duration: request.duration } : {}),
      ...(request.loop !== undefined ? { loop: request.loop } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(videoFramesAt ? { videoFramesAt } : {}),
      ...(audioTrack ? { audioTrack } : {}),
      onProgress: (done) => options.onProgress?.(offset + done, grandTotal),
    }

    let outBytes: Uint8Array
    try {
      outBytes =
        type === 'gif'
          ? await exportGif(ck, design, frameId, bytes, perFrameOpts, cache)
          : await exportVideo(ck, design, frameId, type, bytes, perFrameOpts, cache)
    } finally {
      videoProvider?.close()
    }

    completedOffset += frameTotals[idx] ?? 0

    const base = fileName(request.name, {
      design: design.meta.name,
      page: page.name,
      frame: names.get(frameId)?.name ?? frame.name,
    })
    let name = `${base}${suffix}`
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}${suffix}`
    taken.add(name.toLowerCase())
    files.push({ name, type: ANIMATED_MIME[type], bytes: outBytes })
  }

  const [only] = files
  if (files.length === 1 && only) return only
  return {
    name: `${safeFileName(design.meta.name)}.zip`,
    type: ANIMATED_MIME.zip,
    bytes: zip(files.map((f) => ({ path: f.name, bytes: f.bytes }))),
  }
}

function writeGifFrame(
  gif: ReturnType<typeof gifenc.GIFEncoder>,
  frame: PendingGifFrame,
  loop: boolean,
  clearAfter: boolean,
): void {
  gif.writeFrame(frame.indexed, frame.width, frame.height, {
    palette: frame.palette,
    delay: frame.delayMs,
    dispose: clearAfter ? 2 : 0,
    ...(frame.index === 0 ? { repeat: loop ? 0 : -1 } : {}),
    ...(frame.transparentIndex >= 0 ? { transparent: true, transparentIndex: frame.transparentIndex } : {}),
  })
}

function hasTransparency(pixels: Uint8Array): boolean {
  for (let i = 3; i < pixels.length; i += 4) {
    if ((pixels[i] ?? 255) < GIF_ALPHA_THRESHOLD) return true
  }
  return false
}

function findTransparentIndex(palette: number[][]): number {
  for (let i = 0; i < palette.length; i++) {
    const entry = palette[i]
    if (entry && entry.length >= 4 && (entry[3] ?? 255) === 0) return i
  }
  return -1
}

function yieldTick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 4))
}

function yieldMacrotask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}
