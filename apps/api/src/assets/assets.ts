// Uploaded images. Originals are stored once per workspace by content hash; every scope
// (Brand, Project, or loose Draft) keeps its own asset row so drafts never pollute Brand libraries
// and promoting a Project/Draft asset to Brand never duplicates bytes in storage (#52).
import { and, desc, eq, isNull, type SQL, sql } from 'drizzle-orm'

import {
  assets,
  boards,
  brandKits,
  type Db,
  designJournal,
  designs,
  designSaves,
  newId,
  projects,
  templates,
} from '@dazbee/db'
import {
  AI_PART_TAG,
  type AssetSummary,
  type AssetUse,
  imageAssetIds,
  imageFits,
  type ImageType,
  LINK_PICTURE_TAG,
  MAX_ASSET_TAGS,
  parseDesign,
  readImageHeader,
  type UpdateAsset,
  type UploadTicket,
} from '@dazbee/schema'
import { originalKey, type Storage } from '@dazbee/storage'

import { logError } from '../log.ts'
import { assetThumbnailKey, checkUpload, signedUpload } from '../storage-keys.ts'
import { storedDesign } from '../workspace/designs.ts'
import { readSvgAsset, SvgBusy, SvgRefused } from './svg-assets.ts'
import { makeThumbnail, type Thumbnail, THUMBNAIL_SIZE } from './thumbnails.ts'

export class InvalidUpload extends Error {}

/** Target ownership of an asset: Brand (all null), Project (`projectId`), or loose Draft (`designId` / `boardId`). */
export interface AssetOwner {
  projectId?: string | null | undefined
  designId?: string | null | undefined
  boardId?: string | null | undefined
}

/** Normalized mutually-exclusive owner columns stored on `assets`. */
interface NormalizedOwner {
  projectId: string | null
  designId: string | null
  boardId: string | null
}

/** Filter for listing assets by scope. Default is Brand scope (`projectId/designId/boardId` all null). */
export interface ListAssetsFilter {
  scope?: 'brand' | 'project' | 'draft' | 'all' | undefined
  projectId?: string | undefined
  designId?: string | undefined
  boardId?: string | undefined
}

const summary = {
  id: assets.id,
  brandId: assets.brandId,
  projectId: assets.projectId,
  designId: assets.designId,
  boardId: assets.boardId,
  sha256: assets.sha256,
  contentType: assets.contentType,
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

/** Normalizes optional owner fields so at most one scope column is populated (Project > Design > Board > Brand). */
export function normalizeOwner(owner?: AssetOwner): NormalizedOwner {
  if (owner?.projectId) return { projectId: owner.projectId, designId: null, boardId: null }
  if (owner?.designId) return { projectId: null, designId: owner.designId, boardId: null }
  if (owner?.boardId) return { projectId: null, designId: null, boardId: owner.boardId }
  return { projectId: null, designId: null, boardId: null }
}

/**
 * Verifies that every non-null scope target (`projectId`, `designId`, or `boardId`) exists in
 * `(workspaceId, brandId)`, throwing `InvalidUpload` otherwise so foreign or missing ids never
 * attach assets across brands or surface FK errors.
 */
export async function assertAssetOwner(
  db: Db,
  workspaceId: string,
  brandId: string,
  owner?: AssetOwner,
): Promise<void> {
  if (!owner) return
  if (owner.projectId) {
    const [row] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(eq(projects.id, owner.projectId), eq(projects.workspaceId, workspaceId), eq(projects.brandId, brandId)),
      )
    if (!row) throw new InvalidUpload('No such project in this brand')
  }
  if (owner.designId) {
    const [row] = await db
      .select({ id: designs.id })
      .from(designs)
      .where(and(eq(designs.id, owner.designId), eq(designs.workspaceId, workspaceId), eq(designs.brandId, brandId)))
    if (!row) throw new InvalidUpload('No such design in this brand')
  }
  if (owner.boardId) {
    const [row] = await db
      .select({ id: boards.id })
      .from(boards)
      .where(and(eq(boards.id, owner.boardId), eq(boards.workspaceId, workspaceId), eq(boards.brandId, brandId)))
    if (!row) throw new InvalidUpload('No such board in this brand')
  }
}

function ownerCondition(owner: NormalizedOwner): SQL | undefined {
  if (owner.projectId) return eq(assets.projectId, owner.projectId)
  if (owner.designId) return eq(assets.designId, owner.designId)
  if (owner.boardId) return eq(assets.boardId, owner.boardId)
  return and(isNull(assets.projectId), isNull(assets.designId), isNull(assets.boardId))
}

