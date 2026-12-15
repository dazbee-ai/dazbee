// A brand scan's past ads: each ad or post it keeps, its picture fetched with the safe fetch and added to the brand's
// asset library tagged past-ad, and its row in the past ads; an ad already stored with its read is neither fetched
// nor read again, and a removed one is never added back. Each ad read is written on its past ad.
import { and, eq } from 'drizzle-orm'

import { newId, pastAds } from '@dazbee/db'
import { type AdRead, AdReadAnswer, adReadOf, type CallOutput, MAX_UPLOAD_BYTES, PAST_AD_TAG } from '@dazbee/schema'

import type { ScrapedAd } from '../functions/types.ts'
import { outsidePictureType } from '../outside/outside-picture.ts'
import { FetchRefused, safeFetch } from '../outside/safe-fetch.ts'
import { pictureAssets, PictureRefused } from './assets.ts'
import type { FeatureRun } from './types.ts'

/** A past ad as the brand had it before the scan: its id, its read, and whether the person removed it. */
export interface StoredPastAd {
  id: string
  read: AdRead | null
  removed: boolean
}

/** An ad the scan kept, as a past ad: its row's id, its read when it has one, and its picture's key while it has none. */
export interface KeptPastAd extends ScrapedAd {
  pastAdId: string
  read: AdRead | null
  pictureKey: string | null
}

/** How long fetching one ad's picture may take. */
const PICTURE_TIMEOUT_MS = 20_000

/** How many pictures a scan fetches at once. */
const FETCHES_AT_ONCE = 4

/** The key a past ad is known by in a brand: where it came from and its id there. */
export function pastAdKey(ad: Pick<ScrapedAd, 'source' | 'sourceId'>): string {
  return `${ad.source} ${ad.sourceId}`
}

/** The brand's past ads, by their key. */
export async function storedPastAds(on: FeatureRun, brand: string): Promise<Map<string, StoredPastAd>> {
  const rows = await on.db
    .select({
      id: pastAds.id,
      source: pastAds.source,
      sourceId: pastAds.sourceId,
      read: pastAds.read,
      removedAt: pastAds.removedAt,
    })
    .from(pastAds)
    .where(and(eq(pastAds.brandId, brand), eq(pastAds.workspaceId, on.workspace)))
  return new Map(rows.map((row) => [pastAdKey(row), { id: row.id, read: row.read, removed: row.removedAt !== null }]))
}

/**
 * Keeps `ads` as past ads of the brand, in their order: one stored with its read as it is, every other one with its
 * picture fetched and added to the brand's library, and its row written. An ad the person removed, or whose picture
 * can't be fetched or isn't one the library takes, is left out.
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
    if (before?.read) return { ...ad, pastAdId: before.id, read: before.read, pictureKey: null }
    try {
      return await addPastAd(on, brand, ad)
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

/** Fetches `ad`'s picture, adds it to the brand's library and writes its past ad; the past ad kept. */
async function addPastAd(on: FeatureRun, brand: { id: string; name: string }, ad: ScrapedAd): Promise<KeptPastAd> {
  const file = await safeFetch(ad.picture, { maxBytes: MAX_UPLOAD_BYTES, timeoutMs: PICTURE_TIMEOUT_MS }, on.outside)
  const type = outsidePictureType(file, (message) => new PictureRefused(message))
  const pictureKey = await on.files.save(file.bytes, type)
  const name = `${brand.name} ${ad.source === 'instagram' ? 'post' : 'ad'}`
  const assets = pictureAssets({ workspace: on.workspace, brand: brand.id, name })
  const pastAdId = await on.db.transaction(async (tx) => {
    const assetId = await assets.record(tx, { key: pictureKey, bytes: file.bytes }, PAST_AD_TAG)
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
      })
      .onConflictDoUpdate({
        target: [pastAds.brandId, pastAds.source, pastAds.sourceId],
        set: { assetId, link: ad.link, startedAt: ad.startedAt },
      })
      .returning({ id: pastAds.id })
    if (!row) throw new Error(`the past ad ${pastAdKey(ad)} was not written`)
    return row.id
  })
  return { ...ad, pastAdId, read: null, pictureKey }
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
