// CPU-only timestamped snapshot and multi-frame sequence rendering for animated exports (ADR-0005, ADR-0027).
import type { CanvasKit, Image } from '@dazbee/canvaskit'
import { parseDesign, resolveFrameTimeline } from '@dazbee/schema'

import { evaluateFrame, type TextSplitCache } from './animation/evaluator.ts'
import type { EvaluationMode } from './animation/pose.ts'
import { drawFrame, drawScene } from './draw/draw.ts'
import { drawVectorFrame, type VectorTarget } from './draw/vector.ts'
import { layerPictures } from './pictures.ts'
import { type ResourceBytes, type ResourceCache, resourceCache, type Resources } from './resources.ts'
import { render } from './scene.ts'
import type { EncodeOptions, Pixels, VectorOptions } from './seam.ts'
import { paragraphCache, textMeasure } from './text/cache.ts'

/** Options for timestamped static snapshot rendering (`renderFrameAt`, `renderEncodedAt`, `renderVectorAt`). */
export interface SnapshotAtOptions {
  timeSec: number
  mode?: EvaluationMode
  scale?: number
  videoFrames?: ReadonlyMap<string, Image>
}

/** Options for multi-frame CPU sequence rendering (`renderFrameSequence`). */
export interface SequenceOptions {
  fps?: number
  duration?: number
  scale?: number
  /** Force even output dimensions (required for H.264 MP4 encoding). */
  evenDimensions?: boolean
  /** Optional opaque background colour `[r, g, b, a]` in `0..1` (e.g. white for MP4). */
  backgroundColor?: [number, number, number, number]
  /** Optional cancellation signal checked before every frame. */
  signal?: AbortSignal
  /** Optional hook supplying decoded video fill frames for `timeSec`. */
  videoFramesAt?: (
    timeSec: number,
  ) => Promise<ReadonlyMap<string, Image> | undefined> | ReadonlyMap<string, Image> | undefined
}

/** One frame emitted by `renderFrameSequence`. */
export interface SequenceFrame {
  index: number
  totalFrames: number
  timeSec: number
  width: number
  height: number
  pixels: Uint8Array
}

/**
 * Renders one frame at timestamp `timeSec` (`'live'` or `'edit'` mode) on the CPU surface,
 * returning unpremultiplied RGBA pixels.
 */
export function renderFrameAt(
  ck: CanvasKit,
  json: unknown,
  frameId: string,
  timeSec: number,
  mode: EvaluationMode,
  bytes: ResourceBytes,
  cache?: ResourceCache,
  scale = 1,
  videoFrames?: ReadonlyMap<string, Image>,
): Pixels {
  return onSurfaceAt(ck, json, frameId, bytes, cache, scale, timeSec, mode, videoFrames, (image, width, height) =>
    readPixels(ck, image, width, height),
  )
}

/** Renders and encodes one frame as PNG or WebP at timestamp `timeSec` on the CPU surface. */
export function renderEncodedAt(
  ck: CanvasKit,
  json: unknown,
  frameId: string,
  bytes: ResourceBytes,
  options: EncodeOptions & SnapshotAtOptions,
  cache?: ResourceCache,
): Uint8Array {
  return onSurfaceAt(
    ck,
    json,
    frameId,
    bytes,
    cache,
    options.scale ?? 1,
    options.timeSec,
    options.mode ?? 'live',
    options.videoFrames,
    (image) => encode(ck, image, options),
  )
}