function ownerKey(owner: NormalizedOwner): string {
  if (owner.projectId) return `p:${owner.projectId}`
  if (owner.designId) return `d:${owner.designId}`
  if (owner.boardId) return `b:${owner.boardId}`
  return 'brand'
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
  return (await listed(db, workspaceId, brandId, id)) ? assetUses(db, workspaceId, brandId, id) : null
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
 * Renames an asset, sets its tags, or promotes its scope (`projectId: null` -> Brand; `projectId: id` -> Project).
 * If promoting into a scope that already holds an asset with the same bytes, returns that existing asset cleanly.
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

  if (update.projectId !== undefined) {
    await assertAssetOwner(db, workspaceId, brandId, { projectId: update.projectId })
    const targetOwner = normalizeOwner({ projectId: update.projectId })
    const existingInTarget = await findAsset(db, workspaceId, brandId, { sha256: current.sha256, owner: targetOwner })
    if (existingInTarget && existingInTarget.id !== current.id) {
      // Target scope already holds these exact bytes; update name/tags on it if provided and return it.
      if (update.name !== undefined || update.tags !== undefined) {
        const [merged] = await db
          .update(assets)
          .set({
            ...(update.name === undefined ? {} : { name: update.name }),
            ...(update.tags === undefined ? {} : { tags: update.tags }),
          })
          .where(
            and(eq(assets.id, existingInTarget.id), eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId)),
          )
          .returning(summary)
        return merged ? toSummary(merged) : existingInTarget
      }
      return existingInTarget
    }
    patch.projectId = targetOwner.projectId
    patch.designId = null
    patch.boardId = null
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
): Promise<AssetSummary> {
  await assertAssetOwner(db, workspaceId, brandId, owner)
  const target = normalizeOwner(owner)
  const key = `${workspaceId}/${brandId}/${ownerKey(target)}/${sha256}`
  let recorded = recording.get(key)
  if (!recorded) {
    recorded = recordOnce(db, storage, workspaceId, brandId, sha256, name, stored, target, initialTags).finally(() =>
      recording.delete(key),
    )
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
    contentType: ImageType
    name?: string | undefined
    projectId?: string | undefined
    designId?: string | undefined
    boardId?: string | undefined
  },
): Promise<UploadTicket> {
  const owner: AssetOwner = { projectId: upload.projectId, designId: upload.designId, boardId: upload.boardId }
  await assertAssetOwner(db, workspaceId, brandId, owner)
  const existing = await findAsset(db, workspaceId, brandId, { sha256: upload.sha256, owner })
  if (existing) return { asset: existing, upload: null }
  const key = originalKey(workspaceId, upload.sha256)
  if (await storage.exists(key)) {
    try {
      return {
        asset: await recordAsset(db, storage, workspaceId, brandId, upload.sha256, upload.name, undefined, owner),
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

/** Whether the brand has the asset in its library: recorded and not deleted. */
async function listed(db: Db, workspaceId: string, brandId: string, id: string) {
  const [row] = await db
    .select({ id: assets.id })
    .from(assets)
    .where(
      and(
        eq(assets.id, id),
        eq(assets.workspaceId, workspaceId),
        eq(assets.brandId, brandId),
        isNull(assets.deletedAt),
      ),
    )
  return Boolean(row)
}

/** What of the brand shows the asset: its designs, templates, and logo. */
async function assetUses(db: Db, workspaceId: string, brandId: string, id: string): Promise<AssetUse[]> {
  const uses: AssetUse[] = []
  const bytes = Buffer.from(id, 'utf8')
  const brandDesigns = await db
    .select({ id: designs.id, name: designs.name })
    .from(designs)
    .innerJoin(designSaves, eq(designSaves.designId, designs.id))
    .where(
      and(
        eq(designs.workspaceId, workspaceId),
        eq(designs.brandId, brandId),
        sql`(position(${bytes} in ${designSaves.state}) > 0 or exists (select 1 from ${designJournal} where ${designJournal.designId} = ${designs.id} and ${designJournal.kind} = 'accepted' and position(${bytes} in ${designJournal.body}) > 0))`,
      ),
    )
    .orderBy(designs.name, designs.id)
  for (const design of brandDesigns) {
    const content = await storedDesign(db, design.id)
    if (content && imageAssetIds(content).includes(id)) uses.push({ kind: 'design', id: design.id, name: design.name })
  }
  const saved = await db
    .select({ id: templates.id, name: templates.name, content: templates.content })
    .from(templates)
    .where(and(eq(templates.workspaceId, workspaceId), eq(templates.fromBrandId, brandId)))
    .orderBy(templates.name, templates.id)
  for (const template of saved) {
    const parsed = parseDesign(template.content)
    if (parsed.success && imageAssetIds(parsed.design).includes(id))
      uses.push({ kind: 'template', id: template.id, name: template.name })
  }
  const [kit] = await db
    .select({ logo: brandKits.logoAssetId })
    .from(brandKits)
    .where(and(eq(brandKits.workspaceId, workspaceId), eq(brandKits.brandId, brandId)))
  if (kit?.logo === id) uses.push({ kind: 'logo', id: brandId, name: '' })
  return uses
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
): Promise<AssetSummary> {
  const existing = await findAsset(db, workspaceId, brandId, { sha256, owner })
  if (existing) return existing
  const key = originalKey(workspaceId, sha256)
  const bytes = stored ?? (await storage.get(key))
  if (!bytes) throw new InvalidUpload('Nothing was uploaded for that SHA-256')
  const refuse = await checkUpload(storage, key, bytes, sha256, InvalidUpload)
  const image = readImageHeader(bytes)
  const svg = image ? null : await readSvg(bytes, refuse)
  const header = image ?? svg?.header
  if (!header) throw await refuse('The upload is not a PNG, JPEG or WebP image, or an SVG file we can read')
  if (image && !imageFits(image))
    throw await refuse('This image is too big: at most 16,384 pixels a side and 100 megapixels')
  const thumbnail = assetThumbnailKey(workspaceId, sha256)
  if (!(await storage.exists(thumbnail))) {
    let made: Thumbnail
    try {
      made = svg ? { bytes: svg.png, contentType: 'image/png' } : await makeThumbnail(bytes, header.contentType)
    } catch {
      throw await refuse('The image could not be decoded')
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
      sha256,
      byteSize: bytes.length,
      name,
      ...(initialTags && initialTags.length > 0 ? { tags: [...new Set(initialTags)].slice(0, MAX_ASSET_TAGS) } : {}),
      ...header,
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
