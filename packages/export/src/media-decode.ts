// CPU-accurate video frame extraction for animated exports (ADR-0005, ADR-0027).
// Uses MP4 ISO-BMFF demuxing + WebCodecs VideoDecoder + 2D CPU OffscreenCanvas (never WebGL)
// to produce timestamped CanvasKit Image frames for `renderFrameSequence`.
import type { CanvasKit, Image } from '@dazbee/canvaskit'
import { type Design, frameIdOf, type LayerMotion, resolveFrameTimeline, type VideoPaint } from '@dazbee/schema'

import { type DemuxedMp4Video, demuxMp4Video, keyframeAtOrBefore, sampleIndexForTime } from './mp4-demux.ts'

export interface ExportVideoFrameProvider {
  /** Decodes and returns a map of active `assetId -> CanvasKit.Image` at `timeSec`. */
  videoFramesAt(timeSec: number): Promise<ReadonlyMap<string, Image> | undefined>
  /** Closes every VideoDecoder and deletes every cached CanvasKit Image. */
  close(): void
}

interface DecodedVideoFrameLike {
  readonly codedWidth: number
  readonly codedHeight: number
  readonly displayWidth?: number
  readonly displayHeight?: number
  readonly timestamp: number
  copyTo?(destination: ArrayBufferView, options?: { format?: string }): Promise<unknown>
  close(): void
}

interface VideoDecoderLike {
  readonly state: string
  readonly decodeQueueSize?: number
  configure(config: { codec: string; codedWidth?: number; codedHeight?: number; description?: Uint8Array }): void
  decode(chunk: unknown): void
  flush(): Promise<void>
  reset(): void
  close(): void
}

interface VideoDecoderCtor {
  new (init: { output: (frame: DecodedVideoFrameLike) => void; error: (err: Error) => void }): VideoDecoderLike
}

interface EncodedVideoChunkCtor {
  new (init: { type: 'key' | 'delta'; timestamp: number; duration?: number; data: Uint8Array }): unknown
}

interface OffscreenCtx2dLike {
  drawImage(image: unknown, dx: number, dy: number, dw: number, dh: number): void
  getImageData(sx: number, sy: number, sw: number, sh: number): { data: Uint8ClampedArray }
}

interface OffscreenCanvasLike {
  width: number
  height: number
  getContext(type: '2d', opts?: { willReadFrequently?: boolean }): OffscreenCtx2dLike | null
}

interface OffscreenCanvasCtor {
  new (width: number, height: number): OffscreenCanvasLike
}

interface VideoLayerSpec {
  slotKey: string
  assetId: string
  paint: VideoPaint
  motion?: LayerMotion | undefined
}

interface DecodedTrackState {
  assetId: string
  bytes: Uint8Array
  demux: DemuxedMp4Video
  decoder: VideoDecoderLike
  nextDecodeIndex: number
  lastSampleIndex: number
  /** True after configure(), reset(), or flush(): WebCodecs requires the next chunk to be a keyframe. */
  needsKey: boolean
  /** Target presentation timestamp (µs) for the in-flight decodeFrameAt() request. */
  targetPtsUs: number
  /** Single retained best-matching decoded VideoFrame (all others closed immediately inside output). */
  bestFrame: DecodedVideoFrameLike | null
  /** Wake callback triggered when output delivers the target frame or when an async error fires. */
  waiter: (() => void) | null
  closed: boolean
  canvas?: OffscreenCanvasLike | undefined
  ctx?: OffscreenCtx2dLike | undefined
  image: Image | null
  error: Error | null
}

/** Max queued chunks fed to VideoDecoder before yielding so output callbacks drain and close frames. */
const MAX_DECODE_QUEUE = 6
/** Brief settle window (ms) after decodeQueueSize reaches 0 before falling back to flush() for B-frame reorder. */
const DECODE_SETTLE_MS = 15
/** Safety cap (ms) waiting for an async streaming decoder before falling back to flush(). */
const DECODE_WAIT_CAP_MS = 5000

