// The brand scan: the brand's website scraped; its accounts found from the site's own links; its Facebook page's
// active image ads, its LinkedIn ads and its best Instagram posts (those that sell first, as the post pick tells from
// their captions) kept as past ads and each read; then its brand
// profile written from the site, those reads and the accounts. Once its calls end, the site's branding fills the kit's
// empty logo, colours and fonts, and the profile's voice the kit's empty voice, in one save, and the accounts found are
// written beside the kit. The scan stands on its site and its profile: without either it fails, and what the site gave
// is still filled in. A stage of ads that fails is left out. Beside the ads, its shop is read into the Products feed;
// a shop that can't be read is left out too. Every call is free to the workspace.
import { and, eq } from 'drizzle-orm'

import { brandKits } from '@dazbee/db'
import {
  AD_READ_CALL_INDEXES,
  type AdRead,
  BRAND_SCAN_CALL,
  type BrandAccounts,
  BrandProfileAnswer,
  type BrandScanInput,
  type CallInput,
  type CallOutput,
  type FoundAccounts,
  PAST_AD_SOURCES,
  type PastAdSource,
} from '@dazbee/schema'

import { keptMetaAds, metaAdsOf, pageAdsCall, pageResultsOf, pageSearchCall } from '../functions/ad-library.ts'
import { adReadCall, READS_A_CALL } from '../functions/ad-read.ts'
import { profileCall } from '../functions/brand-profile.ts'
import { keptLinkedinAds, linkedinAdsCall } from '../functions/linkedin-ads.ts'
import { postPickCall, sellingOf } from '../functions/post-pick.ts'
import { instagramPostsOf, postCandidates, postsCall } from '../functions/posts.ts'
import { shopCall, shopItemsOf } from '../functions/shop.ts'
import { siteCall, type SiteRead, siteReadOf } from '../functions/site-scrape.ts'
import type { ScrapedAd } from '../functions/types.ts'
import { plainName, type ScanAccounts, scanAccounts } from './brand-accounts.ts'
import { fillKitFromScan } from './brand-scan-kit.ts'
import {
  keepPastAds,
  type KeptPastAd,
  pastAdKey,
  planReads,
  type StoredPastAd,
  storedPastAds,
  writeReads,
} from './past-ads.ts'
import { writeProductsFeed } from './products-feed.ts'
import type { AiFeatureDef, FeatureCall, FeatureRun } from './types.ts'

/**
 * What a scan loads before its first call, and adds to as it goes: the person's corrections of the brand's accounts,
 * the brand's past ads before the scan, and, once each place's ads are kept, the past ads kept from it and the past ads
 * each read call reads, by its call index, in the order it numbers them.
 */
interface ScanState {
  corrected: BrandAccounts['corrected']
  stored: ReadonlyMap<string, StoredPastAd>
  kept: Record<PastAdSource, KeptPastAd[]>
  reads: Map<number, KeptPastAd[]>
}

/** Why a scan fails when its site's scrape gave no page to read. */
export const SITE_UNREADABLE = 'the website gave no page to read'

/** Why a scan fails when its profile call's answer isn't a profile. */
const PROFILE_UNREADABLE = 'the brand profile answer could not be read'

/**
 * The call each place's ads are kept on: the call that lists them, or for posts, the pick of those that sell, which a
 * scan whose posts list has none to pick goes without.
 */
const LIST_CALLS: Readonly<Record<number, PastAdSource>> = {
  [BRAND_SCAN_CALL.pageAds]: 'meta',
  [BRAND_SCAN_CALL.linkedinAds]: 'linkedin',
  [BRAND_SCAN_CALL.postPick]: 'instagram',
}

/** The input a scraping call's hold is worked out from: free, so any target. */
const HELD_SCRAPE: CallInput = { kind: 'scrape', target: 'held' }

/** The input a text call's hold is worked out from: free, so any words. */
const HELD_TEXT: CallInput = { kind: 'text', instructions: '', prompt: '', pictures: [] }

