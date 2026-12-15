// The Products feed: the brand feed a brand scan fills from the brand's shop, one row for each variant you can buy,
// each with its own price and photo, its photos brought into the brand's asset library. A later scan refreshes it:
// it adds the shop's new variants, and updates the price and photo of each row the person hasn't edited, matched by
// the shop's own key; it never deletes a row, and never adds back one the person removed. Once the person deletes
// the feed, no scan makes it again.
import { createHash } from 'node:crypto'

import { and, eq, isNotNull, isNull } from 'drizzle-orm'

import { assets, brandKits, type Db, feedRows, feeds, newId, type Tx } from '@dazbee/db'
import {
  type FeedVariable,
  MAX_FEED_ROWS,
  MAX_UPLOAD_BYTES,
  PRODUCT_TAG,
  sameFeedValues,
  type VariantCellValue,
} from '@dazbee/schema'

import { NEVER_SAVED } from '../brand-kit/save.ts'
import type { ShopItem } from '../functions/shop.ts'
import { outsidePictureType } from '../outside/outside-picture.ts'
import { FetchRefused, safeFetch } from '../outside/safe-fetch.ts'
import { pictureAssets, PictureRefused } from './assets.ts'
import type { FeatureRun } from './types.ts'

/** The brand a scan fills the feed of: its id and its name. */
export interface FeedBrand {
  id: string
  name: string
}

/** What the scan's feed is named when it is made. */
export const PRODUCTS_FEED_NAME = 'Products'

/** The scan's feed's columns, as it makes them. */
export const PRODUCT_COLUMNS: readonly FeedVariable[] = [
  { id: 'product', name: 'Product', type: 'text' },
  { id: 'option', name: 'Option', type: 'text' },
  { id: 'price', name: 'Price', type: 'text' },
  { id: 'photo', name: 'Photo', type: 'image' },
  { id: 'link', name: 'Link', type: 'text' },
  { id: 'description', name: 'Description', type: 'text' },
]

/** How long fetching one photo may take. */
const PHOTO_TIMEOUT_MS = 20_000

/** How many photos are fetched at once. */
const PHOTOS_AT_ONCE = 6

/** The most characters of an asset's name a photo's takes. */
const PHOTO_NAME_CHARS = 120

/**
 * Writes the shop's `items` into the brand's Products feed: makes it with them when the brand has none and the
 * person never deleted it; otherwise adds the items it lacks, and updates the price and photo of each row matched by
 * its key that the person hasn't edited. A photo that can't be brought in is left out, or left as it was.
 */
export async function writeProductsFeed(on: FeatureRun, brand: FeedBrand, items: readonly ShopItem[]): Promise<void> {
  if (items.length === 0 || (await feedDeleted(on, brand.id))) return
  const feed = await scanFeed(on, brand.id)
  const rows = feed ? await rowsOf(on.db, feed.id) : []
  const byKey = new Map(rows.flatMap((row) => (row.sourceKey ? [[row.sourceKey, row] as const] : [])))
  const removed = new Set(feed?.removedSourceKeys ?? [])
  const room = MAX_FEED_ROWS - rows.length
  const added = items.filter((item) => !byKey.has(item.key) && !removed.has(item.key)).slice(0, Math.max(0, room))
  const updated = items.flatMap((item) => {
    const row = byKey.get(item.key)
    return row && !row.editedAt ? [{ item, row }] : []
  })
  const newPhoto = updated.filter(({ item, row }) => item.photo !== row.sourcePhoto).map(({ item }) => item)
  const photos = await addPhotos(on, brand, [...added, ...newPhoto])
  const now = new Date()
  if (!feed) {
    await on.db.transaction(async (tx) => {
      const id = newId()
      const [made] = await tx
        .insert(feeds)
        .values({
          id,
          workspaceId: on.workspace,
          brandId: brand.id,
          name: PRODUCTS_FEED_NAME,
          variables: [...PRODUCT_COLUMNS],
          fromScan: true,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: feeds.id })
      // Another scan made the brand's feed meanwhile, and that one stands.
      if (!made) return
      await insertRows(tx, id, 0, added, PRODUCT_COLUMNS, photos, now)
    })
    return
  }
  const changes = updated.flatMap(({ item, row }) => {
    const values = { ...row.values, ...refreshed(item, feed.variables, photos) }
    const photo = item.photo && photos.has(item.photo) ? item.photo : row.sourcePhoto
    return sameFeedValues(values, row.values) && photo === row.sourcePhoto
      ? []
      : [{ id: row.id, values, sourcePhoto: photo }]
  })
  if (added.length === 0 && changes.length === 0) return
  await on.db.transaction(async (tx) => {
    for (const change of changes) {
      await tx
        .update(feedRows)
        .set({ values: change.values, sourcePhoto: change.sourcePhoto, updatedAt: now })
        // A row the person edited since it was read stays theirs.
        .where(and(eq(feedRows.id, change.id), eq(feedRows.feedId, feed.id), isNull(feedRows.editedAt)))
    }
    const next = rows.reduce((last, row) => Math.max(last, row.position + 1), 0)
    await insertRows(tx, feed.id, next, added, feed.variables, photos, now)
    await tx.update(feeds).set({ updatedAt: now }).where(eq(feeds.id, feed.id))
  })
}

