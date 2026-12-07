// Uploaded images. Originals are stored once per workspace by content hash; every brand that uploads
// the same bytes gets its own asset, so a brand never sees another brand's assets. Each brand names
// and tags its own, and finds them by those (#52).
import { and, desc, eq, isNull, type SQL, sql } from 'drizzle-orm'

import { assets, brandKits, type Db, designJournal, designs, designSaves, newId, templates } from '@dazbee/db'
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

const summary = {
  id: assets.id,
  brandId: assets.brandId,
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

/** A LIKE pattern that matches `text` literally. */
const literal = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`)

/** Each original being recorded, by workspace, brand and SHA-256: a second ask waits for the first. */
const recording = new Map<string, Promise<AssetSummary>>()

/**
 * The brand's assets, newest first, but for the AI flow's parts (tagged `ai-part`), which no person picks. With a
 * query, only those that match every word of it, by name or tag (#52).
 */
export async function listAssets(db: Db, workspaceId: string, brandId: string, query = ''): Promise<AssetSummary[]> {
  const words = query.trim().split(/\s+/).filter(Boolean)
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
 * nothing changes and the answer is what uses it. Null when the library has no such asset. The row
 * is only marked, so a design that names the asset again (undo, a tab not yet saved) still draws
 * it; the bytes stay in storage, which other brands' assets of them may share.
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

/** Renames the brand's asset or sets its tags; null when the brand has no such asset. */
export async function updateAsset(
  db: Db,
  workspaceId: string,
  brandId: string,
  id: string,
  update: UpdateAsset,
): Promise<AssetSummary | null> {
  const [row] = await db
    .update(assets)
    .set({
      ...(update.name === undefined ? {} : { name: update.name }),
      ...(update.tags === undefined ? {} : { tags: update.tags }),
    })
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
 * The key of the asset's thumbnail, made from the original and stored first if it isn't yet: an
 * asset recorded before thumbnails existed gets one the first time the library shows it.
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
  by: { id: string } | { sha256: string },
): Promise<AssetSummary | null> {
  const match = 'id' in by ? eq(assets.id, by.id) : eq(assets.sha256, by.sha256)
  const where = and(match, eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId))
  // Found by its bytes, as an upload or a template's copy finds it, a deleted asset is back in the library.
  if ('sha256' in by)
    await db
      .update(assets)
      .set({ deletedAt: null })
      .where(and(where, sql`${assets.deletedAt} IS NOT NULL`))
  const [row] = await db.select(summary).from(assets).where(where)
  return row ? toSummary(row) : null
}

/**
 * Records the original stored under `sha256` as an asset of the brand, named `name`, after checking
 * the bytes hash to it, are an image CanvasKit decodes or an SVG file read as layers, and makes its
 * thumbnail. Recording the same bytes again gives back the same asset, under the name it has; a
 * second ask while the first is being recorded waits for it rather than reading the file again.
 * `stored` is the original's bytes when the caller has just stored them, so they aren't read back.
 */
export function recordAsset(
  db: Db,
  storage: Storage,
  workspaceId: string,
  brandId: string,
  sha256: string,
  name = '',
  stored?: Uint8Array,
): Promise<AssetSummary> {
  const key = `${workspaceId}/${brandId}/${sha256}`
  let recorded = recording.get(key)
  if (!recorded) {
    recorded = recordOnce(db, storage, workspaceId, brandId, sha256, name, stored).finally(() => recording.delete(key))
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
  upload: { sha256: string; byteSize: number; contentType: ImageType; name?: string | undefined },
): Promise<UploadTicket> {
  const existing = await findAsset(db, workspaceId, brandId, { sha256: upload.sha256 })
  if (existing) return { asset: existing, upload: null }
  const key = originalKey(workspaceId, upload.sha256)
  if (await storage.exists(key)) {
    try {
      return { asset: await recordAsset(db, storage, workspaceId, brandId, upload.sha256, upload.name), upload: null }
    } catch (e) {
      if (!(e instanceof InvalidUpload)) throw e
    }
  }
  const { url, expiresAt } = await signedUpload(storage, key, {
    contentType: upload.contentType,
    size: upload.byteSize,
  })
  // Browsers set content-length from the body themselves; it is signed, so it must match byteSize.
  return { asset: null, upload: { url, headers: { 'content-type': upload.contentType }, expiresAt } }
}

/**
 * One search word matches an asset whose name has it anywhere, or which has a tag that starts with
 * it, ignoring case: "sum" finds "Summer sale.jpg" and the tag "summer".
 */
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

/**
 * What of the brand shows the asset: its designs as they are stored, the templates saved from it
 * (whose images are its assets), and its logo. Only the brand's own, since an asset is one brand's.
 */
async function assetUses(db: Db, workspaceId: string, brandId: string, id: string): Promise<AssetUse[]> {
  const uses: AssetUse[] = []
  // Only designs whose stored state, or an accepted change set in their journal, holds the id's bytes
  // can show it (D8); each of those is read to be sure. Rejected and dead entries never wrote it.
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

/** Records the original as recordAsset says, reading it once: from `stored` when given, else from storage. */
async function recordOnce(
  db: Db,
  storage: Storage,
  workspaceId: string,
  brandId: string,
  sha256: string,
  name: string,
  stored: Uint8Array | undefined,
): Promise<AssetSummary> {
  const existing = await findAsset(db, workspaceId, brandId, { sha256 })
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
    .values({ id: newId(), workspaceId, brandId, sha256, byteSize: bytes.length, name, ...header })
    .onConflictDoNothing()
  const recorded = await findAsset(db, workspaceId, brandId, { sha256 })
  if (!recorded) throw new Error('asset vanished after insert')
  return recorded
}

/**
 * The bytes read and drawn as an SVG file; null when they aren't one. A file refused, or one the
 * thread fails on, is refused with `refuse`, its bytes deleted; SvgBusy, for one that would wait
 * behind too many others, goes through with its bytes kept, so it can be recorded again.
 */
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