/** Renders a timestamped PDF or SVG snapshot of an animated frame on the CPU surface. */
export function renderVectorAt(
  ck: CanvasKit,
  json: unknown,
  frameId: string,
  bytes: ResourceBytes,
  target: VectorTarget,
  at: SnapshotAtOptions,
  cache?: ResourceCache,
  options: VectorOptions = {},
): Uint8Array {
  const parsed = parseDesign(json)
  if (!parsed.success) throw new Error(`invalid design:\n${parsed.errors.join('\n')}`)
  const frame = Object.hasOwn(parsed.design.frames, frameId) ? parsed.design.frames[frameId] : undefined
  if (!frame) throw new Error(`no frame "${frameId}"`)
  const owned = cache ?? resourceCache(ck)
  const paragraphs = paragraphCache()
  try {
    const baseResources: Resources = { ...owned.resources(bytes), paragraphs }
    const resources = at.videoFrames ? { ...baseResources, videoFrames: at.videoFrames } : baseResources
    const scene = render(parsed.design, frameId, undefined, textMeasure(ck, resources), bytes.variables)
    const pose = evaluateFrame(scene, frame.timeline, at.timeSec, at.mode ?? 'live')
    if (target === 'pdf') {
      const pdf = new ck.PDFDocument({
        title: options.title ?? '',
        author: '',
        creator: '',
        producer: '',
        lang: options.lang ?? '',
        rasterDPI: 72,
        encodingQuality: 101,
      })
      try {
        const canvas = pdf.beginPage(scene.width, scene.height)
        if (!canvas) throw new Error('CanvasKit could not start a PDF page')
        drawVectorFrame(ck, canvas, scene, resources, 'pdf', at.scale ?? 1, pose)
        pdf.endPage()
        const file = pdf.close()
        if (!file) throw new Error('CanvasKit could not finish the PDF')
        return file
      } finally {
        pdf.delete()
      }
    }
    const svg = new ck.SVGDocument(scene.width, scene.height, ck.SVG_CONVERT_TEXT_TO_PATHS | ck.SVG_NO_PRETTY_XML)
    try {
      const canvas = svg.canvas()
      if (!canvas) throw new Error('CanvasKit could not start an SVG')
      drawVectorFrame(ck, canvas, scene, resources, 'svg', at.scale ?? 1, pose)
      const file = svg.close()
      if (!file) throw new Error('CanvasKit could not finish the SVG')
      return numberClips(file)
    } finally {
      svg.delete()
    }
  } finally {
    paragraphs.delete()
    if (!cache) owned.delete()
  }
}

/**
 * Renders every frame `0 .. totalFrames - 1` of an animated frame on ONE reused CPU CanvasKit
 * surface (disposed once in `finally`), handing each frame's RGBA pixels to `onFrame`.
 */
export async function renderFrameSequence(
  ck: CanvasKit,
  json: unknown,
  frameId: string,
  bytes: ResourceBytes,
  options: SequenceOptions,
  onFrame: (frame: SequenceFrame) => Promise<void> | void,
  cache?: ResourceCache,
): Promise<{ width: number; height: number; fps: number; duration: number; totalFrames: number }> {
  const parsed = parseDesign(json)
  if (!parsed.success) throw new Error(`invalid design:\n${parsed.errors.join('\n')}`)
  const design = parsed.design
  const frame = Object.hasOwn(design.frames, frameId) ? design.frames[frameId] : undefined
  if (!frame) throw new Error(`no frame "${frameId}"`)

  const timeline = resolveFrameTimeline(frame.timeline)
  const fps = options.fps ?? timeline.fps
  if (!Number.isFinite(fps) || fps <= 0) throw new Error(`invalid fps: ${fps}`)
  const duration = options.duration ?? timeline.duration
  if (!Number.isFinite(duration) || duration < 0) throw new Error(`invalid duration: ${duration}`)
  const scale = options.scale ?? 1
  if (!Number.isFinite(scale) || scale <= 0) throw new Error(`invalid scale: ${scale}`)
  const totalFrames = Math.max(1, Math.round(duration * fps))
  let width = Math.ceil(frame.width * scale)
  let height = Math.ceil(frame.height * scale)
  if (options.evenDimensions) {
    width = Math.max(2, width % 2 === 0 ? width : width + 1)
    height = Math.max(2, height % 2 === 0 ? height : height + 1)
  }

  let owned: ResourceCache | null = null
  let surface: ReturnType<CanvasKit['MakeSurface']> = null
  const paragraphs = paragraphCache()
  const layers = layerPictures()
  try {
    owned = cache ?? resourceCache(ck)
    surface = ck.MakeSurface(width, height)
    if (!surface) throw new Error(`CanvasKit could not make a ${width}×${height} CPU surface`)
    const baseResources: Resources = { ...owned.resources(bytes), paragraphs, layers }
    const scene = render(design, frameId, undefined, textMeasure(ck, baseResources), bytes.variables)
    const splits: TextSplitCache = new Map()
    const canvas = surface.getCanvas()
    const bgColor = options.backgroundColor ? ck.Color4f(...options.backgroundColor) : null

    for (let i = 0; i < totalFrames; i++) {
      if (options.signal?.aborted) throw new Error('export cancelled')
      const timeSec = i / fps
      const pose = evaluateFrame(scene, frame.timeline, timeSec, 'live', splits)
      const videoFrames = options.videoFramesAt ? await options.videoFramesAt(timeSec) : undefined
      const resources = videoFrames ? { ...baseResources, videoFrames } : baseResources
      canvas.save()
      try {
        canvas.clear(bgColor ?? ck.TRANSPARENT)
        if (scale !== 1) canvas.scale(scale, scale)
        if (bgColor || options.evenDimensions) drawFrame(ck, canvas, scene, resources, pose)
        else drawScene(ck, canvas, scene, resources, pose)
      } finally {
        canvas.restore()
      }
      surface.flush()
      const image = surface.makeImageSnapshot()
      let pixels: Uint8Array
      try {
        pixels = readPixels(ck, image, width, height).pixels
      } finally {
        image.delete()
      }
      await onFrame({ index: i, totalFrames, timeSec, width, height, pixels })
    }
    return { width, height, fps, duration, totalFrames }
  } finally {
    layers.delete()
    paragraphs.delete()
    surface?.dispose()
    if (!cache) owned?.delete()
  }
}

