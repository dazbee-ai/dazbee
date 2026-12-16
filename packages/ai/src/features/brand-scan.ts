// The brand scan: the brand's website scraped; its accounts found from the site's own links; every live image ad of its
// Facebook page, its LinkedIn ads and its Instagram posts collected; each screened from its first picture, notes and
// caption, up to 240 items with the ads first, and only those the screen keeps as the brand's own designs kept as past
// ads, each read in full from up to three of its pictures; an item the screen set aside is remembered so no later scan
// collects it, and one an earlier scan screened isn't screened again; a rescan of the same Instagram account collects
// only its posts since the last scan that screened; then its brand profile written from the site, the ads' reads and
// the accounts, and its brand style read from the kept ads' pictures. Once its calls end, the site's branding fills
// the kit's empty logo, colours and fonts, and the profile's voice the kit's empty voice, in one save, and the
// accounts found and the items set aside are written beside the kit. The scan stands on its site and its profile:
// without either it fails, and what the site gave is still filled in. A stage of ads that fails is left out. Beside
// the ads, its shop is read into the Products feed; a shop that can't be read is left out too. Every call is free to
// the workspace.
import { and, desc, eq, ne, sql } from 'drizzle-orm'

import { aiJobs, brandKits } from '@dazbee/db'
import {
  type AdRead,
  BRAND_SCAN_CALL,
  type BrandAccounts,
  BrandProfileAnswer,
  type BrandScanInput,
  type CallInput,
  type CallOutput,
  type FoundAccounts,
  FULL_READ_CALL_INDEXES,
  MAX_FULL_READS,
  MAX_SCREENED,
  type PastAdSource,
  SCREEN_CALL_INDEXES,
  STYLE_MAX_ADS,
  styleAnswerOf,
} from '@dazbee/schema'

import { collectedMetaAds, metaAdsOf, pageAdsCall, pageResultsOf, pageSearchCall } from '../functions/ad-library.ts'
import { profileCall } from '../functions/brand-profile.ts'
import { type StyleAd, styleCall } from '../functions/brand-style.ts'
import { fullReadCall, fullReadsOf, ITEMS_A_READ, PICTURES_AN_ITEM } from '../functions/full-read.ts'
import { collectedLinkedinAds, linkedinAdsCall } from '../functions/linkedin-ads.ts'
import { collectedPosts, postsCall, postsHandleOf } from '../functions/posts.ts'
import { ITEMS_A_SCREEN, screenCall, screensOf } from '../functions/screen.ts'
import { shopCall, shopItemsOf } from '../functions/shop.ts'
import { siteCall, type SiteRead, siteReadOf } from '../functions/site-scrape.ts'
import type { CollectedItem } from '../functions/types.ts'
import { plainName, type ScanAccounts, scanAccounts } from './brand-accounts.ts'
import { fillKitFromScan } from './brand-scan-kit.ts'
import {
  keepScreened,
  keptBefore,
  type KeptPastAd,
  pastAdKey,
  planReads,
  removeTemporary,
  screenedBefore,
  setAsideStored,
  type StoredPastAd,
  storedPastAds,
  temporaryPictures,
  writeFullReads,
} from './past-ads.ts'
import { writeProductsFeed } from './products-feed.ts'
import type { AiFeatureDef, FeatureCall, FeatureRun } from './types.ts'

/**
 * What a scan loads before its first call, and adds to as it goes: the person's corrections of the brand's accounts,
 * the brand's past ads before the scan, the items set aside before it, the Instagram account the last scan that
 * screened read and when it started; once its ads are collected, the items each screen call looks at with their
 * stored first pictures, by its call index, and the items an earlier scan kept that were collected again; the past
 * ads each screen call kept and the items it set aside; the past ads each full read call reads with their stored
 * pictures, by its call index; and the past ads kept from each place.
 */
interface ScanState {
  corrected: BrandAccounts['corrected']
  stored: ReadonlyMap<string, StoredPastAd>
  setAsideBefore: ReadonlySet<string>
  picked: { handle: string; at: Date } | null
  screens: Map<number, { items: CollectedItem[]; pictures: string[] }>
  keptBefore: KeptPastAd[]
  screened: Map<number, KeptPastAd[]>
  setAside: Set<string>
  reads: Map<number, { ads: KeptPastAd[]; pictures: string[][] }>
  kept: Record<PastAdSource, KeptPastAd[]>
}

/** Why a scan fails when its site's scrape gave no page to read. */
export const SITE_UNREADABLE = 'the website gave no page to read'

