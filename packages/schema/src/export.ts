import { z } from 'zod'

import { MAX_TIMELINE_DURATION, MIN_TIMELINE_DURATION, TimelineFps } from './animation.ts'
import { framesOf } from './frames.ts'
import { FrameId, Id } from './primitives.ts'
import { TextLook } from './variables.ts'

/** The files an export makes. JPG and MP4 have no transparency, so they are drawn over white. */
export const ExportType = z.enum(['png', 'jpg', 'webp', 'pdf', 'svg', 'mp4', 'webm', 'gif'])
export type ExportType = z.infer<typeof ExportType>
/** The static image types drawn as pixels, which a scale makes denser; PDF and SVG are vectors and ignore it. */
export const RASTER_EXPORT_TYPES = ['png', 'jpg', 'webp'] as const satisfies readonly ExportType[]
/** The animated formats exported frame by frame on the CPU surface (ADR-0005). */
export const ANIMATED_EXPORT_TYPES = ['mp4', 'webm', 'gif'] as const satisfies readonly ExportType[]
export const EXPORT_SCALES = [1, 2, 3] as const
/** The longest side WebP holds, which every raster export keeps to, so a frame exports the same in every type. */
export const MAX_EXPORT_SIDE = 16_383
/** The most pixels a static raster export draws, so a browser tab's export worker never runs out of memory. */
export const MAX_EXPORT_PIXELS = 50_000_000
/** Maximum pixel area per frame for animated CPU exports (~4K: 3840 × 2160 ≈ 8.29M px). */
export const MAX_ANIMATED_EXPORT_PIXELS = 8_300_000
/** Maximum duration in seconds for animated exports. */
export const MAX_ANIMATED_DURATION = MAX_TIMELINE_DURATION

/** The tokens a file name is built from: the design's, the page's and the frame's names. */
export const EXPORT_NAME_TOKENS = ['design', 'page', 'frame'] as const
export type ExportNameToken = (typeof EXPORT_NAME_TOKENS)[number]
/** The name a file takes when the request names none: its frame's. */
export const DEFAULT_EXPORT_NAME = '{frame}'

