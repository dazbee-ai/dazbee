// The brand scan: the brand's website scraped; its accounts found from the site's own links; every live image ad of its
// Facebook page, its LinkedIn ads and its Instagram posts collected; each screened from its first picture, notes and
// caption, up to 240 items with the ads first, and only those the screen keeps as the brand's own designs kept as past
// ads, each read in full from up to three of its pictures; an item the screen set aside is remembered so no later scan
// collects it, one stored as a past ad before is dropped, and one an earlier scan screened isn't screened again; the
// items each screen and full read looks at are kept on the job, so a retried scan gives each call the same items;
// the past ads read are drawn on numbered grids and the designs made more than once found, each repeat naming its
// lead; the designs grouped into looks, each given its card; then its brand core written from the site, the words of
// the past ads read and the site's logo, fetched once. Once its calls end, the site's branding fills the kit's empty
// logo, colours and fonts in one save, the accounts found and the items set aside are written beside the kit, and the
// core and the looks are written into it with each look's design sheet. As it goes, it writes its progress to its job
// for the kit page to play: the site's colours and logo, the items collected, each kept or set aside, the designs
// folded and grouped into looks, then done. The scan stands on its site and its core:
// without either it fails, and what the site gave and the looks found are still written. A stage of ads that fails is
// left out. Beside the ads, its shop is read into the Products feed; a shop that can't be read is left out too. Every
// call is free to the workspace.
import { and, eq, sql } from 'drizzle-orm'

import { aiJobs, brandKits } from '@dazbee/db'
import {
  BRAND_SCAN_CALL,
  type BrandAccounts,
  type BrandLooks,
  type BrandScanInput,
  type CallInput,
  type CallOutput,
  FULL_READ_CALL_INDEXES,
  LOOKS_ASSIGN_CALL_INDEXES,
  MAX_FULL_READS,
  MAX_SCREENED,
  type PastAdSource,
  SCREEN_CALL_INDEXES,
} from '@dazbee/schema'

import { collectedMetaAds, metaAdsOf, pageAdsCall, pageResultsOf, pageSearchCall } from '../functions/ad-library.ts'
import { coreCall, coreOf } from '../functions/brand-core.ts'
import { headlineOf, MAX_FAMILY_CREATIVES } from '../functions/design-families.ts'
import { fullReadCall, fullReadsOf, ITEMS_A_READ, PICTURES_AN_ITEM } from '../functions/full-read.ts'
import { collectedLinkedinAds, linkedinAdsCall } from '../functions/linkedin-ads.ts'
import { MORE_SLIDES } from '../functions/look-card.ts'
import { collectedPosts, postsCall } from '../functions/posts.ts'
import { isCarousel, ITEMS_A_SCREEN, notesOf, screenCall, screensOf } from '../functions/screen.ts'
import { shopCall, shopItemsOf } from '../functions/shop.ts'
import { siteCall, type SiteRead, siteReadOf } from '../functions/site-scrape.ts'
import type { CollectedItem } from '../functions/types.ts'
import { plainName, type ScanAccounts, scanAccounts } from './brand-accounts.ts'
import { writeKitLooks } from './brand-kit-looks.ts'
import { temporaryLogo } from './brand-logo.ts'
import { fillKitFromScan, type LogoFile, siteColourList, siteLogoFile } from './brand-scan-kit.ts'
import { familiesOfPlan, type LooksLoaded, looksStaged, looksStages, noLooks } from './brand-scan-looks.ts'
import { collectedItemOf, NO_PLAN, ScanPlan } from './brand-scan-plan.ts'
import {
  atStep,
  collected as collectedProgress,
  type CollectedTile,
  folded,
  grouped,
  newProgress,
  type ProgressReport,
  reportProgress,
  screened as screenedProgress,
  siteRead,
} from './brand-scan-progress.ts'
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
} from './past-ads.ts'
import { writeProductsFeed } from './products-feed.ts'
import type { AiFeatureDef, FeatureCall, FeatureRun } from './types.ts'

/**
 * What a scan loads before its first call, and adds to as it goes: the person's corrections of the brand's accounts,
 * the brand's past ads before the attempt, the items set aside before it, and what an earlier attempt of the job
 * planned; once its ads are collected, the items each screen call looks at with their stored first pictures, by its
 * call index, and the items an earlier scan kept that were collected again; the past ads each screen call kept and the
 * items it set aside; the past ads each full read call reads with their stored pictures, by its call index; the
 * past ads kept from each place; the past ads the families call looks at, with their grids; the site's logo's file
 * and the stored PNG the core is shown of it; and its progress as its page plays it.
 */
interface ScanState extends LooksLoaded {
  corrected: BrandAccounts['corrected']
  stored: ReadonlyMap<string, StoredPastAd>
  setAsideBefore: ReadonlySet<string>
  collected: CollectedItem[]
  screens: Map<number, { items: CollectedItem[]; pictures: string[] }>
  keptBefore: KeptPastAd[]
  screened: Map<number, KeptPastAd[]>
  setAside: Set<string>
  reads: Map<number, { ads: KeptPastAd[]; pictures: string[][] }>
  kept: Record<PastAdSource, KeptPastAd[]>
  logo: LogoFile | null
  logoKey: string | null
  progress: ProgressReport
}