/** Why a scan fails when its profile call's answer isn't a profile. */
const PROFILE_UNREADABLE = 'the brand profile answer could not be read'

/** How far before the last scan that screened a rescan reads back, for posts Instagram showed late. */
const RESCAN_OVERLAP_S = 24 * 60 * 60

/** The input a scraping call's hold is worked out from: free, so any target. */
const HELD_SCRAPE: CallInput = { kind: 'scrape', target: 'held' }

/** The input a text call's hold is worked out from: free, so any words. */
const HELD_TEXT: CallInput = { kind: 'text', instructions: '', prompt: '', pictures: [] }

/** A brand scan: its site; its page search and LinkedIn ads; its page's ads and posts; their screens; their full reads; its profile. */
export const brandScan: AiFeatureDef<BrandScanInput, ScanState> = {
  shape: () => ({ count: 1, reference: false }),
  stages: () => [
    [
      {
        index: BRAND_SCAN_CALL.site,
        fn: 'site-scrape',
        standsOn: true,
        unusable: (output) => (readable(output) ? null : SITE_UNREADABLE),
        build: ({ input }) => siteCall(input.website),
        held: () => siteCall('https://example.com'),
      },
    ],
    [
      scrape(BRAND_SCAN_CALL.pageSearch, 'ad-library', (input, accounts) =>
        accounts.searchPage ? pageSearchCall(input.name) : null,
      ),
      scrape(BRAND_SCAN_CALL.linkedinAds, 'linkedin-ads', (_input, accounts) =>
        accounts.linkedin ? linkedinAdsCall(accounts.linkedin) : null,
      ),
      {
        index: BRAND_SCAN_CALL.shop,
        fn: 'shop',
        build({ input, answers }) {
          const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
          return site ? shopCall(site.url ?? input.website, site.links) : null
        },
        held: () => HELD_SCRAPE,
      },
    ],
    [
      scrape(BRAND_SCAN_CALL.pageAds, 'ad-library', (_input, accounts) =>
        accounts.pageId ? pageAdsCall(accounts.pageId) : null,
      ),
      scrape(BRAND_SCAN_CALL.posts, 'posts', (_input, accounts, loaded) =>
        accounts.instagram ? postsCall(accounts.instagram, rescanSince(loaded, accounts.instagram)) : null,
      ),
    ],
    SCREEN_CALL_INDEXES.map((index): FeatureCall<BrandScanInput, ScanState> => ({
      index,
      fn: 'screen',
      build({ input, loaded, prompt }) {
        const screen = loaded.screens.get(index)
        return screen ? screenCall(input.name, screen.items, screen.pictures, prompt) : null
      },
      held: () => HELD_TEXT,
    })),
    FULL_READ_CALL_INDEXES.map((index): FeatureCall<BrandScanInput, ScanState> => ({
      index,
      fn: 'full-read',
      build({ input, loaded, prompt }) {
        const read = loaded.reads.get(index)
        return read ? fullReadCall(input.name, read.ads, read.pictures, prompt) : null
      },
      held: () => HELD_TEXT,
    })),
    [
      {
        index: BRAND_SCAN_CALL.profile,
        fn: 'brand-profile',
        standsOn: true,
        unusable: (output) => (profileOf(output) ? null : PROFILE_UNREADABLE),
        build({ input, loaded, answers, prompt }) {
          const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
          if (!site) return null
          const accounts = accountsOf(input, site, loaded, answers)
          return profileCall(
            input.name,
            input.website,
            site,
            { reads: readsOf(loaded), accounts: inUse(accounts.found, loaded.corrected) },
            prompt,
          )
        },
        held: () => HELD_TEXT,
      },
      {
        index: BRAND_SCAN_CALL.style,
        fn: 'brand-style',
        build({ loaded, answers, prompt }) {
          const ads = styleAdsOf(loaded)
          if (ads.length === 0) return null
          const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
          return styleCall(
            ads,
            { colors: Object.values(site?.colors ?? {}), fonts: (site?.fonts ?? []).map((font) => font.family) },
            prompt,
          )
        },
        held: () => HELD_TEXT,
      },
    ],
  ],
  async load(on, input) {
    // An earlier attempt that stopped before its calls ended leaves the pictures they looked at.
    await removeTemporary(on)
    const [kit] = await on.db
      .select({ accounts: brandKits.accounts, setAside: brandKits.setAside })
      .from(brandKits)
      .where(and(eq(brandKits.brandId, input.brandId), eq(brandKits.workspaceId, on.workspace)))
    return {
      loaded: {
        corrected: kit?.accounts?.corrected ?? {},
        stored: await storedPastAds(on, input.brandId),
        setAsideBefore: new Set(kit?.setAside ?? []),
        picked: await lastPicked(on, input.brandId),
        screens: new Map(),
        keptBefore: [],
        screened: new Map(),
        setAside: new Set(),
        reads: new Map(),
        kept: { meta: [], instagram: [], linkedin: [] },
      },
    }
  },
  name: (_on, input) => input.name,
  async kept(on, input, index, output, { loaded }) {
    if (index === BRAND_SCAN_CALL.shop) {
      await writeShop(on, input, output)
      return
    }
    const screen = loaded.screens.get(index)
    if (screen) {
      const screens = screensOf(output, screen.items)
      const screened = [...screens].map(([item, answer]) => ({ item, screen: answer }))
      const brand = { id: input.brandId, name: input.name }
      loaded.screened.set(
        index,
        await keepScreened(
          on,
          brand,
          screened.filter((each) => each.screen.keep),
          loaded.stored,
        ),
      )
      const setAside = screened.filter((each) => !each.screen.keep)
      await setAsideStored(on, setAside, loaded.stored)
      for (const { item } of setAside) loaded.setAside.add(setAsideKey(item))
      return
    }
    const read = loaded.reads.get(index)
    if (read) {
      await writeFullReads(on, fullReadsOf(output, read.ads))
    }
  },
  async staged(on, input, calls, { loaded, answers }) {
    if (calls.includes(BRAND_SCAN_CALL.pageAds)) await planScreens(on, input, loaded, answers)
    else if (calls.includes(SCREEN_CALL_INDEXES[0] ?? -1)) await planFullReads(on, loaded)
  },
  async finished(on, input, answers, loaded) {
    await removeTemporary(on)
    const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
    const answer = profileOf(answers.get(BRAND_SCAN_CALL.profile))
    if (!site && !answer) return
    const found = site ? accountsOf(input, site, loaded, answers).found : null
    const styleAnswer = styleAnswerOf(textJson(answers.get(BRAND_SCAN_CALL.style)))
    const style = styleAnswer
      ? { answer: styleAnswer, pastAds: styleAdsOf(loaded).map((ad) => ad.pastAdId), readAt: new Date().toISOString() }
      : null
    try {
      await fillKitFromScan(on, { id: input.brandId, name: input.name }, { site, answer, found, style })
      await writeSetAside(on, input, loaded.setAside)
    } catch (error) {
      // The calls made stay made: the write into the kit is left out, and the scan still ends as its calls did.
      console.error(JSON.stringify({ msg: 'brand scan write left out', brand: input.brandId, error: String(error) }))
    }
  },
}