/** Path separators, the characters some file systems reserve, and control characters. */
// eslint-disable-next-line no-control-regex
const UNSAFE_IN_NAMES = /[/\\:*?"<>|\u0000-\u001f]/g

/** How many pixels of the file to one of the frame, each way. */
export const ExportScale = z.literal(EXPORT_SCALES)
export type ExportScale = z.infer<typeof ExportScale>

/** Evaluation mode for static snapshot exports taken from an animated frame. */
export const SnapshotMode = z.enum(['edit', 'live'])
export type SnapshotMode = z.infer<typeof SnapshotMode>

/**
 * What to export from a design: some frames, as one file type. The same request runs in the
 * browser's export worker and in Node. More than one file comes as one zip.
 */
export const ExportRequest = z.object({
  frameIds: FrameId.array().min(1),
  type: ExportType,
  /** JPG and WebP quality, 1 to 100; WebP at 100 is lossless. */
  quality: z.number().int().min(1).max(100).default(90),
  /** PNG, JPG, WebP, MP4, WebM and GIF are drawn this many times the frame's size; PDF and SVG ignore it. */
  scale: ExportScale.default(1),
  /** The file name, from `{design}`, `{page}` and `{frame}`; the extension is added. */
  name: z.string().min(1).max(200).default(DEFAULT_EXPORT_NAME),
  /** Optional FPS override for animated exports; omitted uses each frame's timeline fps. */
  fps: TimelineFps.optional(),
  /** Optional duration override (seconds) for animated exports; omitted uses each frame's timeline duration. */
  duration: z.number().min(MIN_TIMELINE_DURATION).max(MAX_ANIMATED_DURATION).optional(),
  /** Optional loop flag for GIF exports; omitted uses each frame's timeline loop flag. */
  loop: z.boolean().optional(),
  /** Timestamp (seconds) for a static snapshot export taken from an animated frame. */
  at: z.number().min(0).max(MAX_ANIMATED_DURATION).optional(),
  /** Whether a static snapshot evaluates settled resting presets ('edit') or exact animated pose ('live'). */
  atMode: SnapshotMode.optional(),
})
export type ExportRequest = z.infer<typeof ExportRequest>
/** A request as a caller writes it, before the defaults are filled in. */
export type ExportRequestInput = z.input<typeof ExportRequest>

/** Archive folder layout when exporting Sizes × Variants as a single `.zip`. */
export const ExportFolderStructure = z.enum(['by-variant', 'by-size', 'flat'])
export type ExportFolderStructure = z.infer<typeof ExportFolderStructure>

/** Filename tokens users can compose in the Batch Export modal (`Design`, `Variant`, `Frame`, `Size`). */
export const BatchNameToken = z.enum(['design', 'variant', 'frame', 'size'])
export type BatchNameToken = z.infer<typeof BatchNameToken>
export const DEFAULT_BATCH_NAME_TOKENS: readonly BatchNameToken[] = ['design', 'variant', 'size']

const BatchVariableValue = z.union([z.string(), z.boolean(), TextLook])
const BatchVariables = z.record(z.string(), BatchVariableValue)

/** One resolved variant row inside a batch export request (per-frame 3-tier cascade already resolved). */
export const ExportBatchVariant = z.object({
  id: Id,
  label: z.string().min(1).max(200),
  /** Resolved Variables map for each selected frameId (Brand Kit + Feed → Design → Frame cascade). */
  frameVariables: z.record(FrameId, BatchVariables),
})
export type ExportBatchVariant = z.infer<typeof ExportBatchVariant>

/**
 * Shared Sizes × Variants batch export contract. Runs in the browser export worker today and is
 * structured to execute identically on a dedicated server-side priority-queue worker later.
 */
export const ExportBatchRequest = z.object({
  frameIds: FrameId.array().min(1),
  variants: ExportBatchVariant.array().min(1),
  type: ExportType,
  quality: z.number().int().min(1).max(100).default(90),
  scale: ExportScale.default(1),
  folderStructure: ExportFolderStructure.default('by-variant'),
  /** Optional ordered filename tokens (`design`, `variant`, `frame`, `size`). */
  nameTokens: BatchNameToken.array().min(1).max(6).optional(),
  fps: TimelineFps.optional(),
  duration: z.number().min(MIN_TIMELINE_DURATION).max(MAX_ANIMATED_DURATION).optional(),
  loop: z.boolean().optional(),
  at: z.number().min(0).max(MAX_ANIMATED_DURATION).optional(),
  atMode: SnapshotMode.optional(),
})
export type ExportBatchRequest = z.infer<typeof ExportBatchRequest>
export type ExportBatchRequestInput = z.input<typeof ExportBatchRequest>

export const isRasterExport = (type: ExportType) => (RASTER_EXPORT_TYPES as readonly ExportType[]).includes(type)

export const isAnimatedExport = (type: ExportType) => (ANIMATED_EXPORT_TYPES as readonly ExportType[]).includes(type)

/**
 * Computes the relative ZIP path for one `(variant, frame)` output under the chosen folder structure:
 * - `by-variant`: `<variant>/<file>.<ext>`
 * - `by-size`: `<frame>/<file>.<ext>`
 * - `flat`: `<file>.<ext>`
 */
export function batchExportPath(
  folderStructure: ExportFolderStructure,
  variantLabel: string,
  frameName: string,
  type: ExportType,
  scale: number,
  options?: {
    designName?: string | undefined
    sizeLabel?: string | undefined
    nameTokens?: readonly BatchNameToken[] | undefined
  },
): string {
  const variant = safeFileName(variantLabel)
  const frame = safeFileName(frameName)
  const suffix = isRasterExport(type) && scale !== 1 ? `@${scale}x.${type}` : `.${type}`
  const customFile = options?.nameTokens?.length
    ? safeFileName(
        options.nameTokens
          .map((token) => {
            switch (token) {
              case 'design':
                return safeFileName(options.designName ?? 'design')
              case 'variant':
                return variant
              case 'frame':
                return frame
              case 'size':
                return safeFileName(options.sizeLabel ?? frame)
            }
          })
          .join('_'),
      )
    : null
  switch (folderStructure) {
    case 'by-variant':
      return `${variant}/${customFile ?? frame}${suffix}`
    case 'by-size':
      return `${frame}/${customFile ?? variant}${suffix}`
    case 'flat':
      return `${customFile ?? `${frame}_${variant}`}${suffix}`
  }
}

/** A frame's width and height in pixels when drawn at `scale`. */
export function exportedSize(frame: { readonly width: number; readonly height: number }, scale: number) {
  return { width: Math.ceil(frame.width * scale), height: Math.ceil(frame.height * scale) }
}

/** Whether a frame drawn at `scale` is within the side and the pixels a raster export may have. */
export function exportFits(frame: { readonly width: number; readonly height: number }, scale: number): boolean {
  const { width, height } = exportedSize(frame, scale)
  return width <= MAX_EXPORT_SIDE && height <= MAX_EXPORT_SIDE && width * height <= MAX_EXPORT_PIXELS
}

/** Whether a frame drawn at `scale` fits within the animated CPU export pixel budget (~4K). */
export function animatedExportFits(frame: { readonly width: number; readonly height: number }, scale: number): boolean {
  const { width, height } = exportedSize(frame, scale)
  return width <= MAX_EXPORT_SIDE && height <= MAX_EXPORT_SIDE && width * height <= MAX_ANIMATED_EXPORT_PIXELS
}

/** The name a frame's file takes, and the number added to it to keep it apart from the others. */
export interface NumberedName {
  /** The frame's own name made safe for files, then the number, if one was added. */
  name: string
  /** The number added after the name, which Export lists after the frame's own; null with none. */
  number: number | null
}

/**
 * The names a page's frames' files take, as Export lists them, by the page's order. Each name is
 * first made safe for files (safeFileName), so names that file alike count as one. A frame whose
 * name no other frame has, in any case, keeps it; so does the first of a repeated name. Each later
 * repeat gets the lowest number from 2 whose name no frame has and no earlier frame was given, so
 * no two are alike.
 */
export function numberedFrameNames<
  F extends { readonly pageId: string; readonly order: string; readonly name: string },
>(design: { readonly frames: Readonly<Record<string, F>> }, pageId: string): Map<string, NumberedName> {
  const frames = framesOf(design, pageId)
  const had = new Set(frames.map(([, frame]) => safeFileName(frame.name).toLowerCase()))
  const given = new Set<string>()
  const free = (name: string) => !had.has(name.toLowerCase()) && !given.has(name.toLowerCase())
  const names = new Map<string, NumberedName>()
  for (const [frameId, frame] of frames) {
    const base = safeFileName(frame.name)
    let numbered: NumberedName = { name: base, number: null }
    if (given.has(base.toLowerCase())) {
      let n = 2
      while (!free(`${base} ${n}`)) n++
      numbered = { name: `${base} ${n}`, number: n }
    }
    given.add(numbered.name.toLowerCase())
    names.set(frameId, numbered)
  }
  return names
}

/**
 * A name safe on every file system: no path separators or reserved characters, no leading dot,
 * never empty. A name it gives comes back the same.
 */
export function safeFileName(part: string) {
  const cleaned = part
    .replace(UNSAFE_IN_NAMES, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|\s+$/g, '')
  return cleaned || 'untitled'
}