/**
 * Pure media-time computation for a video fill at `timelineSec` on a frame of length `frameDuration`.
 * Returns `null` when the layer is outside its active trim span; non-looping clips clamp to their end timestamp.
 */
export function videoMediaTimeAt(
  paint: VideoPaint,
  motion: LayerMotion | undefined,
  frameDuration: number,
  timelineSec: number,
  mediaDurationSec?: number,
): number | null {
  const activeMotion = motion && !motion.disabled ? motion : undefined
  const trimStart = activeMotion?.trimStart ?? 0
  const trimEnd = activeMotion?.trimEnd ?? frameDuration
  if (timelineSec < trimStart - 1e-4 || timelineSec > trimEnd + 1e-4) return null

  const rawStart = Math.max(0, paint.sourceStart ?? 0)
  const sourceStart = mediaDurationSec !== undefined ? Math.min(mediaDurationSec, rawStart) : rawStart
  const rawEnd =
    paint.sourceEnd !== undefined
      ? mediaDurationSec !== undefined
        ? Math.min(mediaDurationSec, paint.sourceEnd)
        : paint.sourceEnd
      : mediaDurationSec
  const rate = Math.max(0.25, Math.min(4, paint.playbackRate ?? 1))
  const elapsed = Math.max(0, timelineSec - trimStart) * rate

  if (rawEnd !== undefined && rawEnd > sourceStart) {
    const clipLen = rawEnd - sourceStart
    if (paint.loop !== false) {
      return sourceStart + (elapsed % clipLen)
    }
    if (elapsed >= clipLen) return rawEnd
    return sourceStart + elapsed
  }
  if (mediaDurationSec !== undefined) return Math.min(mediaDurationSec, sourceStart + elapsed)
  return sourceStart + elapsed
}

/**
 * Creates a CPU-only video frame provider for `frameId`. Gracefully returns `undefined` when the
 * frame has no video fills, has no media bytes, or when WebCodecs `VideoDecoder` is unavailable.
 */
export function createVideoFrameProvider(
  ck: CanvasKit,
  design: Design,
  frameId: string,
  mediaBytes?: Readonly<Record<string, Uint8Array>>,
): ExportVideoFrameProvider | undefined {
  if (!mediaBytes) return undefined
  const globals = videoDecoderGlobals()
  if (!globals) return undefined
  const { VideoDecoder: DecoderClass, EncodedVideoChunk: ChunkClass } = globals

  const frame = design.frames[frameId]
  if (!frame) return undefined
  const frameDuration = resolveFrameTimeline(frame.timeline).duration
  const specs = collectVideoLayers(design, frameId, frameDuration)
  if (specs.length === 0) return undefined

  const tracks = openVideoTracks(specs, mediaBytes, DecoderClass)
  if (tracks.size === 0) return undefined

  async function videoFramesAt(timeSec: number): Promise<ReadonlyMap<string, Image> | undefined> {
    // Renderer currently looks up decoded video frames by `fill.assetId` (`Resources.videoFrames`).
    // Distinctly trimmed layers sharing an `assetId` own separate decoder slots so non-overlapping
    // cuts never thrash/reset each other or delete another slot's CanvasKit Image.
    const out = new Map<string, Image>()
    for (const spec of specs) {
      const track = tracks.get(spec.slotKey)
      if (!track || track.error) continue
      const mediaSec = videoMediaTimeAt(spec.paint, spec.motion, frameDuration, timeSec, track.demux.durationSec)
      if (mediaSec === null) continue
      const img = await decodeFrameAt(ck, track, ChunkClass, mediaSec)
      if (img) out.set(spec.assetId, img)
    }
    return out.size > 0 ? out : undefined
  }

  function close() {
    closeTracks(tracks)
  }

  return { videoFramesAt, close }
}

