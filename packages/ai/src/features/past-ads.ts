// A brand scan's past ads: each collected item its screen keeps as the brand's own design, its picture fetched with
// the safe fetch and added to the brand's asset library tagged past-ad, and its row in the past ads with its screen;
// an item already stored is not fetched again, and one the person removed, or whose picture they deleted from the
// library, is never added back. Each kept past ad without its full read is given to one full read call of the scan's
// job, kept on its row, as its screen's job is, so a retried scan screens and reads it in the same call; each full
// read is written on its past ad. Pictures a scan's calls only look at, such as the items the screen sorts and a
// carousel's other slides, are stored as the job's temporary files, apart from the library.
import { and, eq, inArray, isNull, ne, notExists, sql } from 'drizzle-orm'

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
 * started, its picture's asset and stored original, its ad read, its screen and the job that screened it, its full
 * read, the job and full read call it was given to, and whether the person removed it or deleted its picture.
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
  screenJob: string | null
  fullRead: FullRead | null
  readJob: string | null
  readCall: number | null
  removed: boolean
}

/**
 * An item the scan kept, as a past ad: its row's id, its ad read and full read when it has them, its picture's stored
 * original, and the full read call of the scan's job it is given to, if any.
 */
export interface KeptPastAd extends CollectedItem {
  pastAdId: string
  read: AdRead | null
  fullRead: FullRead | null
  pictureKey: string | null
  readCall: number | null
}

/** A collected item and what the screen answered of it. */
export interface ScreenedItem {
  item: CollectedItem
  screen: PastAdScreen
}

/** How long fetching one ad's picture may take. */
const PICTURE_TIMEOUT_MS = 20_000

/** How many past ads' pictures a scan fetches at once. */
const FETCHES_AT_ONCE = 4

/** How many pictures for its calls to look at a scan fetches at once. */
const PICTURES_AT_ONCE = 8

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
      screenJob: pastAds.screenJob,
      fullRead: pastAds.fullRead,
      readJob: pastAds.readJob,
      readCall: pastAds.readCall,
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
          .set({ screen, screenJob: on.job, ...collectedOf(item) })
          .where(and(eq(pastAds.id, before.id), eq(pastAds.workspaceId, on.workspace)))
        return keptOf(item, before, on.job)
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
 * Writes the screen of each of `screened` the brand stored before as a past ad, which the screen set aside, on its row,
 * so no later scan keeps it; one the person removed stays as it is.
 */
export async function setAsideStored(
  on: FeatureRun,
  screened: readonly ScreenedItem[],
  stored: ReadonlyMap<string, StoredPastAd>,
): Promise<void> {
  for (const { item, screen } of screened) {
    const before = stored.get(pastAdKey(item))
    if (!before || before.removed) continue
    await on.db
      .update(pastAds)
      .set({ screen, screenJob: on.job, ...collectedOf(item) })
      .where(and(eq(pastAds.id, before.id), eq(pastAds.workspaceId, on.workspace)))
  }
}

/**
 * Each of `items` a screen of another job kept before, as the past ad it is, with what this scan collected of it
 * written on its row; none the person removed, nor any without its picture's stored original.
 */
export async function keptBefore(
  on: FeatureRun,
  items: readonly CollectedItem[],
  stored: ReadonlyMap<string, StoredPastAd>,
): Promise<KeptPastAd[]> {
  const kept: KeptPastAd[] = []
  for (const item of items) {
    const before = stored.get(pastAdKey(item))
    if (!before || before.removed || !before.pictureKey || !screenedBefore(before, on.job) || !before.screen?.keep)
      continue
    await on.db
      .update(pastAds)
      .set(collectedOf(item))
      .where(and(eq(pastAds.id, before.id), eq(pastAds.workspaceId, on.workspace)))
    kept.push(keptOf(item, before, on.job))
  }
  return kept
}

/** Whether a stored past ad was screened by a job other than `job`, so a scan doesn't screen it again. */
export function screenedBefore(ad: StoredPastAd, job: string): boolean {
  return ad.screen !== null && ad.screenJob !== job
}

/**
 * Gives each of `ads` without its full read to one of the full read calls `calls`, at most `perCall` a call, and keeps
 * it on its row; the ads each call reads, in their order. An ad this job gave to a call before stays with it, read or
 * not, so a call an earlier attempt made numbers the same ads; the rest fill the calls no ad was given to yet.
 */
export async function planReads(
  on: FeatureRun,
  ads: readonly KeptPastAd[],
  calls: readonly number[],
  perCall: number,
): Promise<Map<number, KeptPastAd[]>> {
  const plan = new Map<number, KeptPastAd[]>(calls.map((call) => [call, []]))
  for (const ad of ads) if (ad.readCall !== null) plan.get(ad.readCall)?.push(ad)
  const free = calls.filter((call) => plan.get(call)?.length === 0)
  const waiting = ads.filter((ad) => !ad.fullRead && (ad.readCall === null || !plan.has(ad.readCall)))
  for (const [turn, call] of free.entries()) {
    const given = waiting.slice(turn * perCall, (turn + 1) * perCall)
    if (given.length === 0) break
    plan.set(call, given)
    await on.db
      .update(pastAds)
      .set({ readJob: on.job, readCall: call })
      .where(
        and(
          inArray(
            pastAds.id,
            given.map((ad) => ad.pastAdId),
          ),
          eq(pastAds.workspaceId, on.workspace),
        ),
      )
    for (const ad of given) ad.readCall = call
  }
  return plan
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
        screenJob: on.job,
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
          screenJob: on.job,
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
  return { ...ad, pastAdId, read: null, fullRead: null, pictureKey, readCall: null }
}

/** `item` kept as the past ad `before` is: the full read call this job gave it to, if any. */
function keptOf(item: CollectedItem, before: StoredPastAd, job: string): KeptPastAd {
  return {
    ...item,
    pastAdId: before.id,
    read: before.read,
    fullRead: before.fullRead,
    pictureKey: before.pictureKey,
    readCall: before.readJob === job ? before.readCall : null,
  }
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