function onSurfaceAt<T>(
  ck: CanvasKit,
  json: unknown,
  frameId: string,
  bytes: ResourceBytes,
  cache: ResourceCache | undefined,
  scale: number,
  timeSec: number,
  mode: EvaluationMode,
  videoFrames: ReadonlyMap<string, Image> | undefined,
  read: (image: Image, width: number, height: number) => T,
): T {
  const parsed = parseDesign(json)
  if (!parsed.success) throw new Error(`invalid design:\n${parsed.errors.join('\n')}`)
  const frame = Object.hasOwn(parsed.design.frames, frameId) ? parsed.design.frames[frameId] : undefined
  if (!frame) throw new Error(`no frame "${frameId}"`)
  const width = Math.ceil(frame.width * scale)
  const height = Math.ceil(frame.height * scale)
  let owned: ResourceCache | null = null
  let surface: ReturnType<CanvasKit['MakeSurface']> = null
  const paragraphs = paragraphCache()
  try {
    owned = cache ?? resourceCache(ck)
    surface = ck.MakeSurface(width, height)
    if (!surface) throw new Error(`CanvasKit could not make a ${width}×${height} CPU surface`)
    const baseResources: Resources = { ...owned.resources(bytes), paragraphs }
    const resources = videoFrames ? { ...baseResources, videoFrames } : baseResources
    const scene = render(parsed.design, frameId, undefined, textMeasure(ck, resources), bytes.variables)
    const pose = evaluateFrame(scene, frame.timeline, timeSec, mode)
    const canvas = surface.getCanvas()
    canvas.save()
    try {
      if (scale !== 1) canvas.scale(scale, scale)
      drawScene(ck, canvas, scene, resources, pose)
    } finally {
      canvas.restore()
    }
    surface.flush()
    const image = surface.makeImageSnapshot()
    try {
      return read(image, width, height)
    } finally {
      image.delete()
    }
  } finally {
    paragraphs.delete()
    surface?.dispose()
    if (!cache) owned?.delete()
  }
}

function readPixels(ck: CanvasKit, image: Image, width: number, height: number): Pixels {
  const pixels = image.readPixels(0, 0, {
    width,
    height,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  })
  if (!(pixels instanceof Uint8Array)) throw new Error('CanvasKit could not read back the rendered pixels')
  return { width, height, pixels }
}

function encode(ck: CanvasKit, image: Image, { format, quality = 100 }: EncodeOptions): Uint8Array {
  const file = format === 'png' ? image.encodeToBytes() : image.encodeToBytes(ck.ImageFormat.WEBP, quality)
  if (!file) throw new Error(`CanvasKit could not encode the ${format === 'png' ? 'PNG' : 'WebP'}`)
  return file
}

function numberClips(file: Uint8Array): Uint8Array {
  const ids = new Map<string, string>()
  const text = new TextDecoder().decode(file).replace(/\bcl_[0-9a-f]+\b/g, (id) => {
    if (!ids.has(id)) ids.set(id, `cl_${ids.size + 1}`)
    return ids.get(id) as string
  })
  return new TextEncoder().encode(text)
}