function openVideoTracks(
  specs: readonly VideoLayerSpec[],
  mediaBytes: Readonly<Record<string, Uint8Array>>,
  DecoderClass: VideoDecoderCtor,
): Map<string, DecodedTrackState> {
  const tracks = new Map<string, DecodedTrackState>()
  const demuxCache = new Map<string, DemuxedMp4Video | null>()

  try {
    for (const spec of specs) {
      if (tracks.has(spec.slotKey)) continue
      const bytes = mediaBytes[spec.assetId]
      if (!bytes) continue

      let demux = demuxCache.get(spec.assetId)
      if (demux === undefined) {
        demux = demuxMp4Video(bytes)
        demuxCache.set(spec.assetId, demux)
      }
      if (!demux || demux.samples.length === 0) continue

      const state: DecodedTrackState = {
        assetId: spec.assetId,
        bytes,
        demux,
        decoder: null as unknown as VideoDecoderLike,
        nextDecodeIndex: 0,
        lastSampleIndex: -1,
        needsKey: true,
        targetPtsUs: 0,
        bestFrame: null,
        waiter: null,
        closed: false,
        image: null,
        error: null,
      }
      state.decoder = new DecoderClass({
        output: (videoFrame) => {
          if (state.closed || state.error) {
            videoFrame.close()
            return
          }
          const nextDelta = Math.abs(videoFrame.timestamp - state.targetPtsUs)
          if (!state.bestFrame) {
            state.bestFrame = videoFrame
          } else {
            const prevDelta = Math.abs(state.bestFrame.timestamp - state.targetPtsUs)
            if (nextDelta <= prevDelta) {
              state.bestFrame.close()
              state.bestFrame = videoFrame
            } else {
              videoFrame.close()
            }
          }
          if (videoFrame.timestamp >= state.targetPtsUs - 1) {
            const wake = state.waiter
            state.waiter = null
            wake?.()
          }
        },
        error: (err) => {
          state.error = err
          closeBestFrame(state)
          const wake = state.waiter
          state.waiter = null
          wake?.()
        },
      })
      try {
        state.decoder.configure({
          codec: demux.codec,
          codedWidth: demux.codedWidth,
          codedHeight: demux.codedHeight,
          ...(demux.description ? { description: demux.description } : {}),
        })
      } catch (err) {
        closeDecoderSafe(state.decoder)
        throw err
      }
      tracks.set(spec.slotKey, state)
    }
  } catch (err) {
    closeTracks(tracks)
    throw err
  }
  return tracks
}

