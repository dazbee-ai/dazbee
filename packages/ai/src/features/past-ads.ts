// A brand scan's past ads: each collected item its screen keeps as the brand's own design, its picture fetched with
// the safe fetch and added to the brand's asset library tagged past-ad, and its row in the past ads with its screen;
// an item already stored is not fetched again, and one the person removed, or whose picture they deleted from the
// library, is never added back. A stored past ad the screen sets aside is dropped, its picture with it when only past
// ads showed it. Each full read is written on the past ad it reads. Pictures a scan's calls only look at, such as the
// items the screen sorts and a carousel's other slides, are stored as the job's temporary files, apart from the
// library.
import { and, eq, inArray, isNotNull, isNull, ne, notExists, or, sql } from 'drizzle-orm'

import { assets, newId, pastAds } from '@dazbee/db'
import {
  type AdRead,
  type FullRead,
  MAX_UPLOAD_BYTES,
  PAST_AD_TAG,
  type PastAdScreen,
  type PastAdSource,
} from '@dazbee/schema'

import type { CollectedItem, ScrapedAd } from '../functions/types.ts'
import { outsidePictureType } from '../outside/outside-picture.ts'
import { FetchRefused, safeFetch } from '../outside/safe-fetch.ts'
import { pictureAssets, PictureRefused } from './assets.ts'
import type { FeatureRun } from './types.ts'

/**
 * A past ad as the brand had it before the scan: its id, where it came from and its id there, its link and when it
 * started, its picture's asset and stored original, its ad read, its screen, its full read, and whether the person
 * removed it or deleted its picture.
 */
export interface StoredPastAd {
  id: string
  source: PastAdSource
  sourceId: string
  link: string | null
  startedAt: Date | null
  assetId: string
  pictureKey: string | null
  read: AdRead | null
  screen: PastAdScreen | null
  fullRead: FullRead | null
  removed: boolean
}

/**
 * An item the scan kept, as a past ad: its row's id, its ad read and full read when it has them, and its picture's
 * stored original.
 */
export interface KeptPastAd extends CollectedItem {
  pastAdId: string
  read: AdRead | null
  fullRead: FullRead | null
  pictureKey: string | null
}

/** A collected item and what the screen answered of it. */
export interface ScreenedItem {
  item: CollectedItem
  screen: PastAdScreen
}

/** How long fetching one ad's picture may take. */
const PICTURE_TIMEOUT_MS = 20_000

/** How many past ads' pictures a scan fetches at once. */
const FETCHES_AT_ONCE = 16

/** How many pictures for its calls to look at a scan fetches at once. */
const PICTURES_AT_ONCE = 16

/** A blank grey picture, one pixel, in place of a picture that can't be fetched. */
const BLANK_PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGM4AQAAygDJmcpdfgAAAABJRU5ErkJggg=='),
  (char) => char.charCodeAt(0),
)

/** The key a past ad is known by in a brand: where it came from and its id there. */
export function pastAdKey(ad: Pick<ScrapedAd, 'source' | 'sourceId'>): string {
  return `${ad.source} ${ad.sourceId}`
}

/** The brand's past ads, by their key. */
export async function storedPastAds(on: FeatureRun, brand: string): Promise<Map<string, StoredPastAd>> {
  const rows = await on.db
    .select({
      id: pastAds.id,
      assetId: pastAds.assetId,
      pictureKey: pastAds.pictureKey,
      source: pastAds.source,
      sourceId: pastAds.sourceId,
      link: pastAds.link,
      startedAt: pastAds.startedAt,
      read: pastAds.read,
      screen: pastAds.screen,
      fullRead: pastAds.fullRead,
      removedAt: pastAds.removedAt,
      deletedAt: assets.deletedAt,
    })
    .from(pastAds)
    .innerJoin(assets, eq(assets.id, pastAds.assetId))
    .where(and(eq(pastAds.brandId, brand), eq(pastAds.workspaceId, on.workspace)))
  return new Map(
    rows.map(({ removedAt, deletedAt, ...row }) => [
      pastAdKey(row),
      { ...row, removed: removedAt !== null || deletedAt !== null },
    ]),
  )
}

