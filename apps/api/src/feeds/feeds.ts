// Brand Feeds persistence and CSV import: brand-scoped CRUD plus filename matching & safe https://
// image ingestion into workspace SHA-256 deduplicated R2 asset storage (ADR-0010).
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm'

import { markProductsFeedDeleted, type SafeFetchSettings } from '@dazbee/ai'
import { assets, type Db, feedRows, feeds, newId, users } from '@dazbee/db'
import {
  type CreateFeed,
  type FeedCreator,
  type FeedDetail,
  type FeedRow,
  type FeedSummary,
  type FeedVariable,
  type ImportFeedCsv,
  type ImportFeedCsvResult,
  MAX_CSV_BYTES,
  MAX_CSV_IMAGE_URLS,
  MAX_FEED_ROWS,
  MAX_FEED_VARIABLES,
  sameFeedValues,
  type UpdateFeed,
  type VariantCellValue,
} from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'

import { addAssetFromUrl } from '../assets/from-url.ts'
import { inferColumnType, InvalidFeed, normalizeHexColor, parseBooleanCell, parseCsv, slugVariableId } from './csv.ts'

/** Thrown when a feed payload or CSV violates validation or import limits. */
export { InvalidFeed } from './csv.ts'

/** Lists every Brand Feed of a brand with variable & row counts, most recently updated first. */
export async function listFeeds(db: Db, workspaceId: string, brandId: string): Promise<FeedSummary[]> {
  const rows = await db
    .select({
      id: feeds.id,
      name: feeds.name,
      variables: feeds.variables,
      createdAt: feeds.createdAt,
      updatedAt: feeds.updatedAt,
      creatorId: users.id,
      creatorName: users.name,
      creatorEmail: users.email,
      rowCount: sql<number>`count(${feedRows.id})::int`,
    })
    .from(feeds)
    .leftJoin(feedRows, eq(feedRows.feedId, feeds.id))
    .leftJoin(users, eq(users.id, feeds.createdBy))
    .where(and(eq(feeds.workspaceId, workspaceId), eq(feeds.brandId, brandId)))
    .groupBy(feeds.id, users.id)
    .orderBy(desc(feeds.updatedAt))

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    variableCount: r.variables.length,
    rowCount: r.rowCount,
    variables: r.variables,
    createdBy: toCreator(r.creatorId, r.creatorName, r.creatorEmail),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }))
}

/** Reads one Brand Feed with its ordered rows; null when missing or in another brand. */
export async function getFeed(
  db: Db,
  workspaceId: string,
  brandId: string,
  feedId: string,
): Promise<FeedDetail | null> {
  const [found] = await db
    .select({
      feed: feeds,
      creatorId: users.id,
      creatorName: users.name,
      creatorEmail: users.email,
    })
    .from(feeds)
    .leftJoin(users, eq(users.id, feeds.createdBy))
    .where(and(eq(feeds.id, feedId), eq(feeds.workspaceId, workspaceId), eq(feeds.brandId, brandId)))
    .limit(1)
  if (!found) return null
  const { feed } = found

  const rows = await db
    .select({ id: feedRows.id, values: feedRows.values })
    .from(feedRows)
    .where(eq(feedRows.feedId, feed.id))
    .orderBy(asc(feedRows.position))

  return {
    id: feed.id,
    name: feed.name,
    variables: feed.variables,
    rows,
    createdBy: toCreator(found.creatorId, found.creatorName, found.creatorEmail),
    createdAt: feed.createdAt.toISOString(),
    updatedAt: feed.updatedAt.toISOString(),
  }
}

/** Creates a new Brand Feed with optional initial variables and rows. */
export async function createFeed(
  db: Db,
  workspaceId: string,
  brandId: string,
  input: CreateFeed,
  createdBy?: string | null,
): Promise<FeedDetail> {
  const id = newId()
  const now = new Date()
  const normalizedRows: FeedRow[] = input.rows.map((r) => ({ id: r.id || newId(), values: r.values }))

  await db.transaction(async (tx) => {
    await tx.insert(feeds).values({
      id,
      workspaceId,
      brandId,
      name: input.name,
      variables: input.variables,
      createdBy: createdBy ?? null,
      createdAt: now,
      updatedAt: now,
    })
    if (normalizedRows.length > 0) {
      await tx.insert(feedRows).values(
        normalizedRows.map((row, position) => ({
          id: row.id,
          feedId: id,
          position,
          values: row.values,
          createdAt: now,
          updatedAt: now,
        })),
      )
    }
  })

  const actor = await readActor(db, createdBy)

  return {
    id,
    name: input.name,
    variables: input.variables,
    rows: normalizedRows,
    createdBy: actor,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  }
}

/**
 * Updates a Brand Feed's name, variables, and/or full row list; null if not found. Each row sent back with its id
 * keeps its shop key and when the person last edited it, set to now when its values changed in a column the feed has
 * after the save. Rows added after `basedOn` and not sent are kept after the rows sent, up to the most a feed holds,
 * and a row no one edited that changed after `basedOn` keeps its stored values; the shop keys of the other
 * rows left out are kept on the feed, so that no scan adds them back.
 */