function collectVideoLayers(design: Design, frameId: string, frameDuration: number): VideoLayerSpec[] {
  const out: VideoLayerSpec[] = []
  const frame = design.frames[frameId]
  if (frame) {
    for (let i = frame.fills.length - 1; i >= 0; i -= 1) {
      const fill = frame.fills[i]
      if (fill?.type === 'video' && fill.visible !== false) {
        out.push({
          slotKey: trackSlotKey(fill, undefined, frameDuration),
          assetId: fill.assetId,
          paint: fill,
        })
        break
      }
    }
  }
  for (const [id, node] of Object.entries(design.nodes)) {
    if (frameIdOf(design, id) !== frameId) continue
    if (!isNodeVisibleInTree(design, id)) continue
    const fills = (node.props as { fills?: readonly { type?: string; visible?: boolean }[] }).fills
    if (!fills) continue
    for (let i = fills.length - 1; i >= 0; i -= 1) {
      const fill = fills[i]
      if (fill?.type === 'video' && fill.visible !== false) {
        const vp = fill as VideoPaint
        out.push({
          slotKey: trackSlotKey(vp, node.props.motion, frameDuration),
          assetId: vp.assetId,
          paint: vp,
          motion: node.props.motion,
        })
        break
      }
    }
  }
  return out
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

function trackSlotKey(paint: VideoPaint, motion: LayerMotion | undefined, frameDuration: number): string {
  const activeMotion = motion && !motion.disabled ? motion : undefined
  const trimStart = activeMotion?.trimStart ?? 0
  const trimEnd = activeMotion?.trimEnd ?? frameDuration
  const sourceStart = paint.sourceStart ?? 0
  const sourceEnd = paint.sourceEnd ?? ''
  const rate = paint.playbackRate ?? 1
  const loop = paint.loop !== false ? '1' : '0'
  return `${paint.assetId}|${trimStart}|${trimEnd}|${sourceStart}|${sourceEnd}|${rate}|${loop}`
}

async function decodeFrameAt(
  ck: CanvasKit,
  track: DecodedTrackState,
  ChunkCtor: EncodedVideoChunkCtor,
  mediaSec: number,
): Promise<Image | null> {
  const targetUs = Math.max(0, Math.round(mediaSec * 1_000_000))
  const targetIdx = sampleIndexForTime(track.demux.samples, targetUs)
  if (targetIdx < 0) return track.image
  if (targetIdx === track.lastSampleIndex && track.image) return track.image
  const targetSample = track.demux.samples[targetIdx]
  if (!targetSample) return track.image

  const targetPtsUs = targetSample.timestampUs
  track.targetPtsUs = targetPtsUs

  try {
    const kf = keyframeAtOrBefore(track.demux.samples, targetIdx)
    // Rewind to the nearest preceding keyframe on backward seek or after configure()/flush().
    if (targetIdx < track.nextDecodeIndex || track.needsKey) {
      closeBestFrame(track)
      if (!track.needsKey) {
        track.decoder.reset()
        track.decoder.configure({
          codec: track.demux.codec,
          codedWidth: track.demux.codedWidth,
          codedHeight: track.demux.codedHeight,
          ...(track.demux.description ? { description: track.demux.description } : {}),
        })
      }
      track.nextDecodeIndex = kf
      track.needsKey = false
    } else if (kf > track.nextDecodeIndex) {
      // Forward jump past a later keyframe: start directly at the newer GOP without decoding skipped delta frames.
      closeBestFrame(track)
      track.nextDecodeIndex = kf
    }

    for (let i = track.nextDecodeIndex; i <= targetIdx; i += 1) {
      if (track.error) break
      const sample = track.demux.samples[i]
      if (!sample) continue
      if (typeof track.decoder.decodeQueueSize === 'number') {
        while (track.decoder.decodeQueueSize >= MAX_DECODE_QUEUE && !track.error) {
          await waitForOutputOrTick(track, 4)
        }
        if (track.error) break
      }
      const slice = track.bytes.subarray(sample.offset, sample.offset + sample.size)
      track.decoder.decode(
        new ChunkCtor({
          type: sample.isKey ? 'key' : 'delta',
          timestamp: sample.timestampUs,
          duration: sample.durationUs,
          data: slice,
        }),
      )
    }
    track.nextDecodeIndex = targetIdx + 1

    if (!track.error) {
      await waitForTargetFrame(track, targetPtsUs)
      // Only flush when the decoder still buffers the target frame (e.g. B-frame reorder or flush-only decoder).
      if (!track.error && !hasReachedTarget(track, targetPtsUs)) {
        await track.decoder.flush()
        track.needsKey = true
      }
    }

    if (track.error || !track.bestFrame) return track.image

    // Detach chosen frame before async readback so a stray output callback cannot close it underneath us.
    const chosen = track.bestFrame
    track.bestFrame = null
    let rgba: { width: number; height: number; pixels: Uint8Array } | null = null
    try {
      rgba = await videoFrameToRgba(chosen, track)
    } finally {
      chosen.close()
    }

    if (rgba) {
      const nextImage = ck.MakeImage(
        {
          width: rgba.width,
          height: rgba.height,
          colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul,
          colorSpace: ck.ColorSpace.SRGB,
        },
        rgba.pixels,
        rgba.width * 4,
      )
      if (nextImage) {
        track.image?.delete()
        track.image = nextImage
        track.lastSampleIndex = targetIdx
      }
    }
    return track.image
  } finally {
    closeBestFrame(track)
  }
}

async function waitForTargetFrame(track: DecodedTrackState, targetPtsUs: number): Promise<void> {
  if (track.error || hasReachedTarget(track, targetPtsUs)) return
  if (typeof track.decoder.decodeQueueSize !== 'number') {
    await yieldMacrotask()
    return
  }

  const deadline = Date.now() + DECODE_WAIT_CAP_MS
  let drainedAt: number | null = null
  while (!track.error && !hasReachedTarget(track, targetPtsUs) && Date.now() < deadline) {
    const queued = track.decoder.decodeQueueSize
    if (queued === 0) {
      if (drainedAt === null) drainedAt = Date.now()
      else if (Date.now() - drainedAt >= DECODE_SETTLE_MS) break
    } else {
      drainedAt = null
    }
    await waitForOutputOrTick(track, queued === 0 ? DECODE_SETTLE_MS : 4)
  }
}

function hasReachedTarget(track: DecodedTrackState, targetPtsUs: number): boolean {
  return track.bestFrame !== null && track.bestFrame.timestamp >= targetPtsUs - 1
}

function waitForOutputOrTick(track: DecodedTrackState, ms: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(finish, ms)
    track.waiter = finish
    function finish() {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (track.waiter === finish) track.waiter = null
      resolve()
    }
  })
}

