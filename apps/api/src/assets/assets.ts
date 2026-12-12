// Uploaded images. Originals are stored once per workspace by content hash; every scope
// (Brand, Project, or loose Draft) keeps its own asset row so drafts never pollute Brand libraries
// and promoting a Project/Draft asset to Brand never duplicates bytes in storage (#52).
import { and, desc, eq, isNull, type SQL, sql } from 'drizzle-orm'

import { assets, type Db, newId } from '@dazbee/db'
import {
  AI_PART_TAG,
  AI_TAG,
  type AssetSummary,
  type AssetType,
  type AssetUse,
  imageFits,
  LINK_PICTURE_TAG,
  MAX_ASSET_TAGS,
  readImageHeader,
  readMediaHeader,
  type UpdateAsset,
  type UploadTicket,
} from '@dazbee/schema'
import { originalKey, type Storage } from '@dazbee/storage'

import { logError } from '../log.ts'
import { assetThumbnailKey, checkUpload, signedUpload } from '../storage-keys.ts'
import {
  type AssetOwner,
  assetUses,
  isListedAsset,
  type NormalizedOwner,
  normalizeOwner,
  ownerCondition,
  ownerKey,
  resolveAssetOwner,
  storedMediaMeta,
} from './asset-queries.ts'
import { readSvgAsset, SvgBusy, SvgRefused } from './svg-assets.ts'
import { makeThumbnail, type Thumbnail, THUMBNAIL_SIZE } from './thumbnails.ts'

export { type AssetOwner, normalizeOwner }
export class InvalidUpload extends Error {}

/** Filter for listing assets by scope and optional folder. Default is Brand scope (`projectId/designId/boardId` all null). */
export interface ListAssetsFilter {
  scope?: 'brand' | 'project' | 'draft' | 'drafts' | 'all' | undefined
  projectId?: string | undefined
  designId?: string | undefined
  boardId?: string | undefined
  /** Specific folder id, or `'root'` for unfiled assets directly in the scope root. Omit for all assets in scope. */
  folderId?: string | undefined
  /** When true, lists only AI-generated assets (`AI_TAG`). */
  madeWithAi?: boolean | undefined
}

/** Optional media dimensions, duration, and poster id supplied when recording video/audio assets. */
export interface MediaUploadMeta {
  width?: number | undefined
  height?: number | undefined
  durationMs?: number | undefined
  posterAssetId?: string | undefined
}

const summary = {
  id: assets.id,
  brandId: assets.brandId,
  projectId: assets.projectId,
  designId: assets.designId,
  boardId: assets.boardId,
  folderId: assets.folderId,
  sha256: assets.sha256,
  contentType: assets.contentType,
  mediaKind: assets.mediaKind,
  durationMs: assets.durationMs,
  posterAssetId: assets.posterAssetId,
  byteSize: assets.byteSize,
  width: assets.width,
  height: assets.height,
  name: assets.name,
  tags: assets.tags,
  createdAt: assets.createdAt,
}
const toSummary = (row: Omit<AssetSummary, 'createdAt'> & { createdAt: Date }): AssetSummary => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
})

export function assertAssetOwner(
  db: Db,
  workspaceId: string,
  brandId: string,
  owner?: AssetOwner,
): Promise<NormalizedOwner> {
  return resolveAssetOwner(db, workspaceId, brandId, owner, (message) => new InvalidUpload(message))
}

