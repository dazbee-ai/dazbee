// The past ads the Brand kit page shows: the ones the brand has, then those removed on this page and no longer read
// back, each marked removed while it is, so it stays in its place with Undo; and how many are still in.
import type { PastAdView } from '@dazbee/schema'

/** A past ad as the grid shows it: the ad, and whether it was removed on this page. */
export interface ShownPastAd {
  ad: PastAdView
  removed: boolean
}

/** The ads to show, in order, and how many of them aren't removed. */
export function pastAdsShown(ads: readonly PastAdView[], removed: readonly PastAdView[]) {
  const out = new Set(removed.map((ad) => ad.id))
  const kept = new Set(ads.map((ad) => ad.id))
  const shown: ShownPastAd[] = [
    ...ads.map((ad) => ({ ad, removed: out.has(ad.id) })),
    ...removed.filter((ad) => !kept.has(ad.id)).map((ad) => ({ ad, removed: true })),
  ]
  return { shown, count: shown.filter((s) => !s.removed).length }
}