/** Marks the brand's Products feed deleted, so that no scan makes it again; written beside the kit, as never saved. */
export async function markProductsFeedDeleted(db: Db | Tx, workspace: string, brand: string): Promise<void> {
  await db
    .insert(brandKits)
    .values({ brandId: brand, workspaceId: workspace, updatedAt: NEVER_SAVED, productsFeedDeleted: true })
    .onConflictDoUpdate({ target: brandKits.brandId, set: { productsFeedDeleted: true } })
}

/** Whether the person deleted the brand's Products feed. */
async function feedDeleted(on: FeatureRun, brand: string): Promise<boolean> {
  const [kit] = await on.db
    .select({ deleted: brandKits.productsFeedDeleted })
    .from(brandKits)
    .where(and(eq(brandKits.brandId, brand), eq(brandKits.workspaceId, on.workspace)))
  return kit?.deleted ?? false
}

/** The brand's feed the scan made, if it has one. */
async function scanFeed(on: FeatureRun, brand: string) {
  const [feed] = await on.db
    .select({ id: feeds.id, variables: feeds.variables, removedSourceKeys: feeds.removedSourceKeys })
    .from(feeds)
    .where(and(eq(feeds.workspaceId, on.workspace), eq(feeds.brandId, brand), eq(feeds.fromScan, true)))
  return feed ?? null
}

/** The feed's rows: each one's id, place, values, shop key and when the person last edited it. */
function rowsOf(db: Db, feed: string) {
  return db
    .select({
      id: feedRows.id,
      position: feedRows.position,
      values: feedRows.values,
      sourceKey: feedRows.sourceKey,
      sourcePhoto: feedRows.sourcePhoto,
      editedAt: feedRows.editedAt,
    })
    .from(feedRows)
    .where(eq(feedRows.feedId, feed))
}

/**
 * Brings each item's photo into the brand's asset library, each link once and a few at a time: the asset of each
 * photo link that could be brought in.
 */
async function addPhotos(on: FeatureRun, brand: FeedBrand, items: readonly ShopItem[]): Promise<Map<string, string>> {
  const named = new Map<string, string>()
  for (const item of items) {
    if (item.photo && !named.has(item.photo)) named.set(item.photo, photoName(item))
  }
  const links = [...named.keys()]
  const assets = new Map<string, string>()
  let next = 0
  const worker = async () => {
    while (next < links.length) {
      const link = links[next++]
      if (!link) continue
      const asset = await addPhoto(on, brand, link, named.get(link) ?? brand.name)
      if (asset) assets.set(link, asset)
    }
  }
  await Promise.all(Array.from({ length: Math.min(PHOTOS_AT_ONCE, links.length) }, worker))
  return assets
}