/**
 * Keeps each of `screened` as a past ad of the brand with its screen, in their order: one stored before keeps its
 * picture, every other one has its picture fetched and added to the brand's library. An item the person removed, or
 * whose picture can't be fetched or isn't one the library takes, is left out.
 */
export async function keepScreened(
  on: FeatureRun,
  brand: { id: string; name: string },
  screened: readonly ScreenedItem[],
  stored: ReadonlyMap<string, StoredPastAd>,
): Promise<KeptPastAd[]> {
  const kept = await inTurns(screened, FETCHES_AT_ONCE, async ({ item, screen }): Promise<KeptPastAd | null> => {
    const before = stored.get(pastAdKey(item))
    if (before?.removed) return null
    try {
      if (before?.pictureKey) {
        await on.db
          .update(pastAds)
          .set({ screen, ...collectedOf(item) })
          .where(and(eq(pastAds.id, before.id), eq(pastAds.workspaceId, on.workspace)))
        return keptOf(item, before)
      }
      return await addPastAd(on, brand, item, before ?? null, screen)
    } catch (error) {
      const expected = error instanceof FetchRefused || error instanceof PictureRefused
      const log = expected ? console.warn : console.error
      log(JSON.stringify({ msg: 'past ad left out', brand: brand.id, ad: pastAdKey(item), error: String(error) }))
      return null
    }
  })
  return kept.filter((ad): ad is KeptPastAd => ad !== null)
}

/**
 * Drops each of `items` the brand stored as a past ad, the screen having set it aside, and each picture of one dropped
 * when only past ads showed it and none still does; one the person removed, or whose picture they deleted, stays, so
 * it is never added back.
 */
export async function dropSetAside(
  on: FeatureRun,
  items: readonly CollectedItem[],
  stored: ReadonlyMap<string, StoredPastAd>,
): Promise<void> {
  const ids = items.flatMap((item) => {
    const before = stored.get(pastAdKey(item))
    return before && !before.removed ? [before.id] : []
  })
  if (ids.length === 0) return
  await on.db.transaction(async (tx) => {
    const dropped = await tx
      .delete(pastAds)
      .where(and(inArray(pastAds.id, ids), eq(pastAds.workspaceId, on.workspace), isNull(pastAds.removedAt)))
      .returning({ assetId: pastAds.assetId })
    if (dropped.length === 0) return
    const shown = tx.select({ id: pastAds.id }).from(pastAds).where(eq(pastAds.assetId, assets.id))
    await tx
      .update(assets)
      .set({ deletedAt: new Date() })
      .where(
        and(
          inArray(
            assets.id,
            dropped.map(({ assetId }) => assetId),
          ),
          eq(assets.workspaceId, on.workspace),
          isNull(assets.deletedAt),
          sql`${assets.tags} = array[${PAST_AD_TAG}]::text[]`,
          notExists(shown),
        ),
      )
  })
}

/**
 * Each of `items` an earlier scan's screen kept, as the past ad it is, with what this scan collected of it written on
 * its row; none the person removed, nor any without its picture's stored original.
 */
export async function keptBefore(
  on: FeatureRun,
  items: readonly CollectedItem[],
  stored: ReadonlyMap<string, StoredPastAd>,
): Promise<KeptPastAd[]> {
  const kept: KeptPastAd[] = []
  for (const item of items) {
    const before = stored.get(pastAdKey(item))
    if (!before || before.removed || !before.pictureKey || !before.screen?.keep) continue
    await on.db
      .update(pastAds)
      .set(collectedOf(item))
      .where(and(eq(pastAds.id, before.id), eq(pastAds.workspaceId, on.workspace)))
    kept.push(keptOf(item, before))
  }
  return kept
}

