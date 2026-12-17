// The LinkedIn ads: a brand's ads in LinkedIn's ad library, read by ScrapeCreators by its company's id or name. Of
// those, the image ads its own company runs, each once: at most 10 as `keptLinkedinAds` gives them, and up to 30
// that a scan collects for its looks. It is free to the workspace: the call log keeps what it really cost.
import { z } from 'zod'

import type { CallInput, CallOutput } from '@dazbee/schema'

import type { AiFunctionDef, CollectedItem, ScrapedAd } from './types.ts'

/** A LinkedIn company as a scan reads its ads: by its own number when its link gives it, otherwise by its name. */
export type LinkedinCompany = { id: string } | { name: string }

/** The most LinkedIn ads a scan keeps. */
export const MAX_LINKEDIN_ADS = 10

/** The most LinkedIn ads a scan collects for its looks. */
export const MAX_COLLECTED_LINKEDIN_ADS = 30

export const linkedinAds: AiFunctionDef = {
  kind: 'scrape',
  presets: {
    // One credit a request: US$0.0022 with 18% GST at ₹96.31.
    scrapecreators: {
      model: 'scrapecreators-api',
      settings: {
        endpoints: {
          byId: { path: '/v1/linkedin/ads/search', param: 'companyId' },
          byName: { path: '/v1/linkedin/ads/search', param: 'company' },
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

/** The ad library's answer: each ad read on its own, so one odd ad loses only itself. */
const AdsAnswer = z.object({
  ads: z
    .array(
      z
        .object({
          id: z.union([z.string(), z.number()]).transform(String),
          advertiser: Text,
          description: Text,
          headline: Text,
          cta: Text,
          url: Text,
          image: Text,
          images: z.array(Text).nullish().catch(null),
          video: z.unknown().optional(),
          startDate: Text,
        })
        .nullable()
        .catch(null),
    )
    .nullish()
    .catch(null),
})

/** The read of the LinkedIn ads of `company`. */
export function linkedinAdsCall(company: LinkedinCompany): CallInput {
  return 'id' in company
    ? { kind: 'scrape', target: company.id, endpoint: 'byId' }
    : { kind: 'scrape', target: company.name, endpoint: 'byName' }
}

/**
 * The image ads the answer holds that `isBrand` says its own company runs, each once, none the person removed, at
 * most `MAX_LINKEDIN_ADS`; none for any other output.
 */
export function keptLinkedinAds(
  output: CallOutput | undefined,
  isBrand: (advertiser: string) => boolean,
  removed: (ad: ScrapedAd) => boolean,
): CollectedItem[] {
  return linkedinItemsOf(output, isBrand, removed).slice(0, MAX_LINKEDIN_ADS)
}

/** The same ads as `keptLinkedinAds`, as a scan collects them for its looks: at most `MAX_COLLECTED_LINKEDIN_ADS`. */
export function collectedLinkedinAds(
  output: CallOutput | undefined,
  isBrand: (advertiser: string) => boolean,
  removed: (ad: ScrapedAd) => boolean,
): CollectedItem[] {
  return linkedinItemsOf(output, isBrand, removed).slice(0, MAX_COLLECTED_LINKEDIN_ADS)
}

/** The image ads the answer holds that its own company runs, each once, none the person removed, in its order. */
function linkedinItemsOf(
  output: CallOutput | undefined,
  isBrand: (advertiser: string) => boolean,
  removed: (ad: ScrapedAd) => boolean,
): CollectedItem[] {
  if (output?.kind !== 'text') return []
  const answer = AdsAnswer.safeParse(output.json)
  if (!answer.success) return []
  const seen = new Set<string>()
  return (answer.data.ads ?? [])
    .flatMap((ad): CollectedItem[] => {
      const picture = ad?.image ?? ad?.images?.find(Boolean) ?? null
      if (!ad || !picture || ad.video || seen.has(ad.id)) return []
      if (!isBrand(ad.advertiser ?? '')) return []
      seen.add(ad.id)
      const startedAt = ad.startDate ? new Date(ad.startDate) : null
      const words = [
        `text: ${JSON.stringify((ad.description ?? '').slice(0, WORDS))}`,
        `headline: ${JSON.stringify(ad.headline ?? '')}`,
        `button: ${JSON.stringify(ad.cta ?? '')}`,
      ].join(' ')
      return [
        {
          source: 'linkedin',
          sourceId: ad.id,
          picture,
          link: ad.url ?? `https://www.linkedin.com/ad-library/detail/${ad.id}`,
          startedAt: startedAt && !Number.isNaN(startedAt.getTime()) ? startedAt : null,
          words,
          pictures: [picture],
          slides: 0,
          daysRunning: null,
          adType: 'IMAGE',
          caption: ad.description ?? '',
          notes: [ad.headline ? `ad title: ${ad.headline}` : '', ad.cta ? `button: ${ad.cta}` : '']
            .filter(Boolean)
            .join('\n'),
        },
      ]
    })
    .filter((ad) => !removed(ad))
}
