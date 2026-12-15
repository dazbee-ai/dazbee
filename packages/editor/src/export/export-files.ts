// Exporting the design as this tab holds it as files, and Copy as PNG's picture, drawn in the
// export worker so the stage stays responsive.
import type { Session } from '@dazbee/doc'
import { collectFrameAudioSources, type ExportedFile, type StereoPcm, type SupportedVideoFormats } from '@dazbee/export'
import {
  type Design,
  type ExportBatchRequestInput,
  ExportRequest,
  type ExportRequestInput,
  imageAssetIds,
  isAnimatedExport,
  mediaAssetIds,
  resolveFrameTimeline,
} from '@dazbee/schema'

import type { EditorResources } from '../resources.ts'
import type { ExportClient, ExportMediaPayload } from './export-client.ts'
import type { EditorPngCopy, PngChoice } from './png-copy.ts'

export interface ExportFilesDeps {
  session: Pick<Session, 'design'>
  resources: Pick<EditorResources, 'bytesFor' | 'load' | 'loaded' | 'prepareImages'>
  /** Raw byte fetcher for video & audio assets used during animated exports. */
  assetBytes?: ((assetId: string) => Promise<Uint8Array>) | undefined
  /** The export worker's client: exports are drawn in a worker of their own, started at the first one. */
  exporter: Pick<ExportClient, 'run' | 'runBatch' | 'supportedVideoFormats'>
  /** What Copy as PNG takes and draws. */
  pngCopy: Pick<EditorPngCopy, 'chosen' | 'designOf' | 'pngToCopy'>
}