/** Writes each of `reads`, by the past ad it reads, on that past ad, and keeps it there; one read before stays. */
export async function writeFullReads(on: FeatureRun, reads: ReadonlyMap<KeptPastAd, FullRead>): Promise<void> {
  for (const [ad, fullRead] of reads) {
    if (ad.fullRead) continue
    await on.db
      .update(pastAds)
      .set({ fullRead })
      .where(and(eq(pastAds.id, ad.pastAdId), eq(pastAds.workspaceId, on.workspace)))
    ad.fullRead = fullRead
  }
}

/**
 * Writes each design of `designs` on the brand's past ads: its first version the person hasn't removed leads it and
 * stands alone, and each of its other versions names that lead; a design all of whose versions were removed is led by
 * its first. A past ad that named one of these as its lead before stands alone again, so no lead names a lead.
 */
export async function writeLeads(
  on: FeatureRun,
  brand: string,
  designs: readonly { lead: { pastAdId: string }; repeats: readonly { pastAdId: string }[] }[],
): Promise<void> {
  const ids = designs.flatMap((design) => [design.lead.pastAdId, ...design.repeats.map((ad) => ad.pastAdId)])
  if (ids.length === 0) return
  await on.db.transaction(async (tx) => {
    const ofBrand = and(eq(pastAds.workspaceId, on.workspace), eq(pastAds.brandId, brand))
    const removed = new Set(
      (
        await tx
          .select({ id: pastAds.id })
          .from(pastAds)
          .where(and(ofBrand, inArray(pastAds.id, ids), isNotNull(pastAds.removedAt)))
      ).map((row) => row.id),
    )
    await tx
      .update(pastAds)
      .set({ leadId: null })
      .where(and(ofBrand, or(inArray(pastAds.id, ids), inArray(pastAds.leadId, ids))))
    for (const design of designs) {
      const versions = [design.lead.pastAdId, ...design.repeats.map((ad) => ad.pastAdId)]
      const lead = versions.find((id) => !removed.has(id)) ?? design.lead.pastAdId
      const repeats = versions.filter((id) => id !== lead)
      if (repeats.length === 0) continue
      await tx
        .update(pastAds)
        .set({ leadId: lead })
        .where(and(ofBrand, inArray(pastAds.id, repeats)))
    }
  })
}

/**
 * The stored files at `keys`, in order, read a few at a time; a file that can't be read is logged and gives no bytes,
 * which a grid draws as a white tile.
 */
export async function storedPictures(on: FeatureRun, keys: readonly string[]): Promise<Uint8Array[]> {
  return inTurns(keys, PICTURES_AT_ONCE, async (key) => {
    try {
      return await on.files.read(key)
    } catch (error) {
      console.error(JSON.stringify({ msg: 'stored picture unread', job: on.job, key, error: String(error) }))
      return new Uint8Array()
    }
  })
}

/** Deletes the job's temporary files; when they can't be deleted, that is logged and they are left. */
export async function removeTemporary(on: FeatureRun): Promise<void> {
  try {
    await on.files.removeTemporary(on.job)
  } catch (error) {
    console.error(JSON.stringify({ msg: 'temporary files left', job: on.job, error: String(error) }))
  }
}

/**
 * Stores each picture of `urls`, fetched with the safe fetch, as a temporary file of the job's that calls look at:
 * their keys, in their order, a blank picture in place of one that can't be fetched or isn't a picture the library
 * takes, so a retried attempt numbers the same pictures alike.
 */
