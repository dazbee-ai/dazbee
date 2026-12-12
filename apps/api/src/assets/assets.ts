// Uploaded media assets (images, SVGs, video, and audio). Originals are stored once per workspace
// by content hash; every scope (Brand, Project, or loose Draft) keeps its own asset row so drafts
// never pollute Brand libraries and promoting an asset never duplicates bytes in storage (#52).
import { and, eq, isNull, sql } from 'drizzle-orm'

import { assets, type Db, newId } from '@dazbee/db'
import {
  type AssetSummary,
  type AssetType,
  type AssetUse,
  imageFits,
  isMediaAsset,
  MAX_ASSET_TAGS,
  maxBytesOf,
  readImageHeader,
  readMediaHeader,
  type UpdateAsset,
  type UploadTicket,
} from '@dazbee/schema'
import { originalKey, type Storage } from '@dazbee/storage'

import { logError } from '../log.ts'
import { assetThumbnailKey, checkUpload, signedUpload } from '../storage-keys.ts'
import {
  assertPosterAsset,
  type AssetOwner,
  assetSummaryColumns,
  assetUses,
  type DbOrTx,
  findAsset,
  isListedAsset,
  isUniqueViolation,
  listAssets,
  type ListAssetsFilter,
  type NormalizedOwner,
  normalizeOwner,
  ownerKey,
  resolveAssetOwner,
  storedMediaMeta,
  toAssetSummary,
} from './asset-queries.ts'
import { readSvgAsset, SvgBusy, SvgRefused } from './svg-assets.ts'
import { makeThumbnail, type Thumbnail, THUMBNAIL_SIZE } from './thumbnails.ts'

export { type AssetOwner, findAsset, listAssets, type ListAssetsFilter, normalizeOwner }
export class InvalidUpload extends Error {}

/** Optional media dimensions, duration, MIME hint, and poster id supplied when recording video/audio assets. */
export interface MediaUploadMeta {
  contentType?: AssetType | undefined
  width?: number | undefined
  height?: number | undefined
  durationMs?: number | undefined
  posterAssetId?: string | undefined
}

const UPLOAD_HINT_TTL_MS = 10 * 60 * 1000
const MAX_UPLOAD_HINTS = 2000

/** Each original being recorded, by workspace, brand, owner scope, and SHA-256. */
const recording = new Map<string, Promise<AssetSummary>>()
/** Short-lived MIME hints remembered from `startUpload` for containers like `audio/mp4` (`isom` brand). */
const uploadHints = new Map<string, { contentType: AssetType; expiresAt: number }>()

export function assertAssetOwner(
  db: DbOrTx,
  workspaceId: string,
  brandId: string,
  owner?: AssetOwner,
): Promise<NormalizedOwner> {
  return resolveAssetOwner(db, workspaceId, brandId, owner, (message) => new InvalidUpload(message))
}

/** What of the brand shows the asset, or null when its library has no such asset. */
export async function listedAssetUses(
  db: Db,
  workspaceId: string,
  brandId: string,
  id: string,
): Promise<AssetUse[] | null> {
  return (await isListedAsset(db, workspaceId, brandId, id)) ? assetUses(db, workspaceId, brandId, id) : null
}

/**
 * Deletes the brand's asset from its library unless something of the brand still shows it: then
 * nothing changes and the answer is what uses it. Null when the library has no such asset.
 */
export async function deleteAsset(
  db: Db,
  workspaceId: string,
  brandId: string,
  id: string,
): Promise<{ deleted: true } | { usedIn: AssetUse[] } | null> {
  const usedIn = await listedAssetUses(db, workspaceId, brandId, id)
  if (!usedIn) return null
  if (usedIn.length > 0) return { usedIn }
  await db
    .update(assets)
    .set({ deletedAt: sql`now()` })
    .where(
      and(
        eq(assets.id, id),
        eq(assets.workspaceId, workspaceId),
        eq(assets.brandId, brandId),
        isNull(assets.deletedAt),
      ),
    )
  return { deleted: true }
}

/**
 * Renames a listed asset, sets its tags, or moves it across Brand root, user folders, and projects.
 * Refuses soft-deleted assets (returns null). If moving into a scope that already holds an asset
 * with the same bytes, updates metadata/folder on that existing asset and returns it cleanly.
 */
