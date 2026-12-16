// What the Brand kit page shows of the brand's looks: the looks in order, most paid ads first, each with its colour;
// how many paid ads they hold; what an ad's tag says; which designs a layout and a look's strip show; and what the
// page says of the looks as a whole.
import type { KitLooksView, LookPastAdView } from '@dazbee/schema'

/** The kit's looks as the page reads them. */
export type ShownLooks = NonNullable<KitLooksView['looks']>
export type ShownLook = ShownLooks['looks'][number]
export type ShownLayout = ShownLook['layouts'][number]

/** A look in the page's order, with the colour its dot, share and key take. */
export interface OrderedLook {
  look: ShownLook
  colour: string
  off: boolean
}

/** What an ad's tag says: a post, or a paid ad with how many days it ran when that is known. */
export type AdTag = { kind: 'post' } | { kind: 'ad'; days: number | null }

/** What the page says of the looks as a whole, besides the looks themselves. */
export type LooksNotice = 'none' | 'all-off' | null

/** How many of a look's designs its closed row shows. */
export const PEEK = 12

/** The chart colours the looks take, by their place in the kit, so a look keeps its colour as its share changes. */
const LOOK_COLOURS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)']

/** The looks, those with most paid ads first, then those with most designs, each with its colour and whether it is off. */
export function looksInOrder(looks: ShownLooks): OrderedLook[] {
  const off = new Set(looks.off)
  return looks.looks
    .map((look, i) => ({
      look,
      colour: LOOK_COLOURS[i % LOOK_COLOURS.length] ?? 'var(--chart-other)',
      off: off.has(look.id),
    }))
    .sort((a, b) => b.look.adShare - a.look.adShare || b.look.designs - a.look.designs)
}

/** How many paid ads the looks hold. */
export const paidAdsOf = (looks: ShownLooks) => looks.looks.reduce((n, look) => n + look.ads, 0)

/** An ad's tag: Post for an Instagram post, else a paid ad with the days it ran. */
export const adTag = (design: LookPastAdView): AdTag =>
  design.source === 'instagram' ? { kind: 'post' } : { kind: 'ad', days: design.daysRunning }

/** The designs a layout shows, in its order: those the page has, the removed ones too, so they can be put back. */
export function layoutDesigns(layout: ShownLayout, designs: ReadonlyMap<string, LookPastAdView>): LookPastAdView[] {
  return layout.pastAds.flatMap((id) => designs.get(id) ?? [])
}

/** The designs a look's closed row shows: its layouts' designs, each once, none removed, up to `PEEK`. */
export function peekOf(look: ShownLook, designs: ReadonlyMap<string, LookPastAdView>): LookPastAdView[] {
  const seen = new Set<string>()
  const shown: LookPastAdView[] = []
  for (const layout of look.layouts)
    for (const design of layoutDesigns(layout, designs)) {
      if (design.removed || seen.has(design.id)) continue
      seen.add(design.id)
      shown.push(design)
      if (shown.length === PEEK) return shown
    }
  return shown
}

/** How many of a look's designs are left in: its designs, less those of its layouts the person removed. */
export function designsLeft(look: ShownLook, designs: ReadonlyMap<string, LookPastAdView>): number {
  const removed = new Set(
    look.layouts.flatMap((layout) =>
      layoutDesigns(layout, designs)
        .filter((d) => d.removed)
        .map((d) => d.id),
    ),
  )
  return Math.max(0, look.designs - removed.size)
}

/** Whether no looks were found, or every look is off, so new drafts use the brand roles only. */
export function looksNotice(looks: ShownLooks): LooksNotice {
  if (looks.looks.length === 0) return 'none'
  const off = new Set(looks.off)
  return looks.looks.every((look) => off.has(look.id)) ? 'all-off' : null
}
