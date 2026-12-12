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
  readonly timestamp: number
  copyTo?(destination: ArrayBufferView, options?: { format?: string }): Promise<unknown>
  close(): void
}

interface VideoDecoderLike {
  readonly state: string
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
  pendingFrames: DecodedVideoFrameLike[]
  canvas?: OffscreenCanvasLike | undefined
  ctx?: OffscreenCtx2dLike | undefined
  image: Image | null
  error: Error | null
}

/**
 * Pure media-time computation for a video fill at `timelineSec` on a frame of length `frameDuration`.
 * Returns `null` when the layer is outside its active trim span or past a non-looping clip's end.
 */
export function videoMediaTimeAt(
  paint: VideoPaint,
  motion: LayerMotion | undefined,
  frameDuration: number,
  timelineSec: number,
  mediaDurationSec?: number,
): number | null {
  const trimStart = motion?.trimStart ?? 0
  const trimEnd = motion?.trimEnd ?? frameDuration
  if (timelineSec < trimStart - 1e-4 || timelineSec > trimEnd + 1e-4) return null

  const sourceStart = Math.max(0, paint.sourceStart ?? 0)
  const rawEnd = paint.sourceEnd ?? mediaDurationSec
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
  const specs = collectVideoLayers(design, frameId)
  if (specs.length === 0) return undefined

  const tracks = new Map<string, DecodedTrackState>()
  for (const spec of specs) {
    if (tracks.has(spec.assetId)) continue
    const bytes = mediaBytes[spec.assetId]
    if (!bytes) continue
    const demux = demuxMp4Video(bytes)
    if (!demux || demux.samples.length === 0) continue

    const state: DecodedTrackState = {
      assetId: spec.assetId,
      bytes,
      demux,
      decoder: null as unknown as VideoDecoderLike,
      nextDecodeIndex: 0,
      lastSampleIndex: -1,
      needsKey: true,
      pendingFrames: [],
      image: null,
      error: null,
    }
    state.decoder = new DecoderClass({
      output: (videoFrame) => {
        state.pendingFrames.push(videoFrame)
      },
      error: (err) => {
        state.error = err
      },
    })
    state.decoder.configure({
      codec: demux.codec,
      codedWidth: demux.codedWidth,
      codedHeight: demux.codedHeight,
      ...(demux.description ? { description: demux.description } : {}),
    })
    tracks.set(spec.assetId, state)
  }

  if (tracks.size === 0) return undefined

  async function videoFramesAt(timeSec: number): Promise<ReadonlyMap<string, Image> | undefined> {
    const out = new Map<string, Image>()
    for (const spec of specs) {
      const track = tracks.get(spec.assetId)
      if (!track || track.error) continue
      const mediaSec = videoMediaTimeAt(spec.paint, spec.motion, frameDuration, timeSec, track.demux.durationSec)
      if (mediaSec === null) continue
      const img = await decodeFrameAt(ck, track, ChunkClass, mediaSec)
      if (img) out.set(spec.assetId, img)
    }
    return out.size > 0 ? out : undefined
  }

  function close() {
    for (const track of tracks.values()) {
      for (const f of track.pendingFrames) f.close()
      track.pendingFrames.length = 0
      track.image?.delete()
      track.image = null
      try {
        if (track.decoder.state !== 'closed') track.decoder.close()
      } catch {
        // Ignore already-closed decoder.
      }
    }
    tracks.clear()
  }

  return { videoFramesAt, close }
}

function collectVideoLayers(design: Design, frameId: string): VideoLayerSpec[] {
  const out: VideoLayerSpec[] = []
  const frame = design.frames[frameId]
  if (frame) {
    for (let i = frame.fills.length - 1; i >= 0; i -= 1) {
      const fill = frame.fills[i]
      if (fill?.type === 'video' && fill.visible !== false) {
        out.push({ assetId: fill.assetId, paint: fill })
        break
      }
    }
  }
  for (const [id, node] of Object.entries(design.nodes)) {
    if (frameIdOf(design, id) !== frameId) continue
    if (node.props.visible === false) continue
    const fills = (node.props as { fills?: readonly { type?: string; visible?: boolean }[] }).fills
    if (!fills) continue
    for (let i = fills.length - 1; i >= 0; i -= 1) {
      const fill = fills[i]
      if (fill?.type === 'video' && fill.visible !== false) {
        out.push({ assetId: (fill as VideoPaint).assetId, paint: fill as VideoPaint, motion: node.props.motion })
        break
      }
    }
  }
  return out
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

  // Rewind to the nearest preceding keyframe when seeking backward OR after flush() (WebCodecs spec).
  if (targetIdx < track.nextDecodeIndex || track.needsKey) {
    for (const f of track.pendingFrames) f.close()
    track.pendingFrames.length = 0
    if (!track.needsKey) {
      track.decoder.reset()
      track.decoder.configure({
        codec: track.demux.codec,
        codedWidth: track.demux.codedWidth,
        codedHeight: track.demux.codedHeight,
        ...(track.demux.description ? { description: track.demux.description } : {}),
      })
    }
    track.nextDecodeIndex = keyframeAtOrBefore(track.demux.samples, targetIdx)
    track.needsKey = false
  }

  for (let i = track.nextDecodeIndex; i <= targetIdx; i += 1) {
    const sample = track.demux.samples[i]
    if (!sample) continue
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
  await track.decoder.flush()
  track.needsKey = true

  if (track.error || track.pendingFrames.length === 0) return track.image

  // Pick the frame closest to targetUs and close every decoded VideoFrame immediately.
  let chosen = track.pendingFrames[track.pendingFrames.length - 1]
  if (!chosen) return track.image
  let bestDelta = Math.abs(chosen.timestamp - targetUs)
  for (const frame of track.pendingFrames) {
    const delta = Math.abs(frame.timestamp - targetUs)
    if (delta <= bestDelta) {
      bestDelta = delta
      chosen = frame
    }
  }

  const rgba = await videoFrameToRgba(chosen, track)
  for (const f of track.pendingFrames) f.close()
  track.pendingFrames.length = 0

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
}

async function videoFrameToRgba(
  frame: DecodedVideoFrameLike,
  track: DecodedTrackState,
): Promise<{ width: number; height: number; pixels: Uint8Array } | null> {
  const width = frame.codedWidth
  const height = frame.codedHeight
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

function videoDecoderGlobals(): { VideoDecoder: VideoDecoderCtor; EncodedVideoChunk: EncodedVideoChunkCtor } | null {
  const g = globalThis as unknown as {
    VideoDecoder?: VideoDecoderCtor
    EncodedVideoChunk?: EncodedVideoChunkCtor
  }
  if (!g.VideoDecoder || !g.EncodedVideoChunk) return null
  return { VideoDecoder: g.VideoDecoder, EncodedVideoChunk: g.EncodedVideoChunk }
}