/** What a photo's asset is named: its product, and its option when it has one. */
function photoName(item: ShopItem): string {
  return (item.option ? `${item.product} ${item.option}` : item.product).slice(0, PHOTO_NAME_CHARS)
}

/**
 * The photo at `link` added to the brand's asset library as a picture from outside is, tagged product: its asset's
 * id, or null when it can't be fetched or isn't a picture the library takes.
 */
async function addPhoto(on: FeatureRun, brand: FeedBrand, link: string, name: string): Promise<string | null> {
  try {
    const file = await safeFetch(link, { maxBytes: MAX_UPLOAD_BYTES, timeoutMs: PHOTO_TIMEOUT_MS }, on.outside)
    const type = outsidePictureType(file, (message) => new PictureRefused(message))
    if (await deletedAsset(on, brand, file.bytes)) return null
    const key = await on.files.save(file.bytes, type)
    const library = pictureAssets({ workspace: on.workspace, brand: brand.id, name })
    return await on.db.transaction((tx) => library.record(tx, { key, bytes: file.bytes }, PRODUCT_TAG))
  } catch (error) {
    const expected = error instanceof FetchRefused || error instanceof PictureRefused
    const log = expected ? console.warn : console.error
    log(JSON.stringify({ msg: 'brand scan product photo left out', brand: brand.id, error: String(error) }))
    return null
  }
}

/** Whether the person deleted the brand's asset of these bytes, which a scan never brings back. */
async function deletedAsset(on: FeatureRun, brand: FeedBrand, bytes: Uint8Array): Promise<boolean> {
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const [deleted] = await on.db
    .select({ id: assets.id })
    .from(assets)
    .where(
      and(
        eq(assets.workspaceId, on.workspace),
        eq(assets.brandId, brand.id),
        eq(assets.sha256, sha256),
        isNotNull(assets.deletedAt),
      ),
    )
  return deleted !== undefined
}

/** Adds the items as rows of the feed from place `first` on, each with its values for the feed's columns. */
async function insertRows(
  tx: Tx,
  feed: string,
  first: number,
  items: readonly ShopItem[],
  columns: readonly FeedVariable[],
  photos: ReadonlyMap<string, string>,
  now: Date,
): Promise<void> {
  if (items.length === 0) return
  await tx.insert(feedRows).values(
    items.map((item, index) => ({
      id: newId(),
      feedId: feed,
      position: first + index,
      values: rowValues(item, columns, photos),
      sourceKey: item.key,
      sourcePhoto: item.photo && photos.has(item.photo) ? item.photo : null,
      createdAt: now,
      updatedAt: now,
    })),
  )
}

/** An item's values for each of the scan's columns the feed still has. */
function rowValues(
  item: ShopItem,
  columns: readonly FeedVariable[],
  photos: ReadonlyMap<string, string>,
): Record<string, VariantCellValue> {
  const all: Record<string, VariantCellValue> = {
    product: item.product,
    option: item.option,
    price: item.price,
    photo: item.photo ? (photos.get(item.photo) ?? null) : null,
    link: item.link ?? '',
    description: item.description,
  }
  return forColumns(all, columns)
}

/**
 * The price and photo a refresh writes into a row, for those of the scan's columns the feed still has: a photo only
 * when it was brought in.
 */
function refreshed(
  item: ShopItem,
  columns: readonly FeedVariable[],
  photos: ReadonlyMap<string, string>,
): Record<string, VariantCellValue> {
  const photo = item.photo ? photos.get(item.photo) : undefined
  return forColumns({ price: item.price, ...(photo ? { photo } : {}) }, columns)
}

/** `values` for only those of the scan's columns the feed still has, each of the type the scan made it. */
function forColumns(values: Record<string, VariantCellValue>, columns: readonly FeedVariable[]) {
  const types = new Map(PRODUCT_COLUMNS.map((column) => [column.id, column.type]))
  const ids = new Set(columns.filter((column) => types.get(column.id) === column.type).map((column) => column.id))
  return Object.fromEntries(Object.entries(values).filter(([id]) => ids.has(id)))
}