async function videoFrameToRgba(
  frame: DecodedVideoFrameLike,
  track: DecodedTrackState,
): Promise<{ width: number; height: number; pixels: Uint8Array } | null> {
  const width = frame.displayWidth || frame.codedWidth
  const height = frame.displayHeight || frame.codedHeight
  if (width <= 0 || height <= 0) return null

  // Preferred universal worker-safe CPU path: 2D OffscreenCanvas (never WebGL, ADR-0005).
  const CanvasCtor = (globalThis as unknown as { OffscreenCanvas?: OffscreenCanvasCtor }).OffscreenCanvas
  if (CanvasCtor) {
    if (!track.canvas || track.canvas.width !== width || track.canvas.height !== height) {
      const created = new CanvasCtor(width, height)
      track.canvas = created
      track.ctx = created.getContext('2d', { willReadFrequently: true }) ?? undefined
    }
    if (track.ctx) {
      track.ctx.drawImage(frame, 0, 0, width, height)
      const imgData = track.ctx.getImageData(0, 0, width, height)
      return {
        width,
        height,
        pixels: new Uint8Array(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength),
      }
    }
  }

  // Fallback for environments without OffscreenCanvas (e.g. Node unit tests with mock VideoFrame).
  if (frame.copyTo) {
    const pixels = new Uint8Array(width * height * 4)
    await frame.copyTo(pixels, { format: 'RGBA' })
    return { width, height, pixels }
  }
  return null
}

function closeBestFrame(track: DecodedTrackState): void {
  if (track.bestFrame) {
    track.bestFrame.close()
    track.bestFrame = null
  }
}

function closeTracks(tracks: Map<string, DecodedTrackState>): void {
  for (const track of tracks.values()) {
    track.closed = true
    closeBestFrame(track)
    track.image?.delete()
    track.image = null
    closeDecoderSafe(track.decoder)
  }
  tracks.clear()
}

function closeDecoderSafe(decoder: VideoDecoderLike): void {
  try {
    if (decoder.state !== 'closed') decoder.close()
  } catch {
    // Ignore already-closed decoder.
  }
}

function videoDecoderGlobals(): { VideoDecoder: VideoDecoderCtor; EncodedVideoChunk: EncodedVideoChunkCtor } | null {
  const g = globalThis as unknown as {
    VideoDecoder?: VideoDecoderCtor
    EncodedVideoChunk?: EncodedVideoChunkCtor
  }
  if (!g.VideoDecoder || !g.EncodedVideoChunk) return null
  return { VideoDecoder: g.VideoDecoder, EncodedVideoChunk: g.EncodedVideoChunk }
}

function yieldMacrotask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}