export async function updateFeed(
  db: Db,
  workspaceId: string,
  brandId: string,
  feedId: string,
  input: UpdateFeed,
): Promise<FeedDetail | null> {
  const existing = await getFeed(db, workspaceId, brandId, feedId)
  if (!existing) return null

  const now = new Date()
  const nextName = input.name ?? existing.name
  const nextVariables = input.variables ?? existing.variables
  const nextRows = [...(input.rows ?? existing.rows)]

  await db.transaction(async (tx) => {
    const [feed] = await tx
      .update(feeds)
      .set({ name: nextName, variables: nextVariables, updatedAt: now })
      .where(and(eq(feeds.id, feedId), eq(feeds.workspaceId, workspaceId), eq(feeds.brandId, brandId)))
      .returning({ removedSourceKeys: feeds.removedSourceKeys })

    if (input.rows !== undefined) {
      const stored = await tx
        .select({
          id: feedRows.id,
          values: feedRows.values,
          sourceKey: feedRows.sourceKey,
          editedAt: feedRows.editedAt,
          createdAt: feedRows.createdAt,
          updatedAt: feedRows.updatedAt,
        })
        .from(feedRows)
        .where(eq(feedRows.feedId, feedId))
      const before = new Map(stored.map((row) => [row.id, row]))
      const sent = new Set(nextRows.map((row) => row.id))
      const basedOn = input.basedOn ? new Date(input.basedOn) : null
      const unsent = stored.filter((row) => !sent.has(row.id))
      // Rows added after the copy the save was edited from were never shown to the person, so they stay.
      for (const row of unsent) {
        if (basedOn && row.createdAt > basedOn && nextRows.length < MAX_FEED_ROWS)
          nextRows.push({ id: row.id, values: row.values })
      }
      // A row no one edited that a scan updated after that copy keeps the scan's values.
      for (const [index, row] of nextRows.entries()) {
        const was = before.get(row.id)
        if (basedOn && was && !was.editedAt && was.updatedAt > basedOn)
          nextRows[index] = { id: row.id, values: was.values }
      }
      const kept = new Set(nextRows.map((row) => row.id))
      const removed = unsent.flatMap((row) => (row.sourceKey && !kept.has(row.id) ? [row.sourceKey] : []))
      if (removed.length > 0) {
        const keys = [...new Set([...(feed?.removedSourceKeys ?? []), ...removed])]
        await tx.update(feeds).set({ removedSourceKeys: keys }).where(eq(feeds.id, feedId))
      }
      const columns = nextVariables.map((variable) => variable.id)
      await tx.delete(feedRows).where(eq(feedRows.feedId, feedId))
      if (nextRows.length > 0) {
        await tx.insert(feedRows).values(
          nextRows.map((row, position) => {
            const was = row.id ? before.get(row.id) : undefined
            const edited = was && sameFeedValues(was.values, row.values, columns) ? was.editedAt : now
            return {
              id: row.id || newId(),
              feedId,
              position,
              values: row.values,
              sourceKey: was?.sourceKey ?? null,
              editedAt: was ? edited : null,
              createdAt: was?.createdAt ?? now,
              updatedAt: now,
            }
          }),
        )
      }
    }
  })

  return {
    id: feedId,
    name: nextName,
    variables: nextVariables,
    rows: nextRows,
    createdBy: existing.createdBy ?? null,
    createdAt: existing.createdAt,
    updatedAt: now.toISOString(),
  }
}

/**
 * Deletes a Brand Feed (cascading its rows); returns whether one was deleted. Deleting the brand's Products feed
 * marks it deleted, so that no scan makes it again.
 */
export async function deleteFeed(db: Db, workspaceId: string, brandId: string, feedId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(feeds)
      .where(and(eq(feeds.id, feedId), eq(feeds.workspaceId, workspaceId), eq(feeds.brandId, brandId)))
      .returning({ fromScan: feeds.fromScan })
    if (deleted?.fromScan) await markProductsFeedDeleted(tx, workspaceId, brandId)
    return deleted !== undefined
  })
}

/**
 * Imports a CSV into a reusable Brand Feed: infers typed columns, matches image filenames against
 * the brand's asset library, and optionally ingests deduplicated `https://` image URLs via
 * `addAssetFromUrl` into SHA-256 deduplicated workspace storage.
 */
