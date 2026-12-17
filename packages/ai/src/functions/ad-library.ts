// The ad library: a brand's Facebook page found by ScrapeCreators' search of Meta's ad library, then the page's
// active image and carousel ads, up to 10 pages of them. For the looks, a scan collects every one of those: each ad
// once (by the library's collation id), no video and no dynamic product ad, which Meta builds from a product feed,
// longest-running first, each with its first slides, its days running and its format. `keptMetaAds` gives the 10
// longest-running. It is free to the workspace: the call log keeps what it really cost.
import { z } from 'zod'

import type { CallInput, CallOutput } from '@dazbee/schema'

import { type AiFunctionDef, type CollectedItem, MAX_SLIDES, type ScrapedAd } from './types.ts'

/** A Facebook page as the ad library's page search gives it. */
export interface PageResult {
  pageId: string
  name: string
  /** The Instagram account the page names as its own. */
  igUsername: string | null
  /** The page's own name in its link, facebook.com/<alias>. */
  alias: string | null
  likes: number
}

/**
 * An ad of the page as a scan reads it, with the library's collation id that its copies share, whether it is a video
 * and whether it is a dynamic product ad.
 */
export type MetaAd = CollectedItem & { collation: string | null; video: boolean; productFeed: boolean }

/** The most ads of a page a scan keeps. */
export const MAX_META_ADS = 10

/** How many pages of a page's ads a scan reads: the lab's, about 30 ads a page. */
const AD_PAGES = 10

export const adLibrary: AiFunctionDef = {
  kind: 'scrape',
  presets: {
    // One credit a request, the ads read in up to 10 pages: US$0.0022 a credit with 18% GST at ₹96.31.
    'scrapecreators-pages': {
      model: 'scrapecreators-api',
      settings: {
        endpoints: {
          search: { path: '/v1/facebook/adLibrary/search/companies', param: 'query' },
          ads: {
            path: '/v1/facebook/adLibrary/company/ads',
            param: 'pageId',
            query: { status: 'ACTIVE', media_type: 'IMAGE_AND_MEME', country: 'ALL' },
            pages: { most: AD_PAGES, items: 'results', cursor: 'cursor' },
          },
        },
      },
      guess: { cost: 854_616n, seconds: 60 },
    },
    // One credit a request: US$0.0022 with 18% GST at ₹96.31.
    scrapecreators: {
      model: 'scrapecreators-api',
      settings: {
        endpoints: {
          search: { path: '/v1/facebook/adLibrary/search/companies', param: 'query' },
          ads: {
            path: '/v1/facebook/adLibrary/company/ads',
            param: 'pageId',
            query: { status: 'ACTIVE', media_type: 'IMAGE_AND_MEME', country: 'ALL' },
          },
        },
      },
      guess: { cost: 213_654n, seconds: 15 },
    },
  },
  fixedCharge: () => 0n,
}

/** The most characters of an ad's own text the screen and full read are told. */
const WORDS = 300

/** A text ScrapeCreators may give in some other shape, or not at all. */
const Text = z.string().nullish().catch(null)

/** A picture of an ad as the library gives it. */
const Picture = z
  .object({ original_image_url: Text, resized_image_url: Text })
  .catch({ original_image_url: null, resized_image_url: null })

/** The page search's answer: each page found, each read on its own, so one odd page loses only itself. */
const SearchAnswer = z.object({
  searchResults: z
    .array(
      z
        .object({
          page_id: z.union([z.string(), z.number()]).transform(String),
          name: z.string(),
          ig_username: Text,
          page_alias: Text,
          likes: z.number().nullish().catch(null),
        })
        .nullable()
        .catch(null),
    )
    .nullish()
    .catch(null),
})

/** The page's ads as the library gives them, each read on its own. */
const AdsAnswer = z.object({
  results: z
    .array(
      z
        .object({
          ad_archive_id: z.union([z.string(), z.number()]).transform(String),
          collation_id: z.union([z.string(), z.number()]).nullish().catch(null),
          start_date: z.number().nullish().catch(null),
          url: Text,
          snapshot: z.object({
            display_format: Text,
            link_url: Text,
            title: Text,
            cta_text: Text,
            body: z
              .union([z.string(), z.object({ text: Text })])
              .nullish()
              .catch(null),
            images: z.array(Picture).nullish().catch(null),
            cards: z.array(Picture).nullish().catch(null),
            videos: z.array(z.unknown()).nullish().catch(null),
          }),
        })
        .nullable()
        .catch(null),
    )
    .nullish()
    .catch(null),
})

/** The ad library's search for the pages named `name`. */
export function pageSearchCall(name: string): CallInput {
  return { kind: 'scrape', target: name, endpoint: 'search' }
}

/** The ad library's read of the page `pageId`'s active image and carousel ads, in pages. */
export function pageAdsCall(pageId: string): CallInput {
  return { kind: 'scrape', target: pageId, endpoint: 'ads' }
}