/** What the `Editor`'s `exportFiles` does, and what Copy as PNG draws with. */
export interface EditorExportFiles {
  files(
    request: ExportRequestInput,
    progress?: (done: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<ExportedFile>
  batch(
    request: ExportBatchRequestInput,
    progress?: (done: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<ExportedFile>
  supportedVideoFormats(): Promise<SupportedVideoFormats>
  /**
   * Copy as PNG's picture of what is chosen now, read at once, as PNG bytes: once the fonts and the
   * images it needs are here, so it is measured and drawn in them, drawn by the PNG export at its
   * scale on the CPU surface. It gives 'tooBig' when the export takes it at no scale, and null when it
   * draws nothing. Null at once with nothing chosen.
   */
  png(): Promise<Uint8Array | 'tooBig' | null> | null
}

export function editorExportFiles({
  session,
  resources,
  assetBytes,
  exporter,
  pngCopy,
}: ExportFilesDeps): EditorExportFiles {
  async function exportFiles(
    request: ExportRequestInput,
    progress?: (done: number, total: number) => void,
    signal?: AbortSignal,
  ) {
    // A family picked or an image placed a moment ago is drawn as itself, never the fallback or a gap.
    resources.load(session.design(), request.frameIds)
    await resources.loaded()
    // Drawn with the files of only the faces the design uses, as the API draws it.
    const design = session.design()
    const mediaPayload = await prepareAnimatedMedia(design, request, assetBytes, signal)
    return exporter.run(design, request, resources.bytesFor(design), progress, signal, mediaPayload)
  }

  async function exportBatch(
    request: ExportBatchRequestInput,
    progress?: (done: number, total: number) => void,
    signal?: AbortSignal,
  ) {
    const design = session.design()
    const neededImages = new Set<string>()
    for (const variant of request.variants) {
      for (const frameId of request.frameIds) {
        const vars = variant.frameVariables[frameId]
        for (const id of imageAssetIds(design, [frameId], vars)) neededImages.add(id)
      }
    }
    resources.load(design, request.frameIds)
    if (neededImages.size > 0) await resources.prepareImages([...neededImages])
    await resources.loaded()
    const mediaPayload = await prepareAnimatedMedia(
      design,
      {
        frameIds: request.frameIds,
        type: request.type,
        ...(request.duration !== undefined ? { duration: request.duration } : {}),
      },
      assetBytes,
      signal,
    )
    return exporter.runBatch(design, request, resources.bytesFor(design), progress, signal, mediaPayload)
  }

  function png() {
    const choice = pngCopy.chosen()
    return choice && drawPng(choice)
  }
  /** A choice's picture, as `png` says. */
  async function drawPng(choice: PngChoice) {
    const needs = pngCopy.designOf(choice)
    resources.load(needs.design, [needs.frameId])
    await resources.loaded()
    const copy = pngCopy.pngToCopy(choice)
    if (!copy || copy === 'tooBig') return copy
    const { design, frameId, scale } = copy
    const file = await exporter.run(design, { frameIds: [frameId], type: 'png', scale }, resources.bytesFor(design))
    return file.bytes
  }

  return {
    files: exportFiles,
    batch: exportBatch,
    supportedVideoFormats: () => exporter.supportedVideoFormats(),
    png,
  }
}

/** Fetches raw video/audio bytes and decodes audible tracks on the main thread (where AudioContext lives). */
async function prepareAnimatedMedia(
  design: Design,
  input: ExportRequestInput,
  assetBytes: ((assetId: string) => Promise<Uint8Array>) | undefined,
  signal?: AbortSignal,
): Promise<ExportMediaPayload | undefined> {
  if (!assetBytes) return undefined
  const parsed = ExportRequest.safeParse(input)
  if (!parsed.success || !isAnimatedExport(parsed.data.type)) return undefined

  const refs = mediaAssetIds(design, parsed.data.frameIds)
  const needed = [...new Set([...refs.videos, ...refs.audio])]
  if (needed.length === 0) return undefined

  const media: Record<string, Uint8Array> = {}
  await Promise.all(
    needed.map(async (assetId) => {
      if (signal?.aborted) return
      try {
        media[assetId] = await assetBytes(assetId)
      } catch {
        // Leave missing so renderer falls back cleanly to poster/silence.
      }
    }),
  )
  if (signal?.aborted) throw new Error('export cancelled')
  if (Object.keys(media).length === 0) return undefined

  let decodedAudio: Record<string, StereoPcm> | undefined
  if (parsed.data.type !== 'gif' && typeof AudioContext !== 'undefined') {
    const audibleIds = new Set<string>()
    for (const frameId of parsed.data.frameIds) {
      const frame = design.frames[frameId]
      if (!frame) continue
      const dur = parsed.data.duration ?? resolveFrameTimeline(frame.timeline).duration
      for (const src of collectFrameAudioSources(design, frameId, dur)) {
        if (media[src.assetId]) audibleIds.add(src.assetId)
      }
    }
    if (audibleIds.size > 0) {
      decodedAudio = await decodeAudibleAssets(audibleIds, media, signal)
    }
  }

  return {
    media,
    ...(decodedAudio && Object.keys(decodedAudio).length > 0 ? { decodedAudio } : {}),
  }
}

async function decodeAudibleAssets(
  ids: ReadonlySet<string>,
  media: Readonly<Record<string, Uint8Array>>,
  signal?: AbortSignal,
): Promise<Record<string, StereoPcm>> {
  const out: Record<string, StereoPcm> = {}
  const ctx = new AudioContext()
  try {
    for (const id of ids) {
      if (signal?.aborted) break
      const raw = media[id]
      if (!raw) continue
      try {
        const copy = raw.slice().buffer
        const buffer = await ctx.decodeAudioData(copy)
        const left = new Float32Array(buffer.getChannelData(0))
        const right = buffer.numberOfChannels > 1 ? new Float32Array(buffer.getChannelData(1)) : new Float32Array(left)
        out[id] = { sampleRate: buffer.sampleRate, left, right }
      } catch {
        // Video with no audio stream or unsupported codec: skip silently.
      }
    }
  } finally {
    await ctx.close().catch(() => {})
  }
  return out
}
