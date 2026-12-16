// A brand scan's past ads: each ad or post it keeps, its picture fetched with the safe fetch and added to the brand's
// asset library tagged past-ad, and its row in the past ads; an ad already stored with its read is neither fetched
// nor read again, one stored without its read is read again from the picture stored, and one the person removed, or
// whose picture they deleted from the library, is never added back. Each unread past ad is given to one read call of
// the scan's job, kept on its row, so a retried scan reads it in the same call; each ad read is written on its past ad.
// Pictures a scan's calls only look at, such as the posts the post pick sorts, are stored as the job's temporary
// files, apart from the library. A place's past ads a scan no longer keeps are dropped, their pictures with them when nothing else
// shows them; those the person removed stay, so they are never added back.
import { and, eq, inArray, isNotNull, isNull, ne, notExists, notInArray, sql } from 'drizzle-orm'

import { assets, newId, pastAds } from '@dazbee/db'
import {
  type AdRead,
  AdReadAnswer,
  adReadOf,
  type CallOutput,
  MAX_UPLOAD_BYTES,
  PAST_AD_TAG,
  type PastAdSource,
} from '@dazbee/schema'

import type { CollectedItem, ScrapedAd } from '../functions/types.ts'
import { outsidePictureType } from '../outside/outside-picture.ts'
import { FetchRefused, safeFetch } from '../outside/safe-fetch.ts'
import { pictureAssets, PictureRefused } from './assets.ts'
import type { FeatureRun } from './types.ts'

/**
 * A past ad as the brand had it before the scan: its id, where it came from and its id there, its link and when it
 * started, its picture's asset and stored original, its read, the job and read call it was given to, and whether the
 * person removed it or deleted its picture.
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
  readJob: string | null
  readCall: number | null
  removed: boolean
}

/**
 * An ad the scan kept, as a past ad: its row's id, its read when it has one, its picture's stored original, and the
 * read call of the scan's job it is given to, if any.
 */
export interface KeptPastAd extends ScrapedAd {
  pastAdId: string
  read: AdRead | null
  pictureKey: string | null
  readCall: number | null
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
 * Keeps `ads` as past ads of the brand, in their order: one stored with its read or its picture's original as it is,
 * every other one with its picture fetched and added to the brand's library, and its row written. An ad the person
 * removed, or whose picture can't be fetched or isn't one the library takes, is left out.
 */
export async function keepPastAds(
  on: FeatureRun,
  brand: { id: string; name: string },
  ads: readonly ScrapedAd[],
  stored: ReadonlyMap<string, StoredPastAd>,
): Promise<KeptPastAd[]> {
  const kept = await inTurns(ads, FETCHES_AT_ONCE, async (ad): Promise<KeptPastAd | null> => {
    const before = stored.get(pastAdKey(ad))
    if (before?.removed) return null
    if (before && (before.read || before.pictureKey)) {
      const readCall = before.readJob === on.job ? before.readCall : null
      return { ...ad, pastAdId: before.id, read: before.read, pictureKey: before.pictureKey, readCall }
    }
    try {
      return await addPastAd(on, brand, ad, before ?? null)
    } catch (error) {
      const expected = error instanceof FetchRefused || error instanceof PictureRefused
      const log = expected ? console.warn : console.error
      log(JSON.stringify({ msg: 'past ad left out', brand: brand.id, ad: pastAdKey(ad), error: String(error) }))
      return null
    }
  })
  return kept.filter((ad): ad is KeptPastAd => ad !== null)
}

/**
 * Gives each unread ad of `ads` to one of the read calls `calls`, at most `perCall` a call, and keeps it on its row;
 * the ads each call reads, in their order. An ad this job gave to a call before stays with it, read or not, so a call
 * an earlier attempt made numbers the same ads; the rest fill the calls no ad was given to yet.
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
  const waiting = ads.filter((ad) => !ad.read && (ad.readCall === null || !plan.has(ad.readCall)))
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

/**
 * Writes each read of an ad read call's `output` on the past ad it numbers among `ads`, the ads the call read in
 * order, and keeps it on that ad.
 */
export async function writeReads(on: FeatureRun, ads: readonly KeptPastAd[], output: CallOutput): Promise<void> {
  if (output.kind !== 'text') return
  const answer = AdReadAnswer.safeParse(output.json)
  if (!answer.success) return
  for (const each of answer.data.reads) {
    const ad = ads[each.n - 1]
    if (!ad || ad.read) continue
    const read = adReadOf(each)
    await on.db
      .update(pastAds)
      .set({ read })
      .where(and(eq(pastAds.id, ad.pastAdId), eq(pastAds.workspaceId, on.workspace)))
    ad.read = read
  }
}

/**
 * Drops the brand's past ads from `source` the scan no longer keeps, those in `kept` (by their ids) staying, and those
 * the person removed or whose picture they deleted too, so none is ever added back; each picture of one dropped goes
 * when only past ads showed it and none still does.
 */
export async function dropPastAds(
  on: FeatureRun,
  brand: string,
  source: PastAdSource,
  kept: ReadonlySet<string>,
): Promise<void> {
  await on.db.transaction(async (tx) => {
    const dropped = await tx
      .delete(pastAds)
      .where(
        and(
          eq(pastAds.brandId, brand),
          eq(pastAds.workspaceId, on.workspace),
          eq(pastAds.source, source),
          isNull(pastAds.removedAt),
          notExists(
            tx
              .select({ id: assets.id })
              .from(assets)
              .where(and(eq(assets.id, pastAds.assetId), isNotNull(assets.deletedAt))),
          ),
          ...(kept.size > 0 ? [notInArray(pastAds.id, [...kept])] : []),
        ),
      )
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
  ad: ScrapedAd,
  before: StoredPastAd | null,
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
        ...collectedOf(ad),
      })
      .onConflictDoUpdate({
        target: [pastAds.brandId, pastAds.source, pastAds.sourceId],
        set: { assetId, pictureKey, link: ad.link, startedAt: ad.startedAt, ...collectedOf(ad) },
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
  return { ...ad, pastAdId, read: null, pictureKey, readCall: null }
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

/** What a scan collected of `ad` beyond its scrape, as a past ad stores it; nothing for an ad it only scraped. */
function collectedOf(ad: ScrapedAd | CollectedItem) {
  if (!('pictures' in ad)) return {}
  return { daysRunning: ad.daysRunning, adType: ad.adType, caption: ad.caption, notes: ad.notes }
}