/** A LIKE pattern that matches `text` literally. */
const literal = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`)

/** Each original being recorded, by workspace, brand, owner scope, and SHA-256. */
const recording = new Map<string, Promise<AssetSummary>>()

/**
 * Lists assets for a scope (Brand by default, or Project / Draft / All), newest first, excluding
 * internal AI part and link preview tags. With `query`, matches every word against name or tags.
 */
export async function listAssets(
  db: Db,
  workspaceId: string,
  brandId: string,
  query = '',
  filter: ListAssetsFilter = {},
): Promise<AssetSummary[]> {
  const words = query.trim().split(/\s+/).filter(Boolean)
  const scope = filter.scope ?? (filter.projectId ? 'project' : filter.designId || filter.boardId ? 'draft' : 'brand')
  const scopeWhere: SQL[] = []
  if (scope === 'brand') {
    scopeWhere.push(isNull(assets.projectId), isNull(assets.designId), isNull(assets.boardId))
  } else if (scope === 'project') {
    if (!filter.projectId) return []
    scopeWhere.push(eq(assets.projectId, filter.projectId))
  } else if (scope === 'draft') {
    if (filter.designId) scopeWhere.push(eq(assets.designId, filter.designId))
    else if (filter.boardId) scopeWhere.push(eq(assets.boardId, filter.boardId))
    else return []
  } else if (scope === 'drafts') {
    scopeWhere.push(sql`(${assets.designId} is not null or ${assets.boardId} is not null)`)
  }

  if (filter.folderId && scope !== 'all' && scope !== 'draft' && scope !== 'drafts') {
    if (filter.folderId === 'root') scopeWhere.push(isNull(assets.folderId))
    else scopeWhere.push(eq(assets.folderId, filter.folderId))
  }

  if (filter.madeWithAi) {
    scopeWhere.push(sql`${AI_TAG} = any(${assets.tags})`)
  }

  const rows = await db
    .select(summary)
    .from(assets)
    .where(
      and(
        eq(assets.workspaceId, workspaceId),
        eq(assets.brandId, brandId),
        isNull(assets.deletedAt),
        sql`not (${AI_PART_TAG} = any(${assets.tags}))`,
        sql`not (${LINK_PICTURE_TAG} = any(${assets.tags}))`,
        ...scopeWhere,
        ...words.map(matches),
      ),
    )
    .orderBy(desc(assets.createdAt), desc(assets.id))
  return rows.map(toSummary)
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
 * Renames an asset, sets its tags, or moves it across Brand root, user folders, and projects.
 * If moving into a scope that already holds an asset with the same bytes, updates metadata/folder on
 * that existing asset and returns it cleanly.
 */
export async function updateAsset(
  db: Db,
  workspaceId: string,
  brandId: string,
  id: string,
  update: UpdateAsset,
): Promise<AssetSummary | null> {
  const current = await findAsset(db, workspaceId, brandId, { id })
  if (!current) return null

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
      // Moving into a specific user folder: inherit its projectId (or validate explicit match).
      const resolved = await assertAssetOwner(db, workspaceId, brandId, {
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
      await assertAssetOwner(db, workspaceId, brandId, { projectId: update.projectId })
      targetProjectId = update.projectId
      // Moving across scopes (or explicitly passing folderId: null) clears any old folderId.
      if (update.folderId === null || targetProjectId !== (current.projectId ?? null)) {
        targetFolderId = null
      }
      clearingDraft = true
    } else if (update.folderId === null) {
      targetFolderId = null
    }

    const scopeChanged =
      clearingDraft &&
      (targetProjectId !== (current.projectId ?? null) ||
        Boolean(current.designId) ||
        Boolean(current.boardId))

    if (scopeChanged) {
      const targetOwner = normalizeOwner({ projectId: targetProjectId, folderId: targetFolderId })
      const existingInTarget = await findAsset(db, workspaceId, brandId, { sha256: current.sha256, owner: targetOwner })
      if (existingInTarget && existingInTarget.id !== current.id) {
        const mergePatch: Partial<typeof assets.$inferInsert> = {
          ...(update.name === undefined ? {} : { name: update.name }),
          ...(update.tags === undefined ? {} : { tags: update.tags }),
          ...(update.folderId === undefined ? {} : { folderId: targetFolderId }),
        }
        if (Object.keys(mergePatch).length > 0) {
          const [merged] = await db
            .update(assets)
            .set(mergePatch)
            .where(
              and(eq(assets.id, existingInTarget.id), eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId)),
            )
            .returning(summary)
          return merged ? toSummary(merged) : existingInTarget
        }
        return existingInTarget
      }
      patch.projectId = targetProjectId
      patch.designId = null
      patch.boardId = null
    }

    patch.folderId = targetFolderId
  }

  const [row] = await db
    .update(assets)
    .set(patch)
    .where(and(eq(assets.id, id), eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId)))
    .returning(summary)
  return row ? toSummary(row) : null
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
 */
export async function ensureThumbnail(storage: Storage, workspaceId: string, asset: AssetSummary): Promise<string> {
  const key = assetThumbnailKey(workspaceId, asset.sha256)
  if (await storage.exists(key)) return key
  const original = await storage.get(originalKey(workspaceId, asset.sha256))
  if (!original) throw new Error(`the original of asset ${asset.id} is missing from storage`)
  const thumbnail = await makeThumbnail(original, asset.contentType)
  await storage.put(key, thumbnail.bytes, thumbnail.contentType)
  return key
}

export async function findAsset(
  db: Db,
  workspaceId: string,
  brandId: string,
  by: { id: string } | { sha256: string; owner?: AssetOwner | undefined },
): Promise<AssetSummary | null> {
  const where =
    'id' in by
      ? and(eq(assets.id, by.id), eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId))
      : and(
          eq(assets.sha256, by.sha256),
          eq(assets.workspaceId, workspaceId),
          eq(assets.brandId, brandId),
          ownerCondition(normalizeOwner(by.owner)),
        )
  // Found by its bytes in the target scope, a previously deleted asset is restored.
  if ('sha256' in by)
    await db
      .update(assets)
      .set({ deletedAt: null })
      .where(and(where, sql`${assets.deletedAt} IS NOT NULL`))
  const [row] = await db.select(summary).from(assets).where(where)
  return row ? toSummary(row) : null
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
  const { url, expiresAt } = await signedUpload(storage, key, {
    contentType: upload.contentType,
    size: upload.byteSize,
  })
  return { asset: null, upload: { url, headers: { 'content-type': upload.contentType }, expiresAt } }
}

/** One search word matches an asset whose name has it anywhere, or which has a tag that starts with it. */
function matches(word: string): SQL {
  const lower = word.toLowerCase()
  return sql`(${assets.name} ILIKE ${`%${literal(word)}%`} OR EXISTS (SELECT 1 FROM unnest(${assets.tags}) AS tag WHERE tag LIKE ${`${literal(lower)}%`}))`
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
  const image = readImageHeader(bytes)
  const media = image ? null : readMediaHeader(bytes)
  const svg = image || media ? null : await readSvg(bytes, refuse)
  if (!image && !media && !svg) throw await refuse('The upload is not a supported image, SVG, video, or audio file')
  if (image && !imageFits(image))
    throw await refuse('This image is too big: at most 16,384 pixels a side and 100 megapixels')
  const contentType = image?.contentType ?? media?.contentType ?? svg?.header.contentType
  const mediaKind = media?.mediaKind ?? 'image'
  const prior =
    media && (media.durationMs === null || media.width === 0 || media.height === 0)
      ? await storedMediaMeta(db, workspaceId, sha256)
      : null
  const width = image?.width ?? svg?.header.width ?? (media ? media.width || mediaMeta?.width || prior?.width || 0 : 0)
  const height =
    image?.height ?? svg?.header.height ?? (media ? media.height || mediaMeta?.height || prior?.height || 0 : 0)
  const durationMs = media ? (media.durationMs ?? mediaMeta?.durationMs ?? prior?.durationMs ?? null) : null
  const posterAssetId = mediaKind === 'video' ? (mediaMeta?.posterAssetId ?? prior?.posterAssetId ?? null) : null
  if (!contentType) throw await refuse('The upload could not be identified')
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