/** Why a scan fails when its site's scrape gave no page to read. */
export const SITE_UNREADABLE = 'the website gave no page to read'

/** Why a scan fails when its core call's answer isn't a brand core. */
const CORE_UNREADABLE = 'the brand core answer could not be read'

/** The input a scraping call's hold is worked out from: free, so any target. */
const HELD_SCRAPE: CallInput = { kind: 'scrape', target: 'held' }

/** The input a text call's hold is worked out from: free, so any words. */
const HELD_TEXT: CallInput = { kind: 'text', instructions: '', prompt: '', pictures: [] }

/**
 * A brand scan: its site; its page search and LinkedIn ads; its page's ads and posts; their screens; their full reads;
 * their designs, looks and cards; its core.
 */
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
    ...looksStages<BrandScanInput, ScanState>((input) => input.name),
    [
      {
        index: BRAND_SCAN_CALL.core,
        fn: 'brand-core',
        standsOn: true,
        unusable: (output) => (coreOf(output) ? null : CORE_UNREADABLE),
        build({ input, loaded, answers, prompt }) {
          const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
          if (!site) return null
          const items = readInOrder(loaded).map((ad) => ({
            source: ad.source,
            daysRunning: ad.daysRunning,
            caption: ad.caption,
            texts: ad.fullRead?.texts.map((text) => text.words) ?? [],
          }))
          return coreCall(input, site, items, loaded.logoKey, prompt)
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
    // A retried attempt plays from the start again.
    const progress = newProgress()
    await reportProgress(on, progress, atStep('site'))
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
        looks: noLooks(),
        logo: null,
        logoKey: null,
        progress,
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
      await reportProgress(on, loaded.progress, screenedProgress(loaded.screened.get(index) ?? [], setAside))
      return
    }
    const read = loaded.reads.get(index)
    if (read) {
      await writeFullReads(on, fullReadsOf(output, read.ads))
      return
    }
  },
  async staged(on, input, calls, { loaded, answers }) {
    if (calls.includes(BRAND_SCAN_CALL.site)) {
      await planLogo(on, loaded, answers)
      const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
      await reportProgress(on, loaded.progress, siteRead(site ? siteColourList(site) : [], loaded.logoKey))
    } else if (calls.includes(BRAND_SCAN_CALL.pageAds)) {
      await planScreens(on, input, loaded, answers)
      await reportProgress(on, loaded.progress, collectedProgress(collectedTiles(loaded)))
    } else if (calls.includes(SCREEN_CALL_INDEXES[0] ?? -1)) {
      await planFullReads(on, loaded)
      await reportProgress(on, loaded.progress, atStep('reading'))
    } else if (calls.includes(FULL_READ_CALL_INDEXES[0] ?? -1)) await planFamilies(on, loaded)
    else {
      const save = (part: Partial<ScanPlan>) => savePlan(on, loaded, part)
      await looksStaged(on, calls, loaded.plan ?? NO_PLAN, save, loaded.looks, answers)
      if (calls.includes(BRAND_SCAN_CALL.families))
        await reportProgress(on, loaded.progress, folded(loaded.looks.versions))
      else if (calls.includes(LOOKS_ASSIGN_CALL_INDEXES[0] ?? -1))
        await reportProgress(
          on,
          loaded.progress,
          grouped(
            loaded.looks.looks.map((look) => ({
              name: look.grouped.name,
              leads: look.members.map((member) => member.lead.pastAdId),
            })),
          ),
        )
    }
  },
  async finished(on, input, answers, loaded) {
    await removeTemporary(on)
    const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
    if (!site) return
    const brand = { id: input.brandId, name: input.name }
    // Each write is left out on its own when it fails: the calls made stay made, and the scan ends as its calls did.
    await leftOutOnError(input, 'kit', async () => {
      await fillKitFromScan(on, brand, {
        site,
        found: accountsOf(input, site, loaded, answers).found,
        logo: loaded.logo,
      })
      await writeSetAside(on, input, loaded.setAside)
    })
    await leftOutOnError(input, 'looks', () =>
      writeKitLooks(on, input.brandId, {
        core: coreOf(answers.get(BRAND_SCAN_CALL.core)),
        looks: loaded.looks.built ? loaded.looks.kit : null,
        versions: loaded.looks.versions,
        counts: countsOf(loaded),
      }),
    )
    await reportProgress(on, loaded.progress, atStep('done'))
  },
}