/** A brand scan: its site; its page search and LinkedIn ads; its page's ads and posts; their reads; its profile. */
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
    [
      {
        index: BRAND_SCAN_CALL.postPick,
        fn: 'post-pick',
        build({ answers, prompt }) {
          const posts = postCandidates(answers.get(BRAND_SCAN_CALL.posts))
          return posts.length > 0 ? postPickCall(posts, prompt) : null
        },
        held: () => HELD_TEXT,
      },
    ],
    PAST_AD_SOURCES.flatMap((source) =>
      AD_READ_CALL_INDEXES[source].map((index): FeatureCall<BrandScanInput, ScanState> => ({
        index,
        fn: 'ad-read',
        build({ loaded, prompt }) {
          const ads = loaded.reads.get(index) ?? []
          const pictures = ads.flatMap((ad) => (ad.pictureKey ? [ad.pictureKey] : []))
          return pictures.length === ads.length && ads.length > 0 ? adReadCall(source, ads, pictures, prompt) : null
        },
        held: () => HELD_TEXT,
      })),
    ),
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
    ],
  ],
  async load(on, input) {
    const [kit] = await on.db
      .select({ accounts: brandKits.accounts })
      .from(brandKits)
      .where(and(eq(brandKits.brandId, input.brandId), eq(brandKits.workspaceId, on.workspace)))
    const none = () => ({ meta: [], instagram: [], linkedin: [] })
    return {
      loaded: {
        corrected: kit?.accounts?.corrected ?? {},
        stored: await storedPastAds(on, input.brandId),
        kept: none(),
        reads: new Map(),
      },
    }
  },
  name: (_on, input) => input.name,
  async kept(on, input, index, output, { loaded, answers }) {
    if (index === BRAND_SCAN_CALL.shop) {
      await writeShop(on, input, output)
      return
    }
    const source = LIST_CALLS[index]
    if (source) {
      const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
      const ads = site ? scrapedAds(source, output, input, site, loaded, answers) : []
      const kept = await keepPastAds(on, { id: input.brandId, name: input.name }, ads, loaded.stored)
      loaded.kept[source] = kept
      const plan = await planReads(on, kept, AD_READ_CALL_INDEXES[source], READS_A_CALL)
      for (const [call, ads] of plan) loaded.reads.set(call, ads)
      return
    }
    const read = loaded.reads.get(index)
    if (read) await writeReads(on, read, output)
  },
  async finished(on, input, answers, loaded) {
    const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
    const answer = profileOf(answers.get(BRAND_SCAN_CALL.profile))
    if (!site && !answer) return
    const found = site ? accountsOf(input, site, loaded, answers).found : null
    try {
      await fillKitFromScan(on, { id: input.brandId, name: input.name }, { site, answer, found })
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
  call: (input: BrandScanInput, accounts: ScanAccounts) => CallInput | null,
): FeatureCall<BrandScanInput, ScanState> {
  return {
    index,
    fn,
    build({ input, loaded, answers }) {
      const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
      return site ? call(input, accountsOf(input, site, loaded, answers)) : null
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
 * The ads the call `source`'s ads are kept on found that the scan keeps, none the person removed: for posts, those of
 * the posts list the pick's `output` puts first.
 */
function scrapedAds(
  source: PastAdSource,
  output: CallOutput,
  input: BrandScanInput,
  site: SiteRead,
  loaded: ScanState,
  answers: ReadonlyMap<number, CallOutput>,
): ScrapedAd[] {
  const removed = (ad: ScrapedAd) => loaded.stored.get(pastAdKey(ad))?.removed === true
  if (source === 'meta') return keptMetaAds(metaAdsOf(output), removed)
  if (source === 'instagram') {
    // The pick numbers the posts as the list gave them, removed ones too.
    const posts = answers.get(BRAND_SCAN_CALL.posts)
    return instagramPostsOf(posts, sellingOf(output, postCandidates(posts)), removed)
  }
  const company = scanAccounts({ links: site.links, names: [], pages: null, corrected: loaded.corrected }).linkedin
  // A company read by its own number runs only its own ads; one read by name is checked against the brand's names.
  const names = new Set(
    [input.name, site.brandName ?? '', company && 'name' in company ? company.name : ''].map(plainName).filter(Boolean),
  )
  const isBrand = (advertiser: string) => (company && 'id' in company ? true : names.has(plainName(advertiser)))
  return keptLinkedinAds(output, isBrand, removed)
}

/** The reads of the past ads the scan kept from each place, in their order. */
function readsOf(loaded: ScanState): Record<PastAdSource, AdRead[]> {
  const of = (source: PastAdSource) => loaded.kept[source].flatMap((ad) => (ad.read ? [ad.read] : []))
  return { meta: of('meta'), instagram: of('instagram'), linkedin: of('linkedin') }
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