/**
 * A scraping call of the scan's ads stages: built from the brand's accounts once its site is read, and never made
 * without them.
 */
function scrape(
  index: number,
  fn: 'ad-library' | 'linkedin-ads' | 'posts',
  call: (input: BrandScanInput, accounts: ScanAccounts, loaded: ScanState) => CallInput | null,
): FeatureCall<BrandScanInput, ScanState> {
  return {
    index,
    fn,
    build({ input, loaded, answers }) {
      const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
      return site ? call(input, accountsOf(input, site, loaded, answers), loaded) : null
    },
    held: () => HELD_SCRAPE,
  }
}

/** Writes the shop's items into the brand's Products feed; a write that fails is logged and left out. */
async function writeShop(on: FeatureRun, input: BrandScanInput, output: CallOutput): Promise<void> {
  try {
    await writeProductsFeed(on, { id: input.brandId, name: input.name }, shopItemsOf(output))
  } catch (error) {
    // The shop read stays made: the feed's write is left out, and the scan goes on.
    console.error(
      JSON.stringify({ msg: 'brand scan products feed left out', brand: input.brandId, error: String(error) }),
    )
  }
}

/** The brand's accounts as the scan reads them, from its site, its page search's answer and the corrections. */
function accountsOf(
  input: BrandScanInput,
  site: SiteRead,
  loaded: ScanState,
  answers: ReadonlyMap<number, CallOutput>,
): ScanAccounts {
  const search = answers.get(BRAND_SCAN_CALL.pageSearch)
  return scanAccounts({
    links: site.links,
    names: [input.name, ...(site.brandName ? [site.brandName] : [])],
    pages: search ? pageResultsOf(search) : null,
    corrected: loaded.corrected,
  })
}

