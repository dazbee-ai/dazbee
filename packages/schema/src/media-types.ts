// Media MIME types, size limits, and asset kind predicates shared across schema, db, api, and web.
import { z } from 'zod'

/** Server-made ids of workspaces, brands and designs. A design's id names it on the sync URL too. */
export const RecordId = z.string().regex(/^[\w-]{1,64}$/, 'ids are 1–64 letters, digits, _ and -')
export type RecordId = z.infer<typeof RecordId>

export const Sha256 = z.string().regex(/^[0-9a-f]{64}$/, 'a SHA-256 is 64 lowercase hex digits')

/**
 * The image types we accept: PNG, JPEG and WebP, decoded with CanvasKit (ADR-0006: images are
 * fills), and SVG, which is never decoded as an image but placed as layers.
 */
export const ImageType = z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
export type ImageType = z.infer<typeof ImageType>

/** Video container MIME types accepted as video fill assets (ADR-0006, ADR-0027). */
export const VideoType = z.enum(['video/mp4', 'video/webm', 'video/quicktime'])
export type VideoType = z.infer<typeof VideoType>

/** Audio MIME types accepted as frame timeline audio clip assets (ADR-0027). */
export const AudioType = z.enum(['audio/mpeg', 'audio/wav', 'audio/aac', 'audio/mp4', 'audio/ogg'])
export type AudioType = z.infer<typeof AudioType>

/** Every asset MIME type accepted by the brand asset library. */
export const AssetType = z.union([ImageType, VideoType, AudioType])
export type AssetType = z.infer<typeof AssetType>

/** High-level asset media kind stored alongside `content_type`. */
export const MediaKind = z.enum(['image', 'video', 'audio'])
export type MediaKind = z.infer<typeof MediaKind>

/** Largest image original we accept, in bytes (30 MB). */
export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024
/** Largest video or audio original we accept, in bytes (150 MB). */
export const MAX_MEDIA_UPLOAD_BYTES = 150 * 1024 * 1024
/** The longest side of an image we accept, in pixels. */
export const MAX_IMAGE_SIDE = 16_384
/** The most pixels an image we accept has: 100 million, 400 MB decoded. */
export const MAX_IMAGE_PIXELS = 100_000_000
/** Largest SVG file we accept, in bytes: more is more than a logo or an icon needs. */
export const MAX_SVG_BYTES = 5_000_000

const VIDEO_SET: ReadonlySet<string> = new Set(VideoType.options)
const AUDIO_SET: ReadonlySet<string> = new Set(AudioType.options)

export const isVideoType = (contentType: string): contentType is VideoType => VIDEO_SET.has(contentType)
export const isAudioType = (contentType: string): contentType is AudioType => AUDIO_SET.has(contentType)
export const mediaKindOf = (contentType: string): MediaKind =>
  isVideoType(contentType) ? 'video' : isAudioType(contentType) ? 'audio' : 'image'
export const isVectorAsset = (asset: { contentType: string }) => asset.contentType === 'image/svg+xml'
export const isVideoAsset = (asset: { contentType: string; mediaKind?: MediaKind | undefined }) =>
  asset.mediaKind === 'video' || isVideoType(asset.contentType)
export const isAudioAsset = (asset: { contentType: string; mediaKind?: MediaKind | undefined }) =>
  asset.mediaKind === 'audio' || isAudioType(asset.contentType)
export const isMediaAsset = (asset: { contentType: string; mediaKind?: MediaKind | undefined }) =>
  isVideoAsset(asset) || isAudioAsset(asset)

/** The most bytes a file of `type` may have: SVG 5 MB, images 30 MB, video/audio 150 MB. */
export const maxBytesOf = (type: AssetType): number =>
  type === 'image/svg+xml' ? MAX_SVG_BYTES : mediaKindOf(type) !== 'image' ? MAX_MEDIA_UPLOAD_BYTES : MAX_UPLOAD_BYTES

