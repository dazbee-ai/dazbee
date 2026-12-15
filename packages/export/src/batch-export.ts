// Runtime-agnostic Sizes × Variants batch exporter: renders every (variant, frame) pair on the CPU
// CanvasKit surface (ADR-0005) using one shared ResourceCache and packs all outputs into one ZIP.
import type { CanvasKit } from '@dazbee/canvaskit'
import type { EvaluationMode, ResourceBytes, ResourceCache } from '@dazbee/renderer'
import {
  animatedExportFits,
  batchExportPath,
  ExportBatchRequest,
  exportFits,
  type Frame,
  isAnimatedExport,
  isRasterExport,
  numberedFrameNames,
  type NumberedName,
  parseDesign,
  resolveFrameTimeline,
  safeFileName,
  type Variables,
} from '@dazbee/schema'

import { buildFrameAudioHook } from './audio-export.ts'
import {
  type ExportedFile,
  exportJpg,
  exportPdf,
  exportPng,
  exportSvg,
  exportWebp,
  type SnapshotTime,
} from './export.ts'
import { createVideoFrameProvider } from './media-decode.ts'
import { type AnimatedDesignOptions, exportGif, exportVideo } from './video-export.ts'
import { zip, type ZipEntry } from './zip.ts'

/**
 * Exports every `(variant, frameId)` pair requested in `input`, reusing `cache` across renders,
 * and packs all files into a single `.zip` using `request.folderStructure`.
 */
export async function exportVariantBatch(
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
  const request = ExportBatchRequest.parse(input)

  const missing = request.frameIds.find((frameId) => !Object.hasOwn(design.frames, frameId))
  if (missing !== undefined) throw new Error(`no frame "${missing}"`)

  const { type, scale, quality, folderStructure, at, atMode, fps, duration, loop } = request
  const animated = isAnimatedExport(type)
  const raster = isRasterExport(type)

  if (animated) {
    const tooBig = request.frameIds.filter((frameId) => !animatedExportFits(design.frames[frameId] as Frame, scale))
    if (tooBig.length > 0) {
      throw new Error(
        `too big for ${type.toUpperCase()} export at ${scale}x: ${tooBig.map((id) => `"${design.frames[id]?.name}"`).join(', ')}`,
      )
    }
  } else if (raster) {
    const tooBig = request.frameIds.filter((frameId) => !exportFits(design.frames[frameId] as Frame, scale))
    if (tooBig.length > 0) {
      throw new Error(
        `too big to export at ${scale}x: ${tooBig.map((id) => `"${design.frames[id]?.name}"`).join(', ')}`,
      )
    }
  }

  const numbered = new Map<string, Map<string, NumberedName>>()
  const frameNameFor = (frameId: string): string => {
    const frame = design.frames[frameId] as Frame
    let names = numbered.get(frame.pageId)
    if (!names) {
      names = numberedFrameNames(design, frame.pageId)
      numbered.set(frame.pageId, names)
    }
    return names.get(frameId)?.name ?? frame.name
  }

  const snapshot: SnapshotTime | undefined =
    at !== undefined ? { timeSec: at, mode: (atMode ?? 'live') as EvaluationMode } : undefined
  const total = request.variants.length * request.frameIds.length
  const entries: ZipEntry[] = []
  const taken = new Set<string>()
  let done = 0

  for (const variant of request.variants) {
    for (const frameId of request.frameIds) {
      if (options.signal?.aborted) throw new Error('export cancelled')
      const resolvedVars: Variables = {
        ...(bytes.variables ?? {}),
        ...(variant.frameVariables[frameId] ?? {}),
      }
      const frameBytes: ResourceBytes = {
        ...bytes,
        variables: resolvedVars,
      }

      let rendered: Uint8Array
      if (animated) {
        const frame = design.frames[frameId] as Frame
        const timeline = resolveFrameTimeline(frame.timeline)
        const frameDuration = duration ?? timeline.duration
        const frameFps = fps ?? timeline.fps
        const frameLoop = loop ?? timeline.loop
        const videoProvider =
          !options.videoFramesFor && options.mediaBytes
            ? createVideoFrameProvider(ck, design, frameId, options.mediaBytes)
            : undefined
        const videoFramesAt = options.videoFramesFor?.(frameId) ?? videoProvider?.videoFramesAt
        const audioTrack =
          type !== 'gif'
            ? ((await options.audioTrackFor?.(frameId, frameDuration)) ??
              (options.decodedAudio || options.mediaBytes
                ? buildFrameAudioHook(design, frameId, frameDuration, options.decodedAudio, options.mediaBytes)
                : undefined))
            : undefined
        try {
          const animOpts = {
            fps: frameFps,
            duration: frameDuration,
            scale,
            loop: frameLoop,
            ...(options.signal ? { signal: options.signal } : {}),
            ...(videoFramesAt ? { videoFramesAt } : {}),
            ...(audioTrack ? { audioTrack } : {}),
          }
          rendered =
            type === 'gif'
              ? await exportGif(ck, design, frameId, frameBytes, animOpts, cache)
              : await exportVideo(ck, design, frameId, type as 'mp4' | 'webm', frameBytes, animOpts, cache)
        } finally {
          videoProvider?.close()
        }
      } else {
        const staticType = type as 'png' | 'jpg' | 'webp' | 'pdf' | 'svg'
        rendered = {
          png: () => exportPng(ck, design, frameId, frameBytes, cache, scale, snapshot),
          jpg: () => exportJpg(ck, design, frameId, frameBytes, quality, cache, scale, snapshot),
          webp: () => exportWebp(ck, design, frameId, frameBytes, quality, cache, scale, snapshot),
          pdf: () => exportPdf(ck, design, frameId, frameBytes, cache, snapshot),
          svg: () => exportSvg(ck, design, frameId, frameBytes, cache, snapshot),
        }[staticType]()
      }

      const frame = design.frames[frameId] as Frame
      const rawPath = batchExportPath(folderStructure, variant.label, frameNameFor(frameId), type, scale, {
        designName: design.meta.name,
        sizeLabel: `${frame.width}x${frame.height}`,
        nameTokens: request.nameTokens,
      })
      const uniquePath = deduplicatePath(rawPath, taken)
      entries.push({ path: uniquePath, bytes: rendered })
      done += 1
      options.onProgress?.(done, total)
    }
  }

  return {
    name: `${safeFileName(design.meta.name)}-variants.zip`,
    type: 'application/zip',
    bytes: zip(entries),
  }
}

function deduplicatePath(rawPath: string, taken: Set<string>): string {
  if (!taken.has(rawPath.toLowerCase())) {
    taken.add(rawPath.toLowerCase())
    return rawPath
  }
  const dot = rawPath.lastIndexOf('.')
  const stem = dot > 0 ? rawPath.slice(0, dot) : rawPath
  const ext = dot > 0 ? rawPath.slice(dot) : ''
  let n = 2
  let candidate = `${stem} ${n}${ext}`
  while (taken.has(candidate.toLowerCase())) {
    n += 1
    candidate = `${stem} ${n}${ext}`
  }
  taken.add(candidate.toLowerCase())
  return candidate
}
