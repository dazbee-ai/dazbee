// The brand scan: the brand's website scraped; its accounts found from the site's own links; every live image ad of its
// Facebook page, its LinkedIn ads and its Instagram posts collected; each screened from its first picture, notes and
// caption, up to 240 items with the ads first, and only those the screen keeps as the brand's own designs kept as past
// ads, each read in full from up to three of its pictures; an item the screen set aside is remembered so no later scan
// collects it, one stored as a past ad before is dropped, and one an earlier scan screened isn't screened again; the
// items each screen and full read looks at are kept on the job, so a retried scan gives each call the same items;
// the past ads read are drawn on numbered grids and the designs made more than once found, each repeat naming its
// lead; then its brand profile written from the site, the ads' reads and
// the accounts, and its brand style read from the kept ads' pictures. Once its calls end, the site's branding fills
// the kit's empty logo, colours and fonts, and the profile's voice the kit's empty voice, in one save, and the
// accounts found and the items set aside are written beside the kit. The scan stands on its site and its profile:
// without either it fails, and what the site gave is still filled in. A stage of ads that fails is left out. Beside
// the ads, its shop is read into the Products feed; a shop that can't be read is left out too. Every call is free to
// the workspace.
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'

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
import {
  familiesCall,
  familiesOf,
  type FamilyCreative,
  headlineOf,
  MAX_FAMILY_CREATIVES,
} from '../functions/design-families.ts'
import { fullReadCall, fullReadsOf, ITEMS_A_READ, PICTURES_AN_ITEM } from '../functions/full-read.ts'
import { collectedLinkedinAds, linkedinAdsCall } from '../functions/linkedin-ads.ts'
import { collectedPosts, postsCall } from '../functions/posts.ts'
import { ITEMS_A_SCREEN, screenCall, screensOf } from '../functions/screen.ts'
import { shopCall, shopItemsOf } from '../functions/shop.ts'
import { siteCall, type SiteRead, siteReadOf } from '../functions/site-scrape.ts'
import type { CollectedItem } from '../functions/types.ts'
import { plainName, type ScanAccounts, scanAccounts } from './brand-accounts.ts'
import { designsOf } from './brand-looks.ts'
import { fillKitFromScan } from './brand-scan-kit.ts'
import { drawGrids } from './look-grids.ts'
import {
  dropSetAside,
  keepScreened,
  keptBefore,
  keptOf,
  type KeptPastAd,
  pastAdKey,
  removeTemporary,
  type StoredPastAd,
  storedPastAds,
  temporaryPictures,
  writeFullReads,
  writeLeads,
} from './past-ads.ts'
import { writeProductsFeed } from './products-feed.ts'
import type { AiFeatureDef, FeatureCall, FeatureRun } from './types.ts'

/**
 * What a scan's first attempt planned its calls from, kept on its job: the items each screen call looks at by its call
 * index, the items an earlier scan kept that were collected again, each by its past ad key, and, once planned, the past
 * ads each full read call reads, and the past ads the families call looks at, each with its item's key and its
 * picture's stored original.
 */
const PlannedAd = z.object({ key: z.string(), pastAdId: z.string(), pictureKey: z.string() })
type PlannedAd = z.infer<typeof PlannedAd>

const ScanPlan = z.object({
  screens: z.record(z.string(), z.array(z.string())),
  keptBefore: z.array(z.string()),
  reads: z.record(z.string(), z.array(PlannedAd)).optional(),
  families: z.array(PlannedAd).optional(),
})
type ScanPlan = z.infer<typeof ScanPlan>

/**
 * What a scan loads before its first call, and adds to as it goes: the person's corrections of the brand's accounts,
 * the brand's past ads before the attempt, the items set aside before it, and what an earlier attempt of the job
 * planned; once its ads are collected, the items each screen call looks at with their stored first pictures, by its
 * call index, and the items an earlier scan kept that were collected again; the past ads each screen call kept and the
 * items it set aside; the past ads each full read call reads with their stored pictures, by its call index; the
 * past ads kept from each place; and the past ads the families call looks at, with their grids.
 */
interface ScanState {
  corrected: BrandAccounts['corrected']
  stored: ReadonlyMap<string, StoredPastAd>
  setAsideBefore: ReadonlySet<string>
  plan: ScanPlan | null
  collected: CollectedItem[]
  screens: Map<number, { items: CollectedItem[]; pictures: string[] }>
  keptBefore: KeptPastAd[]
  screened: Map<number, KeptPastAd[]>
  setAside: Set<string>
  reads: Map<number, { ads: KeptPastAd[]; pictures: string[][] }>
  kept: Record<PastAdSource, KeptPastAd[]>
  families: { ads: (FamilyCreative & { pastAdId: string })[]; grids: string[] } | null
}