/** Which tier an asset lives in: reusable brand library, campaign project, or isolated loose draft. */
export const AssetScope = z.enum(['brand', 'project', 'draft'])
export type AssetScope = z.infer<typeof AssetScope>

/** Optional ownership target passed when uploading or recording an asset; omitted means brand scope. */
export const AssetOwnerInput = z.object({
  projectId: RecordId.optional(),
  designId: RecordId.optional(),
  boardId: RecordId.optional(),
  folderId: RecordId.optional(),
})
export type AssetOwnerInput = z.infer<typeof AssetOwnerInput>

export const AssetSummary = z.object({
  id: RecordId,
  brandId: RecordId,
  projectId: RecordId.nullable().optional().default(null),
  designId: RecordId.nullable().optional().default(null),
  boardId: RecordId.nullable().optional().default(null),
  folderId: RecordId.nullable().optional().default(null),
  sha256: Sha256,
  contentType: AssetType,
  mediaKind: MediaKind.optional().default('image'),
  durationMs: z.number().int().nonnegative().nullable().optional().default(null),
  posterAssetId: RecordId.nullable().optional().default(null),
  byteSize: z.number().int().positive(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  name: z.string(),
  tags: z.array(z.string()),
  createdAt: z.iso.datetime(),
})
export type AssetSummary = z.infer<typeof AssetSummary>

/** Asks to upload an original; the API answers with the asset when it already has those bytes. */
export const StartUpload = z
  .object({
    sha256: Sha256,
    byteSize: z.number().int().positive().max(MAX_MEDIA_UPLOAD_BYTES),
    contentType: AssetType,
    /** The asset's name, used when the API records it straight away. */
    name: z.string().trim().min(1).max(120).optional(),
    projectId: RecordId.optional(),
    designId: RecordId.optional(),
    boardId: RecordId.optional(),
    folderId: RecordId.optional(),
    /** Optional media dimensions / duration probed client-side (preserved on storage dedupe fast-path). */
    width: z.number().int().nonnegative().max(MAX_IMAGE_SIDE).optional(),
    height: z.number().int().nonnegative().max(MAX_IMAGE_SIDE).optional(),
    durationMs: z.number().int().nonnegative().max(3_600_000).optional(),
    posterAssetId: RecordId.optional(),
  })
  .refine((u) => u.contentType !== 'image/svg+xml' || u.byteSize <= MAX_SVG_BYTES, {
    message: `An SVG file is at most ${MAX_SVG_BYTES / 1_000_000} MB`,
    path: ['byteSize'],
  })
  .refine((u) => mediaKindOf(u.contentType) !== 'image' || u.byteSize <= MAX_UPLOAD_BYTES, {
    message: `An image is at most ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB`,
    path: ['byteSize'],
  })
export type StartUpload = z.infer<typeof StartUpload>

export const UploadTicket = z.union([
  z.object({ asset: AssetSummary, upload: z.null() }),
  /** PUT the bytes to url with these headers, then record the asset with its sha256. */
  z.object({
    asset: z.null(),
    upload: z.object({ url: z.url(), headers: z.record(z.string(), z.string()), expiresAt: z.iso.datetime() }),
  }),
])
export type UploadTicket = z.infer<typeof UploadTicket>

/** What a brand calls an asset (#52). */
export const AssetName = z.string().trim().min(1).max(120)
export type AssetName = z.infer<typeof AssetName>

export const RecordAsset = z.object({
  sha256: Sha256,
  name: AssetName.optional(),
  projectId: RecordId.optional(),
  designId: RecordId.optional(),
  boardId: RecordId.optional(),
  folderId: RecordId.optional(),
  /** Optional media dimensions / duration probed client-side for video & audio uploads. */
  width: z.number().int().nonnegative().max(MAX_IMAGE_SIDE).optional(),
  height: z.number().int().nonnegative().max(MAX_IMAGE_SIDE).optional(),
  durationMs: z.number().int().nonnegative().max(3_600_000).optional(),
  posterAssetId: RecordId.optional(),
})
export type RecordAsset = z.infer<typeof RecordAsset>