/** The accounts the scan reads: each the person corrected as they did, the rest as the scan found them. */
function inUse(found: FoundAccounts, corrected: BrandAccounts['corrected']): FoundAccounts {
  return {
    instagram: corrected.instagram === undefined ? found.instagram : corrected.instagram,
    facebook: corrected.facebook === undefined ? found.facebook : corrected.facebook,
    linkedin: corrected.linkedin === undefined ? found.linkedin : corrected.linkedin,
  }
}

/**
 * Collects the items the ads stage found, the ads first, and gives those to screen to the screen calls in turn, up to
 * `ITEMS_A_SCREEN` a call, each with its first picture stored as the job's temporary file: the same items in the same
 * places on every attempt, as the lists and what the brand had before the scan are the same. An item the person
 * removed, one set aside before and one an earlier scan screened are left out; the last, when kept, is kept as it was.
 */
async function planScreens(
  on: FeatureRun,
  input: BrandScanInput,
  loaded: ScanState,
  answers: ReadonlyMap<number, CallOutput>,
): Promise<void> {
  const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
  if (!site) return
  const items = collected(input, site, loaded, answers)
  loaded.keptBefore = await keptBefore(on, items, loaded.stored)
  const toScreen = items
    .filter((item) => {
      const before = loaded.stored.get(pastAdKey(item))
      return !before || !screenedBefore(before, on.job)
    })
    .slice(0, MAX_SCREENED)
  const pictures = await temporaryPictures(
    on,
    toScreen.map((item) => item.picture),
  )
  for (const [turn, index] of SCREEN_CALL_INDEXES.entries()) {
    const from = turn * ITEMS_A_SCREEN
    const given = toScreen.slice(from, from + ITEMS_A_SCREEN)
    if (given.length === 0) break
    loaded.screens.set(index, { items: given, pictures: pictures.slice(from, from + ITEMS_A_SCREEN) })
  }
}

/**
 * The past ads kept from each place, those kept before first, and gives each without its full read to one of the full
 * read calls, at most `MAX_FULL_READS` in all, each with its stored picture and up to two more of its pictures stored
 * as the job's temporary files.
 */
async function planFullReads(on: FeatureRun, loaded: ScanState): Promise<void> {
  const kept = [...loaded.keptBefore, ...SCREEN_CALL_INDEXES.flatMap((index) => loaded.screened.get(index) ?? [])]
  for (const ad of kept) loaded.kept[ad.source].push(ad)
  const unread = kept.filter((ad) => ad.pictureKey && (!ad.fullRead || ad.readCall !== null)).slice(0, MAX_FULL_READS)
  const plan = await planReads(on, unread, FULL_READ_CALL_INDEXES, ITEMS_A_READ)
  for (const [index, ads] of plan) {
    if (ads.length === 0) continue
    const more = await Promise.all(ads.map((ad) => temporaryPictures(on, ad.pictures.slice(1, PICTURES_AN_ITEM))))
    loaded.reads.set(index, { ads, pictures: ads.map((ad, i) => [ad.pictureKey ?? '', ...(more[i] ?? [])]) })
  }
}

/** Adds `keys` to the items the brand's kit remembers the screen set aside. */
async function writeSetAside(on: FeatureRun, input: BrandScanInput, keys: ReadonlySet<string>): Promise<void> {
  if (keys.size === 0) return
  await on.db
    .update(brandKits)
    .set({
      setAside: sql`array(select distinct unnest(${brandKits.setAside} || ${sql.param([...keys])}::text[]))`,
    })
    .where(and(eq(brandKits.brandId, input.brandId), eq(brandKits.workspaceId, on.workspace)))
}

/** The key a kit remembers an item the screen set aside by: where it came from and its id there. */
function setAsideKey(item: Pick<CollectedItem, 'source' | 'sourceId'>): string {
  return `${item.source}:${item.sourceId}`
}

/**
 * The Instagram account the brand's last done scan that screened read, and when that scan started; null when no
 * earlier scan of the brand screened.
 */
async function lastPicked(on: FeatureRun, brand: string): Promise<ScanState['picked']> {
  const [last] = await on.db
    .select({ at: aiJobs.createdAt, outputs: aiJobs.callOutputs })
    .from(aiJobs)
    .where(
      and(
        eq(aiJobs.workspaceId, on.workspace),
        eq(aiJobs.kind, 'brand-scan'),
        eq(aiJobs.state, 'done'),
        ne(aiJobs.id, on.job),
        sql`${aiJobs.input}->>'brandId' = ${brand}`,
        sql`jsonb_exists(${aiJobs.callOutputs}, ${String(BRAND_SCAN_CALL.screens)})`,
      ),
    )
    .orderBy(desc(aiJobs.createdAt))
    .limit(1)
  const handle = last ? postsHandleOf(last.outputs[String(BRAND_SCAN_CALL.posts)]) : null
  return last && handle ? { handle, at: last.at } : null
}

