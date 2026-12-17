// A brand kit's looks, the rules worked out in code rather than asked of a model, as the brand kit lab worked them
// out (`docs/spike/brand-kit-lab/kit.py`): how much each past ad counts; the designs its past ads make once the
// families call has found the ones made more than once; and, once the group and assign calls have put each design in
// a look, which looks are kept, their designs in order, and what is counted of each.
import type { FamilyItem, FullRead, GroupedLook, LOOK_WHERE_USED, PastAdSource } from '@dazbee/schema'

/** The most days of running a Meta ad counts for. */
const MOST_DAYS = 180

/** How many days of running add one to a Meta ad's weight. */
const DAYS_A_POINT = 45

/** What a past ad's weight is worked out from: where it ran and for how many days. */
export interface Weighed {
  source: PastAdSource
  daysRunning: number | null
}

/** The fewest designs a look is kept with. */
export const MIN_DESIGNS = 3

/**
 * One design and its versions: its lead, the heaviest version, then the rest, its repeats, heaviest first; and what
 * varies between them.
 */
export interface Design<T> {
  lead: T
  repeats: T[]
  varies: string[]
}

/** A past ad a look is worked out from: where it ran, for how many days, and its full read. */
export interface LookAd extends Weighed {
  fullRead: FullRead
}

/** A design the assign call put in a look, with how well it fits, from 1 to 3. */
export interface PlacedDesign<T> extends Design<T> {
  fit: number
}

/**
 * A look kept: as the group call answered it, its designs, best fitting and most proven first, and what is counted of
 * it: its designs, past ads, paid ads and posts; its share of the weight of every design in a kept look, of the paid
 * ads and of the posts, each to two places; where it is used; its leads' backdrops by strength, most first; and its
 * longest running paid ad's days.
 */
export interface KeptLook<T> {
  grouped: GroupedLook
  members: PlacedDesign<T>[]
  designs: number
  pastAdCount: number
  ads: number
  posts: number
  share: number
  adShare: number
  postShare: number
  whereUsed: (typeof LOOK_WHERE_USED)[number]
  backdropStrengths: Record<string, number>
  longestRunningAdDays: number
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
    if (lead) designs.push({ lead, repeats, varies: [...family.varies] })
  }
  ads.forEach((ad, i) => {
    if (!placed.has(i + 1)) designs.push({ lead: ad, repeats: [], varies: [] })
  })
  return designs
}

/**
 * The looks kept of `grouped`, in their order: each with the designs of `designs` that `placed` puts in it by its
 * name, `placed` being by each design's place in `designs`, sorted by fit times their lead's weight, the first on a tie;
 * a look with fewer than `MIN_DESIGNS` is left out, and what is counted of each is counted over the looks kept.
 */
export function keptLooks<T extends LookAd>(
  grouped: readonly GroupedLook[],
  designs: readonly Design<T>[],
  placed: ReadonlyMap<number, { look: string; fit: number }>,
): KeptLook<T>[] {
  const kept = grouped.flatMap((look) => {
    const members = designs
      .flatMap((design, i) => {
        const place = placed.get(i)
        return place?.look === look.name ? [{ ...design, fit: place.fit }] : []
      })
      .map((design, i) => ({ design, i }))
      .sort((a, b) => b.design.fit * weightOf(b.design.lead) - a.design.fit * weightOf(a.design.lead) || a.i - b.i)
      .map(({ design }) => design)
    return members.length >= MIN_DESIGNS ? [{ grouped: look, members }] : []
  })
  const isAd = (design: Design<T>) => design.lead.source !== 'instagram'
  const weight = (members: readonly Design<T>[]) => members.reduce((sum, design) => sum + weightOf(design.lead), 0)
  const all = kept.flatMap((look) => look.members)
  const total = (members: readonly Design<T>[]) => weight(members) || 1
  const [allWeight, adWeight, postWeight] = [total(all), total(all.filter(isAd)), total(all.filter((d) => !isAd(d)))]
  return kept.map(({ grouped: look, members }) => {
    const ads = members.filter(isAd)
    const posts = members.filter((design) => !isAd(design))
    const adShare = round(weight(ads) / adWeight)
    const postShare = round(weight(posts) / postWeight)
    return {
      grouped: look,
      members,
      designs: members.length,
      pastAdCount: members.reduce((sum, design) => sum + 1 + design.repeats.length, 0),
      ads: ads.length,
      posts: posts.length,
      share: round(weight(members) / allWeight),
      adShare,
      postShare,
      whereUsed: whereUsed(adShare, postShare, ads.length, posts.length),
      backdropStrengths: backdropStrengths(members.map((design) => design.lead.fullRead)),
      longestRunningAdDays: Math.max(0, ...ads.map((design) => design.lead.daysRunning ?? 0)),
    }
  })
}

/** Where a look is used, from its shares of the paid ads and of the posts and how many of each it holds. */
export function whereUsed(
  adShare: number,
  postShare: number,
  ads: number,
  posts: number,
): (typeof LOOK_WHERE_USED)[number] {
  if (ads === 0) return 'posts only'
  if (posts === 0) return 'ads only'
  if (adShare >= 2 * postShare) return 'mostly ads'
  if (postShare >= 2 * adShare) return 'mostly posts'
  return 'ads and posts'
}

/**
 * How many of `reads` have each strength of backdrop, most first, the first found on a tie: told from the colour each
 * read names as its backdrop, else the first colour its backdrop's words give; "a photo" when it names none.
 */
export function backdropStrengths(reads: readonly FullRead[]): Record<string, number> {
  const counts = new Map<string, number>()
  for (const read of reads) {
    const hex =
      read.colours.find((colour) => colour.role.toLowerCase().includes('backdrop'))?.hex ??
      /#[0-9A-Fa-f]{6}/.exec(read.backdrop)?.[0]
    const strength = hex ? strengthOf(hex) : 'a photo'
    counts.set(strength, (counts.get(strength) ?? 0) + 1)
  }
  return Object.fromEntries([...counts].sort((a, b) => b[1] - a[1]))
}

/** How strong a backdrop colour is, from its lightness and saturation: a pale tint, a mid tone, saturated or deep. */
export function strengthOf(hex: string): string {
  const digits = hex.replace(/^#/, '')
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16) / 255)
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)]
  const light = (most + least) / 2
  const range = most - least
  const saturation = range === 0 ? 0 : light <= 0.5 ? range / (most + least) : range / (2 - most - least)
  if (light > 0.85 || (light > 0.75 && saturation < 0.5)) return 'pale tint'
  if (light < 0.3) return 'deep'
  return saturation > 0.55 && light >= 0.35 && light <= 0.7 ? 'saturated' : 'mid tone'
}

/** `value` to two decimal places, a half to the even one, as the lab's Python rounds. */
function round(value: number): number {
  const scaled = value * 100
  const below = Math.floor(scaled)
  const over = scaled - below
  return (over > 0.5 || (over === 0.5 && below % 2 === 1) ? below + 1 : below) / 100
}