export async function updateAsset(
  db: Db,
  workspaceId: string,
  brandId: string,
  id: string,
  update: UpdateAsset,
): Promise<AssetSummary | null> {
  try {
    return await db.transaction(async (tx) => {
      const [currentRow] = await tx
        .select(assetSummaryColumns)
        .from(assets)
        .where(
          and(
            eq(assets.id, id),
            eq(assets.workspaceId, workspaceId),
            eq(assets.brandId, brandId),
            isNull(assets.deletedAt),
          ),
        )
      if (!currentRow) return null
      const current = toAssetSummary(currentRow)

      const patch: Partial<typeof assets.$inferInsert> = {
        ...(update.name === undefined ? {} : { name: update.name }),
        ...(update.tags === undefined ? {} : { tags: update.tags }),
      }

      const movingScopeOrFolder = update.projectId !== undefined || update.folderId !== undefined
      if (movingScopeOrFolder) {
        let targetProjectId: string | null = current.projectId ?? null
        let targetFolderId: string | null = current.folderId ?? null
        let clearingDraft = false

        if (update.folderId) {
          const resolved = await assertAssetOwner(tx, workspaceId, brandId, {
            projectId: update.projectId ?? undefined,
            folderId: update.folderId,
          })
          if (update.projectId === null && resolved.projectId !== null) {
            throw new InvalidUpload('Folder belongs to a project, not Brand root')
          }
          targetProjectId = resolved.projectId
          targetFolderId = resolved.folderId
          clearingDraft = true
        } else if (update.projectId !== undefined) {
          await assertAssetOwner(tx, workspaceId, brandId, { projectId: update.projectId })
          targetProjectId = update.projectId
          if (update.folderId === null || targetProjectId !== (current.projectId ?? null)) {
            targetFolderId = null
          }
          clearingDraft = true
        } else if (update.folderId === null) {
          targetFolderId = null
        }

        const scopeChanged =
          clearingDraft &&
          (targetProjectId !== (current.projectId ?? null) || Boolean(current.designId) || Boolean(current.boardId))

        if (scopeChanged) {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`asset-move:${brandId}:${current.sha256}`}))`)
          const targetOwner = normalizeOwner({ projectId: targetProjectId, folderId: targetFolderId })
          const existingInTarget = await findAsset(tx, workspaceId, brandId, {
            sha256: current.sha256,
            owner: targetOwner,
          })
          if (existingInTarget && existingInTarget.id !== current.id) {
            const mergePatch: Partial<typeof assets.$inferInsert> = {
              ...(update.name === undefined ? {} : { name: update.name }),
              ...(update.tags === undefined ? {} : { tags: update.tags }),
              ...(update.folderId === undefined ? {} : { folderId: targetFolderId }),
            }
            if (Object.keys(mergePatch).length > 0) {
              const [merged] = await tx
                .update(assets)
                .set(mergePatch)
                .where(
                  and(
                    eq(assets.id, existingInTarget.id),
                    eq(assets.workspaceId, workspaceId),
                    eq(assets.brandId, brandId),
                  ),
                )
                .returning(assetSummaryColumns)
              return merged ? toAssetSummary(merged) : existingInTarget
            }
            return existingInTarget
          }
          patch.projectId = targetProjectId
          patch.designId = null
          patch.boardId = null
        }

        patch.folderId = targetFolderId
      }

      const [row] = await tx
        .update(assets)
        .set(patch)
        .where(
          and(
            eq(assets.id, id),
            eq(assets.workspaceId, workspaceId),
            eq(assets.brandId, brandId),
            isNull(assets.deletedAt),
          ),
        )
        .returning(assetSummaryColumns)
      return row ? toAssetSummary(row) : null
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw new InvalidUpload('An asset with these bytes already exists in that scope')
    throw err
  }
}

/** The asset with `tags` joining its own, kept once each and at most `MAX_ASSET_TAGS`; as it is when they add none. */
export async function withTags(
  db: Db,
  workspaceId: string,
  brandId: string,
  asset: AssetSummary,
  tags: readonly string[] = [],
): Promise<AssetSummary> {
  const joined = [...new Set([...asset.tags, ...tags])].slice(0, MAX_ASSET_TAGS)
  if (joined.length === asset.tags.length) return asset
  return (await updateAsset(db, workspaceId, brandId, asset.id, { tags: joined })) ?? asset
}

/**
 * The key of the asset's thumbnail, made from the original and stored first if it isn't yet.
 * Media assets (video/audio) render a placeholder tile directly without downloading the original.
 */
export async function ensureThumbnail(storage: Storage, workspaceId: string, asset: AssetSummary): Promise<string> {
  const key = assetThumbnailKey(workspaceId, asset.sha256)
  if (await storage.exists(key)) return key
  const original = isMediaAsset(asset) ? new Uint8Array(0) : await storage.get(originalKey(workspaceId, asset.sha256))
  if (!original) throw new Error(`the original of asset ${asset.id} is missing from storage`)
  const thumbnail = await makeThumbnail(original, asset.contentType)
  await storage.put(key, thumbnail.bytes, thumbnail.contentType)
  return key
}

/**
 * Records the original stored under `sha256` as an asset in the requested scope (`owner`, defaulting
 * to Brand), validating bytes and generating its thumbnail if needed. `initialTags` is written only
 * when inserting a new row, leaving any already-existing asset's tags untouched.
 */
export async function recordAsset(
  db: Db,
  storage: Storage,
  workspaceId: string,
  brandId: string,
  sha256: string,
  name = '',
  stored?: Uint8Array,
  owner?: AssetOwner,
  initialTags?: readonly string[],
  mediaMeta?: MediaUploadMeta,
): Promise<AssetSummary> {
  const target = await assertAssetOwner(db, workspaceId, brandId, owner)
  const key = `${workspaceId}/${brandId}/${ownerKey(target)}/${sha256}`
  let recorded = recording.get(key)
  if (!recorded) {
    recorded = recordOnce(
      db,
      storage,
      workspaceId,
      brandId,
      sha256,
      name,
      stored,
      target,
      initialTags,
      mediaMeta,
    ).finally(() => recording.delete(key))
    recording.set(key, recorded)
  }
  return recorded
}

/** The asset when these bytes are already stored for the workspace; otherwise a signed URL to upload them. */
export async function startUpload(
  db: Db,
  storage: Storage,
  workspaceId: string,
  brandId: string,
  upload: {
    sha256: string
    byteSize: number
    contentType: AssetType
    name?: string | undefined
    projectId?: string | undefined
    designId?: string | undefined
    boardId?: string | undefined
    folderId?: string | undefined
    width?: number | undefined
    height?: number | undefined
    durationMs?: number | undefined
    posterAssetId?: string | undefined
  },
): Promise<UploadTicket> {
  const owner = await assertAssetOwner(db, workspaceId, brandId, {
    projectId: upload.projectId,
    designId: upload.designId,
    boardId: upload.boardId,
    folderId: upload.folderId,
  })
  if (upload.posterAssetId) {
    await assertPosterAsset(db, workspaceId, brandId, upload.posterAssetId, (m) => new InvalidUpload(m))
  }
  const existing = await findAsset(db, workspaceId, brandId, { sha256: upload.sha256, owner })
  if (existing) {
    if (owner.folderId && !existing.folderId) {
      const moved = await updateAsset(db, workspaceId, brandId, existing.id, { folderId: owner.folderId })
      return { asset: moved ?? existing, upload: null }
    }
    return { asset: existing, upload: null }
  }
  const key = originalKey(workspaceId, upload.sha256)
  if (await storage.exists(key)) {
    const mediaMeta: MediaUploadMeta = {
      contentType: upload.contentType,
      width: upload.width,
      height: upload.height,
      durationMs: upload.durationMs,
      posterAssetId: upload.posterAssetId,
    }
    try {
      return {
        asset: await recordAsset(
          db,
          storage,
          workspaceId,
          brandId,
          upload.sha256,
          upload.name,
          undefined,
          owner,
          undefined,
          mediaMeta,
        ),
        upload: null,
      }
    } catch (e) {
      if (!(e instanceof InvalidUpload)) throw e
    }
  }
  rememberUploadHint(workspaceId, upload.sha256, upload.contentType)
  const { url, expiresAt } = await signedUpload(storage, key, {
    contentType: upload.contentType,
    size: upload.byteSize,
  })
  return { asset: null, upload: { url, headers: { 'content-type': upload.contentType }, expiresAt } }
}

/** Records the original into `owner`, reading bytes once from `stored` or storage. */
async function recordOnce(
  db: Db,
  storage: Storage,
  workspaceId: string,
  brandId: string,
  sha256: string,
  name: string,
  stored: Uint8Array | undefined,
  owner: NormalizedOwner,
  initialTags?: readonly string[],
  mediaMeta?: MediaUploadMeta,
): Promise<AssetSummary> {
  if (mediaMeta?.posterAssetId) {
    await assertPosterAsset(db, workspaceId, brandId, mediaMeta.posterAssetId, (m) => new InvalidUpload(m))
  }
  const existing = await findAsset(db, workspaceId, brandId, { sha256, owner })
  if (existing) {
    if (owner.folderId && !existing.folderId) {
      return (await updateAsset(db, workspaceId, brandId, existing.id, { folderId: owner.folderId })) ?? existing
    }
    return existing
  }
  const key = originalKey(workspaceId, sha256)
  const bytes = stored ?? (await storage.get(key))
  if (!bytes) throw new InvalidUpload('Nothing was uploaded for that SHA-256')
  const refuse = await checkUpload(storage, key, bytes, sha256, InvalidUpload)
  const hint = mediaMeta?.contentType ?? getUploadHint(workspaceId, sha256)
  const image = readImageHeader(bytes)
  const media = image ? null : readMediaHeader(bytes, hint)
  const svg = image || media ? null : await readSvg(bytes, refuse)
  if (!image && !media && !svg) throw await refuse('The upload is not a supported image, SVG, video, or audio file')
  const contentType = image?.contentType ?? media?.contentType ?? svg?.header.contentType
  if (!contentType) throw await refuse('The upload could not be identified')
  const maxBytes = maxBytesOf(contentType)
  if (bytes.length > maxBytes) {
    const label = maxBytes % (1024 * 1024) === 0 ? `${maxBytes / (1024 * 1024)} MB` : `${maxBytes / 1_000_000} MB`
    throw await refuse(`This upload is too big: at most ${label}`)
  }
  if (image && !imageFits(image))
    throw await refuse('This image is too big: at most 16,384 pixels a side and 100 megapixels')
  const mediaKind = media?.mediaKind ?? 'image'
  const prior =
    media &&
    (media.durationMs === null ||
      media.width === 0 ||
      media.height === 0 ||
      (mediaKind === 'video' && !mediaMeta?.posterAssetId))
      ? await storedMediaMeta(db, workspaceId, brandId, sha256)
      : null
  const width = image?.width ?? svg?.header.width ?? (media ? media.width || mediaMeta?.width || prior?.width || 0 : 0)
  const height =
    image?.height ?? svg?.header.height ?? (media ? media.height || mediaMeta?.height || prior?.height || 0 : 0)
  const durationMs = media ? (media.durationMs ?? mediaMeta?.durationMs ?? prior?.durationMs ?? null) : null
  const posterAssetId = mediaKind === 'video' ? (mediaMeta?.posterAssetId ?? prior?.posterAssetId ?? null) : null
  const thumbnail = assetThumbnailKey(workspaceId, sha256)
  if (!(await storage.exists(thumbnail))) {
    let made: Thumbnail
    try {
      made = svg ? { bytes: svg.png, contentType: 'image/png' } : await makeThumbnail(bytes, contentType)
    } catch {
      throw await refuse('The media file could not be decoded')
    }
    await storage.put(thumbnail, made.bytes, made.contentType)
  }
  await db
    .insert(assets)
    .values({
      id: newId(),
      workspaceId,
      brandId,
      projectId: owner.projectId,
      designId: owner.designId,
      boardId: owner.boardId,
      folderId: owner.folderId,
      sha256,
      contentType,
      mediaKind,
      durationMs,
      posterAssetId,
      width,
      height,
      byteSize: bytes.length,
      name,
      ...(initialTags && initialTags.length > 0 ? { tags: [...new Set(initialTags)].slice(0, MAX_ASSET_TAGS) } : {}),
    })
    .onConflictDoNothing()
  const recorded = await findAsset(db, workspaceId, brandId, { sha256, owner })
  if (!recorded) throw new Error('asset vanished after insert')
  return recorded
}

async function readSvg(bytes: Uint8Array, refuse: (message: string) => Promise<InvalidUpload>) {
  try {
    return await readSvgAsset(bytes, THUMBNAIL_SIZE)
  } catch (error) {
    if (error instanceof SvgBusy) throw error
    if (error instanceof SvgRefused) throw await refuse(error.message)
    logError('svg-asset-failed', error)
    throw await refuse('This SVG file could not be drawn')
  }
}

function rememberUploadHint(workspaceId: string, sha256: string, contentType: AssetType): void {
  const now = Date.now()
  if (uploadHints.size >= MAX_UPLOAD_HINTS) {
    for (const [k, entry] of uploadHints) {
      if (entry.expiresAt <= now) uploadHints.delete(k)
    }
    if (uploadHints.size >= MAX_UPLOAD_HINTS) {
      const oldest = uploadHints.keys().next().value
      if (oldest) uploadHints.delete(oldest)
    }
  }
  uploadHints.set(`${workspaceId}/${sha256}`, { contentType, expiresAt: now + UPLOAD_HINT_TTL_MS })
}

function getUploadHint(workspaceId: string, sha256: string): AssetType | undefined {
  const key = `${workspaceId}/${sha256}`
  const entry = uploadHints.get(key)
  if (!entry) return undefined
  if (entry.expiresAt <= Date.now()) {
    uploadHints.delete(key)
    return undefined
  }
  return entry.contentType
}