/**
 * The time, in Unix seconds, back to which a scan reads the Instagram account `handle`'s posts: a day before the last
 * scan that screened the same account's; null to read as far back as a scan reads.
 */
function rescanSince(loaded: ScanState, handle: string): number | null {
  const picked = loaded.picked
  if (!picked || picked.handle.toLowerCase() !== handle.toLowerCase()) return null
  return Math.max(0, Math.floor(picked.at.getTime() / 1000) - RESCAN_OVERLAP_S)
}

/**
 * The items the scan collected, in the order it screens them: the page's Meta ads, the LinkedIn ads, then the posts;
 * none the person removed nor any set aside before.
 */
function collected(
  input: BrandScanInput,
  site: SiteRead,
  loaded: ScanState,
  answers: ReadonlyMap<number, CallOutput>,
): CollectedItem[] {
  const removed = (item: Pick<CollectedItem, 'source' | 'sourceId'>) =>
    loaded.stored.get(pastAdKey(item))?.removed === true || loaded.setAsideBefore.has(setAsideKey(item))
  const meta = answers.get(BRAND_SCAN_CALL.pageAds)
  const linkedin = answers.get(BRAND_SCAN_CALL.linkedinAds)
  const posts = answers.get(BRAND_SCAN_CALL.posts)
  const company = scanAccounts({ links: site.links, names: [], pages: null, corrected: loaded.corrected }).linkedin
  // A company read by its own number runs only its own ads; one read by name is checked against the brand's names.
  const names = new Set(
    [input.name, site.brandName ?? '', company && 'name' in company ? company.name : ''].map(plainName).filter(Boolean),
  )
  const isBrand = (advertiser: string) => (company && 'id' in company ? true : names.has(plainName(advertiser)))
  return [
    ...(meta ? collectedMetaAds(metaAdsOf(meta), removed) : []),
    ...(linkedin ? collectedLinkedinAds(linkedin, isBrand, removed) : []),
    ...(posts ? collectedPosts(posts, removed) : []),
  ]
}

/** The reads of the past ads the scan kept from each place, in their order. */
function readsOf(loaded: ScanState): Record<PastAdSource, AdRead[]> {
  const of = (source: PastAdSource) => loaded.kept[source].flatMap((ad) => (ad.read ? [ad.read] : []))
  return { meta: of('meta'), instagram: of('instagram'), linkedin: of('linkedin') }
}

/**
 * The past ads the style call reads, in the order it numbers them: the kept ads of each place, Instagram first, each
 * with its picture and read, at most STYLE_MAX_ADS.
 */
function styleAdsOf(loaded: ScanState): (StyleAd & { pastAdId: string })[] {
  return (['instagram', 'meta', 'linkedin'] as const)
    .flatMap((source) => loaded.kept[source])
    .flatMap((ad) =>
      ad.pictureKey && ad.read ? [{ pastAdId: ad.pastAdId, pictureKey: ad.pictureKey, read: ad.read }] : [],
    )
    .slice(0, STYLE_MAX_ADS)
}

/** A text call's answer, when the output is one. */
function textJson(output: CallOutput | undefined): unknown {
  return output?.kind === 'text' ? output.json : undefined
}

/** The profile call's answer, when it is one. */
function profileOf(output: CallOutput | undefined): BrandProfileAnswer | null {
  if (output?.kind !== 'text') return null
  const answer = BrandProfileAnswer.safeParse(output.json)
  return answer.success ? answer.data : null
}

/** What the site scrape's output read of the site, when it read one. */
function siteOf(output: CallOutput | undefined): SiteRead | null {
  const site = output ? siteReadOf(output) : null
  return site && readable(site) ? site : null
}

/** Whether the site answered with its page, and the page has words or branding to read. */
function readable(output: CallOutput | SiteRead): boolean {
  const site = 'kind' in output ? siteReadOf(output) : output
  if (!site || (site.status !== null && (site.status < 200 || site.status > 299))) return false
  return Boolean(site.markdown.trim() || site.brandName || Object.keys(site.colors).length > 0)
}