export async function temporaryPictures(on: FeatureRun, urls: readonly string[]): Promise<string[]> {
  return inTurns(urls, PICTURES_AT_ONCE, async (url) => {
    try {
      const file = await safeFetch(url, { maxBytes: MAX_UPLOAD_BYTES, timeoutMs: PICTURE_TIMEOUT_MS }, on.outside)
      const type = outsidePictureType(file, (message) => new PictureRefused(message))
      return await on.files.saveTemporary(on.job, file.bytes, type)
    } catch (error) {
      const expected = error instanceof FetchRefused || error instanceof PictureRefused
      const log = expected ? console.warn : console.error
      log(JSON.stringify({ msg: 'picture left blank', job: on.job, error: String(error) }))
      return on.files.saveTemporary(on.job, BLANK_PNG, 'image/png')
    }
  })
}

/**
 * Fetches `ad`'s picture, adds it to the brand's library and writes its past ad, with its days running, ad type,
 * caption and notes when the scan collected them; the past ad kept. A past ad stored before with another picture
 * leaves that picture's asset deleted, unless another past ad shows it too.
 */
async function addPastAd(
  on: FeatureRun,
  brand: { id: string; name: string },
  ad: CollectedItem,
  before: StoredPastAd | null,
  screen: PastAdScreen,
): Promise<KeptPastAd> {
  const file = await safeFetch(ad.picture, { maxBytes: MAX_UPLOAD_BYTES, timeoutMs: PICTURE_TIMEOUT_MS }, on.outside)
  const type = outsidePictureType(file, (message) => new PictureRefused(message))
  const pictureKey = await on.files.save(file.bytes, type)
  const name = `${brand.name} ${ad.source === 'instagram' ? 'post' : 'ad'}`
  const library = pictureAssets({ workspace: on.workspace, brand: brand.id, name })
  const pastAdId = await on.db.transaction(async (tx) => {
    const assetId = await library.record(tx, { key: pictureKey, bytes: file.bytes }, PAST_AD_TAG)
    const [row] = await tx
      .insert(pastAds)
      .values({
        id: newId(),
        workspaceId: on.workspace,
        brandId: brand.id,
        assetId,
        source: ad.source,
        sourceId: ad.sourceId,
        link: ad.link,
        startedAt: ad.startedAt,
        pictureKey,
        screen,
        ...collectedOf(ad),
      })
      .onConflictDoUpdate({
        target: [pastAds.brandId, pastAds.source, pastAds.sourceId],
        set: {
          assetId,
          pictureKey,
          link: ad.link,
          startedAt: ad.startedAt,
          screen,
          ...collectedOf(ad),
        },
      })
      .returning({ id: pastAds.id })
    if (!row) throw new Error(`the past ad ${pastAdKey(ad)} was not written`)
    if (before && before.assetId !== assetId) {
      const shown = tx
        .select({ id: pastAds.id })
        .from(pastAds)
        .where(and(eq(pastAds.assetId, before.assetId), ne(pastAds.id, row.id)))
      await tx
        .update(assets)
        .set({ deletedAt: new Date() })
        .where(
          and(
            eq(assets.id, before.assetId),
            isNull(assets.deletedAt),
            sql`${assets.tags} = array[${PAST_AD_TAG}]::text[]`,
            notExists(shown),
          ),
        )
    }
    return row.id
  })
  return { ...ad, pastAdId, read: null, fullRead: null, pictureKey }
}

/** `item` kept as the past ad `before` is. */
export function keptOf(item: CollectedItem, before: StoredPastAd): KeptPastAd {
  return { ...item, pastAdId: before.id, read: before.read, fullRead: before.fullRead, pictureKey: before.pictureKey }
}

/** Runs `task` on each of `items`, at most `atOnce` at a time; their results, in order. */
async function inTurns<T, R>(items: readonly T[], atOnce: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const place = next++
      results[place] = await task(items[place] as T)
    }
  }
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker))
  return results
}

/** What a scan collected of `item` beyond its scrape, as a past ad stores it. */
function collectedOf(item: CollectedItem) {
  return { daysRunning: item.daysRunning, adType: item.adType, caption: item.caption, notes: item.notes }
}