export async function importFeedCsv(
  db: Db,
  storage: Storage,
  outsideFetch: SafeFetchSettings,
  workspaceId: string,
  brandId: string,
  input: ImportFeedCsv,
  createdBy?: string | null,
): Promise<ImportFeedCsvResult> {
  if (Buffer.byteLength(input.csv, 'utf8') > MAX_CSV_BYTES) throw new InvalidFeed('The CSV exceeds 2 MB')
  const parsed = parseCsv(input.csv)
  if (parsed.length === 0) throw new InvalidFeed('The CSV file is empty')
  const [headerRow, ...dataRows] = parsed
  if (!headerRow || headerRow.length === 0) throw new InvalidFeed('The CSV file has no header row')
  if (headerRow.length > MAX_FEED_VARIABLES)
    throw new InvalidFeed(`A feed holds at most ${MAX_FEED_VARIABLES} variables (found ${headerRow.length})`)
  if (dataRows.length > MAX_FEED_ROWS)
    throw new InvalidFeed(`A feed holds at most ${MAX_FEED_ROWS} rows (found ${dataRows.length})`)

  const usedIds = new Set<string>()
  const variables: FeedVariable[] = headerRow.map((rawHeader, colIdx) => {
    const name = rawHeader.trim() || `Column ${colIdx + 1}`
    const samples = dataRows.slice(0, 50).map((r) => r[colIdx] ?? '')
    return {
      id: slugVariableId(name, usedIds),
      name: name.slice(0, 80),
      type: inferColumnType(name, samples),
    }
  })

  const hasImageColumns = variables.some((v) => v.type === 'image')
  const assetByName = new Map<string, string>()
  if (hasImageColumns) {
    const existingAssets = await db
      .select({ id: assets.id, name: assets.name })
      .from(assets)
      .where(
        and(
          eq(assets.workspaceId, workspaceId),
          eq(assets.brandId, brandId),
          eq(assets.mediaKind, 'image'),
          isNull(assets.deletedAt),
        ),
      )
    for (const asset of existingAssets) {
      const key = asset.name.trim().toLowerCase()
      if (key && !assetByName.has(key)) assetByName.set(key, asset.id)
    }
  }

  const importedByUrl = new Map<string, string | null>()
  const warnings: string[] = []
  let matchedAssets = 0
  let importedUrls = 0

  async function resolveImageCell(raw: string, rowNumber: number): Promise<string | null> {
    const trimmed = raw.trim()
    if (!trimmed) return null
    const baseName = trimmed.split(/[\\/]/).pop()?.toLowerCase() ?? trimmed.toLowerCase()
    const matched = assetByName.get(trimmed.toLowerCase()) ?? assetByName.get(baseName)
    if (matched) {
      matchedAssets++
      return matched
    }
    if (!input.ingestUrls || !/^https:\/\//i.test(trimmed)) {
      warnings.push(`Row ${rowNumber}: image not found in brand assets`)
      return null
    }

    if (importedByUrl.has(trimmed)) return importedByUrl.get(trimmed) ?? null
    if (importedByUrl.size >= MAX_CSV_IMAGE_URLS) {
      warnings.push(
        `Row ${rowNumber}: skipped ${trimmed} (limit of ${MAX_CSV_IMAGE_URLS} unique image URLs per import)`,
      )
      importedByUrl.set(trimmed, null)
      return null
    }
    try {
      const asset = await addAssetFromUrl(db, storage, outsideFetch, workspaceId, brandId, {
        url: trimmed,
        tags: ['feed-import'],
      })
      importedByUrl.set(trimmed, asset.id)
      importedUrls++
      return asset.id
    } catch (reason) {
      importedByUrl.set(trimmed, null)
      const message = reason instanceof Error ? reason.message : 'could not fetch image'
      warnings.push(`Row ${rowNumber}: failed to import ${trimmed} (${message})`)
      return null
    }
  }

  const rows: FeedRow[] = []
  for (let rowIndex = 0; rowIndex < dataRows.length; rowIndex++) {
    const rawRow = dataRows[rowIndex] ?? []
    const values: Record<string, VariantCellValue> = {}
    for (let colIdx = 0; colIdx < variables.length; colIdx++) {
      const variable = variables[colIdx]
      if (!variable) continue
      const cell = (rawRow[colIdx] ?? '').trim()
      if (variable.type === 'text') {
        values[variable.id] = cell
      } else if (variable.type === 'color') {
        const color = normalizeHexColor(cell)
        if (cell && !color) warnings.push(`Row ${rowIndex + 2}: invalid color in ${variable.name}`)
        values[variable.id] = color
      } else if (variable.type === 'boolean') {
        const toggle = parseBooleanCell(cell)
        if (cell && toggle === null) warnings.push(`Row ${rowIndex + 2}: invalid toggle in ${variable.name}`)
        values[variable.id] = toggle ?? false
      } else {
        values[variable.id] = await resolveImageCell(cell, rowIndex + 2)
      }
    }
    rows.push({ id: newId(), values })
  }

  const feed = await createFeed(db, workspaceId, brandId, { name: input.name, variables, rows }, createdBy)
  return { feed, matchedAssets, importedUrls, warnings }
}

function toCreator(
  id: string | null | undefined,
  name: string | null | undefined,
  email: string | null | undefined,
): FeedCreator | null {
  if (!id) return null
  return { id, name: name ?? '', email: email ?? '' }
}

async function readActor(db: Db, userId: string | null | undefined): Promise<FeedCreator | null> {
  if (!userId) return null
  const [user] = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  return user ? toCreator(user.id, user.name, user.email) : null
}
