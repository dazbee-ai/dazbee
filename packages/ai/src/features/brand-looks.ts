// A brand kit's looks, the rules worked out in code rather than asked of a model, as the brand kit lab worked them
// out (`docs/spike/brand-kit-lab/kit.py`): how much each past ad counts, and the designs its past ads make once the
// families call has found the ones made more than once.
import type { FamilyItem, PastAdSource } from '@dazbee/schema'

/** The most days of running a Meta ad counts for. */
const MOST_DAYS = 180

/** How many days of running add one to a Meta ad's weight. */
const DAYS_A_POINT = 45

/** What a past ad's weight is worked out from: where it ran and for how many days. */
export interface Weighed {
  source: PastAdSource
  daysRunning: number | null
}

/** One design and its versions: its lead, the heaviest version, then the rest, its repeats, heaviest first. */
export interface Design<T> {
  lead: T
  repeats: T[]
}

/**
 * How much a past ad counts: a Meta ad 1 and a point for every 45 days the brand kept it running, up to 180 days;
 * any other ad or post 1.
 */
export function weightOf(ad: Weighed): number {
  if (ad.source !== 'meta') return 1
  return 1 + Math.min(ad.daysRunning ?? 0, MOST_DAYS) / DAYS_A_POINT
}

/**
 * The designs `ads` make: each family the families call found, its members by their numbers from 1 in `ads`, led by
 * its heaviest version, the first of them on a tie, then every ad in no family as a design of its own, in their order.
 */
export function designsOf<T extends Weighed>(ads: readonly T[], families: readonly FamilyItem[]): Design<T>[] {
  const placed = new Set<number>()
  const designs: Design<T>[] = []
  for (const family of families) {
    const members = family.members.filter((n) => !placed.has(n) && ads[n - 1] !== undefined)
    if (members.length === 0) continue
    for (const n of members) placed.add(n)
    const [lead, ...repeats] = members
      .map((n) => ads[n - 1] as T)
      .map((ad, i) => ({ ad, i }))
      .sort((a, b) => weightOf(b.ad) - weightOf(a.ad) || a.i - b.i)
      .map(({ ad }) => ad)
    if (lead) designs.push({ lead, repeats })
  }
  ads.forEach((ad, i) => {
    if (!placed.has(i + 1)) designs.push({ lead: ad, repeats: [] })
  })
  return designs
}