/** The pages a page search found, in its order; none for an output that is no search's answer. */
export function pageResultsOf(output: CallOutput | undefined): PageResult[] {
  if (output?.kind !== 'text') return []
  const answer = SearchAnswer.safeParse(output.json)
  if (!answer.success) return []
  return (answer.data.searchResults ?? []).flatMap((page) =>
    page
      ? [
          {
            pageId: page.page_id,
            name: page.name,
            igUsername: page.ig_username ?? null,
            alias: page.page_alias ?? null,
            likes: page.likes ?? 0,
          },
        ]
      : [],
  )
}

/** A day, in milliseconds. */
const DAY_MS = 86_400_000

/**
 * The ads the page's ads answer holds, in its order, each with how many whole days it had run at `now`; none for an
 * output that is no such answer.
 */
export function metaAdsOf(output: CallOutput | undefined, now: Date = new Date()): MetaAd[] {
  if (output?.kind !== 'text') return []
  const answer = AdsAnswer.safeParse(output.json)
  if (!answer.success) return []
  return (answer.data.results ?? []).flatMap((ad): MetaAd[] => {
    if (!ad) return []
    const { snapshot } = ad
    const pictures = [...(snapshot.images ?? []), ...(snapshot.cards ?? [])]
      .map((picture) => picture.original_image_url ?? picture.resized_image_url)
      .filter((link): link is string => Boolean(link))
    const [picture] = pictures
    if (!picture) return []
    const body = (typeof snapshot.body === 'string' ? snapshot.body : snapshot.body?.text) ?? ''
    const startedAt = typeof ad.start_date === 'number' ? new Date(ad.start_date * 1000) : null
    const format = snapshot.display_format?.toUpperCase() ?? null
    const words = [
      `text: ${JSON.stringify(body.slice(0, WORDS))}`,
      `title: ${JSON.stringify(snapshot.title ?? '')}`,
      `button: ${JSON.stringify(snapshot.cta_text ?? '')}`,
    ].join(' ')
    return [
      {
        source: 'meta',
        sourceId: ad.ad_archive_id,
        picture,
        link: ad.url ?? `https://www.facebook.com/ads/library/?id=${ad.ad_archive_id}`,
        startedAt,
        words,
        pictures: pictures.slice(0, MAX_SLIDES),
        slides: format === 'CAROUSEL' ? (snapshot.cards ?? []).length : 0,
        daysRunning: startedAt ? Math.max(0, Math.floor((now.getTime() - startedAt.getTime()) / DAY_MS)) : null,
        adType: format,
        caption: body,
        notes: [
          snapshot.title ? `ad title: ${snapshot.title}` : '',
          snapshot.cta_text ? `button: ${snapshot.cta_text}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        collation: ad.collation_id ? String(ad.collation_id) : null,
        video: (snapshot.videos?.length ?? 0) > 0 || format === 'VIDEO',
        productFeed: format === 'DPA',
      },
    ]
  })
}

/**
 * The ads a scan keeps of a page's: no video, each ad once by its collation id (or its own id without one), none whose
 * copy the person removed, longest-running first, at most `MAX_META_ADS`.
 */
export function keptMetaAds(ads: readonly MetaAd[], removed: (ad: ScrapedAd) => boolean): MetaAd[] {
  return longestRunningFirst(onceEach(ads, removed)).slice(0, MAX_META_ADS)
}

/** The ads that are no video, each once by its collation id (or its own id without one), none whose copy was removed. */
function onceEach(ads: readonly MetaAd[], removed: (ad: ScrapedAd) => boolean): MetaAd[] {
  const keyOf = (ad: MetaAd) => ad.collation ?? `ad ${ad.sourceId}`
  const seen = new Set(ads.filter(removed).map(keyOf))
  return ads.filter((ad) => {
    const key = keyOf(ad)
    if (ad.video || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** The ads, the longest-running first, those with no start last, otherwise in their order. */
function longestRunningFirst(ads: readonly MetaAd[]): MetaAd[] {
  const started = (ad: MetaAd) => ad.startedAt?.getTime() ?? Number.POSITIVE_INFINITY
  return ads
    .map((ad, place) => ({ ad, place }))
    .sort((a, b) => started(a.ad) - started(b.ad) || a.place - b.place)
    .map(({ ad }) => ad)
}

/**
 * The ads a scan collects of a page's for its looks: no video and no dynamic product ad, each ad once by its collation
 * id (or its own id without one), none whose copy the person removed, longest-running first.
 */
export function collectedMetaAds(ads: readonly MetaAd[], removed: (ad: ScrapedAd) => boolean): MetaAd[] {
  return longestRunningFirst(
    onceEach(
      ads.filter((ad) => !ad.productFeed),
      removed,
    ),
  )
}