/** Why a scan fails when its site's scrape gave no page to read. */
export const SITE_UNREADABLE = 'the website gave no page to read'

/** Why a scan fails when its profile call's answer isn't a profile. */
const PROFILE_UNREADABLE = 'the brand profile answer could not be read'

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
      scrape(BRAND_SCAN_CALL.posts, 'posts', (_input, accounts) =>
        accounts.instagram ? postsCall(accounts.instagram) : null,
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
        index: BRAND_SCAN_CALL.families,
        fn: 'design-families',
        build({ loaded, prompt }) {
          const families = loaded.families
          return families ? familiesCall(families.ads, families.grids, prompt) : null
        },
        held: () => HELD_TEXT,
      },
    ],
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
    const [job] = await on.db.select({ plan: aiJobs.plan }).from(aiJobs).where(eq(aiJobs.id, on.job))
    const plan = ScanPlan.safeParse(job?.plan)
    return {
      loaded: {
        corrected: kit?.accounts?.corrected ?? {},
        stored: await storedPastAds(on, input.brandId),
        setAsideBefore: new Set(kit?.setAside ?? []),
        plan: plan.success ? plan.data : null,
        collected: [],
        screens: new Map(),
        keptBefore: [],
        screened: new Map(),
        setAside: new Set(),
        reads: new Map(),
        kept: { meta: [], instagram: [], linkedin: [] },
        families: null,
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
      const setAside = screened.filter((each) => !each.screen.keep).map((each) => each.item)
      await dropSetAside(on, setAside, loaded.stored)
      for (const item of setAside) loaded.setAside.add(setAsideKey(item))
      return
    }
    const read = loaded.reads.get(index)
    if (read) {
      await writeFullReads(on, fullReadsOf(output, read.ads))
      return
    }
    if (index === BRAND_SCAN_CALL.families && loaded.families) {
      const ads = loaded.families.ads
      await writeLeads(on, designsOf(ads, familiesOf(output, ads.length)))
    }
  },
  async staged(on, input, calls, { loaded, answers }) {
    if (calls.includes(BRAND_SCAN_CALL.pageAds)) await planScreens(on, input, loaded, answers)
    else if (calls.includes(SCREEN_CALL_INDEXES[0] ?? -1)) await planFullReads(on, loaded)
    else if (calls.includes(FULL_READ_CALL_INDEXES[0] ?? -1)) await planFamilies(on, loaded)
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
 * `ITEMS_A_SCREEN` a call, each with its first picture stored as the job's temporary file. An item the person removed,
 * one set aside before and one an earlier scan screened are left out; the last, when kept, is kept as it was. The
 * first attempt keeps what it gave each call on the job, and a retried one gives each call the same items again.
 */
async function planScreens(
  on: FeatureRun,
  input: BrandScanInput,
  loaded: ScanState,
  answers: ReadonlyMap<number, CallOutput>,
): Promise<void> {
  const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
  if (!site) return
  loaded.collected = collected(input, site, loaded, answers)
  const byKey = new Map(loaded.collected.map((item) => [pastAdKey(item), item]))
  const known = (keys: readonly string[]) => keys.flatMap((key) => byKey.get(key) ?? [])
  let plan = loaded.plan
  if (!plan) {
    const items = loaded.collected.filter(
      (item) => loaded.stored.get(pastAdKey(item))?.removed !== true && !loaded.setAsideBefore.has(setAsideKey(item)),
    )
    const screenedBefore = (item: CollectedItem) => loaded.stored.get(pastAdKey(item))?.screen != null
    const toScreen = items.filter((item) => !screenedBefore(item)).slice(0, MAX_SCREENED)
    const screens: ScanPlan['screens'] = {}
    for (const [turn, index] of SCREEN_CALL_INDEXES.entries()) {
      const given = toScreen.slice(turn * ITEMS_A_SCREEN, (turn + 1) * ITEMS_A_SCREEN)
      if (given.length > 0) screens[String(index)] = given.map(pastAdKey)
    }
    plan = { screens, keptBefore: items.filter(screenedBefore).map(pastAdKey) }
    await savePlan(on, loaded, plan)
  }
  loaded.keptBefore = await keptBefore(on, known(plan.keptBefore), loaded.stored)
  for (const [index, keys] of Object.entries(plan.screens)) {
    const items = known(keys)
    loaded.screens.set(Number(index), {
      items,
      pictures: await temporaryPictures(
        on,
        items.map((item) => item.picture),
      ),
    })
  }
}

/**
 * The past ads kept from each place, those kept before first, and gives each without its full read to one of the full
 * read calls, at most `MAX_FULL_READS` in all, each with its stored picture and up to two more of its pictures stored
 * as the job's temporary files. The first attempt keeps what it gave each call on the job, and a retried one gives
 * each call the same past ads again.
 */
async function planFullReads(on: FeatureRun, loaded: ScanState): Promise<void> {
  const kept = [...loaded.keptBefore, ...SCREEN_CALL_INDEXES.flatMap((index) => loaded.screened.get(index) ?? [])]
  for (const ad of kept) loaded.kept[ad.source].push(ad)
  let reads = loaded.plan?.reads
  if (!reads) {
    const unread = kept.filter((ad) => ad.pictureKey && !ad.fullRead).slice(0, MAX_FULL_READS)
    reads = {}
    for (const [turn, index] of FULL_READ_CALL_INDEXES.entries()) {
      const given = unread.slice(turn * ITEMS_A_READ, (turn + 1) * ITEMS_A_READ)
      if (given.length === 0) break
      reads[String(index)] = given.map((ad) => ({
        key: pastAdKey(ad),
        pastAdId: ad.pastAdId,
        pictureKey: ad.pictureKey ?? '',
      }))
    }
    await savePlan(on, loaded, { ...(loaded.plan ?? { screens: {}, keptBefore: [] }), reads })
  }
  const keptById = new Map(kept.map((ad) => [ad.pastAdId, ad]))
  const byKey = new Map(loaded.collected.map((item) => [pastAdKey(item), item]))
  for (const [index, planned] of Object.entries(reads)) {
    const ads = planned.flatMap(({ key, pastAdId, pictureKey }): KeptPastAd[] => {
      const ad = keptById.get(pastAdId)
      if (ad) return [ad]
      const item = byKey.get(key)
      const before = loaded.stored.get(key)
      if (!item) return []
      return [
        before
          ? { ...keptOf(item, before), pictureKey }
          : { ...item, pastAdId, read: null, fullRead: null, pictureKey },
      ]
    })
    const more = await Promise.all(ads.map((ad) => temporaryPictures(on, ad.pictures.slice(1, PICTURES_AN_ITEM))))
    loaded.reads.set(Number(index), { ads, pictures: ads.map((ad, i) => [ad.pictureKey ?? '', ...(more[i] ?? [])]) })
  }
}

/**
 * The past ads the families call looks at: those kept that have a full read, in the order they were collected, at
 * most `MAX_FAMILY_CREATIVES`, with their pictures drawn on numbered grids stored as the job's temporary files. The
 * first attempt keeps them on the job, and a retried one gives the call the same past ads again. None for fewer than
 * two.
 */
async function planFamilies(on: FeatureRun, loaded: ScanState): Promise<void> {
  const kept = (['meta', 'linkedin', 'instagram'] as const).flatMap((source) => loaded.kept[source])
  const byKey = new Map(loaded.collected.map((item, place) => [pastAdKey(item), { item, place }]))
  let planned = loaded.plan?.families
  if (!planned) {
    planned = kept
      .filter((ad) => ad.fullRead && ad.pictureKey)
      .sort((a, b) => (byKey.get(pastAdKey(a))?.place ?? 0) - (byKey.get(pastAdKey(b))?.place ?? 0))
      .slice(0, MAX_FAMILY_CREATIVES)
      .map((ad) => ({ key: pastAdKey(ad), pastAdId: ad.pastAdId, pictureKey: ad.pictureKey ?? '' }))
    await savePlan(on, loaded, { ...(loaded.plan ?? { screens: {}, keptBefore: [] }), families: planned })
  }
  if (planned.length < 2) return
  const keptById = new Map(kept.map((ad) => [ad.pastAdId, ad]))
  const ads = planned.flatMap(({ key, pastAdId }: PlannedAd) => {
    const item = byKey.get(key)?.item
    const fullRead = keptById.get(pastAdId)?.fullRead ?? loaded.stored.get(key)?.fullRead
    const headline = fullRead ? headlineOf(fullRead) : ''
    return item ? [{ pastAdId, source: item.source, daysRunning: item.daysRunning, headline }] : []
  })
  const pictures = await Promise.all(planned.map(({ pictureKey }) => on.files.read(pictureKey)))
  const grids = await Promise.all(
    (await drawGrids(pictures)).map((grid) => on.files.saveTemporary(on.job, grid, 'image/jpeg')),
  )
  loaded.families = { ads, grids }
}

/** Keeps `plan` on the scan's job, and as what the scan goes on from. */
async function savePlan(on: FeatureRun, loaded: ScanState, plan: ScanPlan): Promise<void> {
  await on.db.update(aiJobs).set({ plan }).where(eq(aiJobs.id, on.job))
  loaded.plan = plan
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

/** The items the scan collected, in the order it screens them: the page's Meta ads, the LinkedIn ads, then the posts. */
function collected(
  input: BrandScanInput,
  site: SiteRead,
  loaded: ScanState,
  answers: ReadonlyMap<number, CallOutput>,
): CollectedItem[] {
  const removed = () => false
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
