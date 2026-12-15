// The ad library: a brand's Facebook page found by ScrapeCreators' search of Meta's ad library, then the page's
// active image and carousel ads. Of those, each ad once (by the library's collation id), longest-running first, at
// most 10, no video. It is free to the workspace: the call log keeps what it really cost.
import { z } from 'zod'

import type { CallInput, CallOutput } from '@dazbee/schema'

import type { AiFunctionDef, ScrapedAd } from './types.ts'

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

/** An ad of the page as a scan reads it, with the library's collation id that its copies share. */
export type MetaAd = ScrapedAd & { collation: string | null; video: boolean }

/** The most ads of a page a scan keeps. */
export const MAX_META_ADS = 10

export const adLibrary: AiFunctionDef = {
  kind: 'scrape',
  presets: {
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

/** The most characters of an ad's own text the ad read is told. */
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

/** The ad library's read of the page `pageId`'s active image and carousel ads. */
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

/** The ads the page's ads answer holds, in its order; none for an output that is no such answer. */
export function metaAdsOf(output: CallOutput | undefined): MetaAd[] {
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
    const body = typeof snapshot.body === 'string' ? snapshot.body : (snapshot.body?.text ?? '')
    const words = [
      `text: ${JSON.stringify((body ?? '').slice(0, WORDS))}`,
      `title: ${JSON.stringify(snapshot.title ?? '')}`,
      `button: ${JSON.stringify(snapshot.cta_text ?? '')}`,
    ].join(' ')
    return [
      {
        source: 'meta',
        sourceId: ad.ad_archive_id,
        picture,
        link: ad.url ?? `https://www.facebook.com/ads/library/?id=${ad.ad_archive_id}`,
        startedAt: typeof ad.start_date === 'number' ? new Date(ad.start_date * 1000) : null,
        words,
        collation: ad.collation_id ? String(ad.collation_id) : null,
        video: (snapshot.videos?.length ?? 0) > 0 || snapshot.display_format?.toUpperCase() === 'VIDEO',
      },
    ]
  })
}

/**
 * The ads a scan keeps of a page's: no video, each ad once by its collation id (or its own id without one), none whose
 * copy the person removed, longest-running first, at most `MAX_META_ADS`.
 */
export function keptMetaAds(ads: readonly MetaAd[], removed: (ad: ScrapedAd) => boolean): MetaAd[] {
  const keyOf = (ad: MetaAd) => ad.collation ?? `ad ${ad.sourceId}`
  const seen = new Set(ads.filter(removed).map(keyOf))
  const once = ads.filter((ad) => {
    const key = keyOf(ad)
    if (ad.video || seen.has(key)) return false
    seen.add(key)
    return true
  })
  const started = (ad: MetaAd) => ad.startedAt?.getTime() ?? Number.POSITIVE_INFINITY
  return once
    .map((ad, place) => ({ ad, place }))
    .sort((a, b) => started(a.ad) - started(b.ad) || a.place - b.place)
    .slice(0, MAX_META_ADS)
    .map(({ ad }) => ad)
}