/** Runs the write `write` of the scan of `input`, logging it as left out when it fails. */
async function leftOutOnError(input: BrandScanInput, what: string, write: () => Promise<void>): Promise<void> {
  try {
    await write()
  } catch (error) {
    console.error(
      JSON.stringify({ msg: `brand scan ${what} write left out`, brand: input.brandId, error: String(error) }),
    )
  }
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

/**
 * Fetches the logo the site's branding links to, once for the scan, and stores the PNG the core is shown of it as the
 * job's temporary file; a logo that can't be fetched or drawn is left out.
 */
async function planLogo(on: FeatureRun, loaded: ScanState, answers: ReadonlyMap<number, CallOutput>): Promise<void> {
  const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
  loaded.logo = site ? await siteLogoFile(on, site) : null
  loaded.logoKey = loaded.logo ? await temporaryLogo(on, loaded.logo.bytes) : null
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
      if (given.length > 0) screens[String(index)] = given
    }
    plan = { screens, keptBefore: items.filter(screenedBefore) }
    await savePlan(on, loaded, plan)
  }
  loaded.keptBefore = await keptBefore(on, plan.keptBefore, loaded.stored)
  for (const [index, items] of Object.entries(plan.screens)) {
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
        item: collectedItemOf(ad),
        pastAdId: ad.pastAdId,
        pictureKey: ad.pictureKey ?? '',
      }))
    }
    await savePlan(on, loaded, { reads })
  }
  const keptById = new Map(kept.map((ad) => [ad.pastAdId, ad]))
  for (const [index, planned] of Object.entries(reads)) {
    const ads = planned.map(({ item, pastAdId, pictureKey }): KeptPastAd => {
      const ad = keptById.get(pastAdId)
      if (ad) return ad
      const before = loaded.stored.get(pastAdKey(item))
      return before
        ? { ...keptOf(item, before), pictureKey }
        : { ...item, pastAdId, read: null, fullRead: null, pictureKey }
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
  let planned = loaded.plan?.families
  if (!planned) {
    planned = readInOrder(loaded)
      .filter((ad) => ad.pictureKey)
      .slice(0, MAX_FAMILY_CREATIVES)
      .map((ad) => ({
        pastAdId: ad.pastAdId,
        pictureKey: ad.pictureKey ?? '',
        source: ad.source,
        daysRunning: ad.daysRunning,
        headline: ad.fullRead ? headlineOf(ad.fullRead) : '',
        notes: notesOf(ad),
        slides: isCarousel(ad) ? ad.pictures.slice(1, 1 + MORE_SLIDES) : [],
      }))
    await savePlan(on, loaded, { families: planned })
  }
  loaded.families = await familiesOfPlan(on, planned)
}

/** Adds `part` to the plan kept on the scan's job, and to what the scan goes on from. */
async function savePlan(on: FeatureRun, loaded: ScanState, part: Partial<ScanPlan>): Promise<void> {
  const plan = { ...(loaded.plan ?? NO_PLAN), ...part }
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

/**
 * The items the scan collected that have a stored picture, in the order it screens them: each to screen with the
 * picture its screen call looks at, and each kept before with its past ad's.
 */
function collectedTiles(loaded: ScanState): CollectedTile[] {
  const stored = new Map<string, { pictureKey: string; pastAdId: string | null }>()
  for (const ad of loaded.keptBefore)
    if (ad.pictureKey) stored.set(pastAdKey(ad), { pictureKey: ad.pictureKey, pastAdId: ad.pastAdId })
  for (const { items, pictures } of loaded.screens.values())
    items.forEach((item, at) => {
      const pictureKey = pictures[at]
      if (pictureKey) stored.set(pastAdKey(item), { pictureKey, pastAdId: null })
    })
  return loaded.collected.flatMap((item) => {
    const picture = stored.get(pastAdKey(item))
    return picture ? [{ source: item.source, sourceId: item.sourceId, ...picture }] : []
  })
}

/** The past ads the scan kept that have a full read, in the order they were collected. */
function readInOrder(loaded: ScanState): KeptPastAd[] {
  const place = new Map(loaded.collected.map((item, at) => [pastAdKey(item), at]))
  return (['meta', 'linkedin', 'instagram'] as const)
    .flatMap((source) => loaded.kept[source])
    .filter((ad) => ad.fullRead)
    .sort((a, b) => (place.get(pastAdKey(a)) ?? 0) - (place.get(pastAdKey(b)) ?? 0))
}

/**
 * The scan's counts, as its kit keeps them: the items collected and set aside, the past ads kept with a full read and
 * how many are paid ads, the designs they make and how many were made more than once, and the designs in a look and
 * left out.
 */
function countsOf(loaded: ScanState): BrandLooks['counts'] {
  const kept = readInOrder(loaded)
  const { designs, kit } = loaded.looks
  const inLooks = kit.reduce((sum, { look }) => sum + look.members.length, 0)
  return {
    collected: loaded.collected.length,
    setAside: loaded.setAside.size,
    kept: kept.length,
    keptAds: kept.filter((ad) => ad.source !== 'instagram').length,
    designs: designs.length,
    repeated: designs.filter((design) => design.repeats.length > 0).length,
    inLooks,
    leftOut: designs.length - inLooks,
  }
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
