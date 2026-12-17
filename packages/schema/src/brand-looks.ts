// A brand kit's looks: what the brand scan learns from the brand's own ads and posts. Each past ad is screened (is it
// the brand's own design) and given a full read (its texts, colours, layout, devices); repeats of one design are folded
// onto its lead; the designs are grouped into up to 5 looks, each with its rules and its layouts; and the brand core
// says what the brand is in words. The answers' fields are the brand kit lab's (`docs/spike/brand-kit-lab/kit.py`),
// whose prompts were tested with them, with the lab's "kinds" called layouts. A model's answer has no length limits;
// they are kept when it is stored.
import { z } from 'zod'

import { PictureKey } from './ai.ts'

/** What a past ad is for. */
export const AD_PURPOSES = [
  'launch',
  'offer',
  'product benefit',
  'how to use',
  'education',
  'social proof',
  'brand story',
  'engagement',
  'festive or moment',
  'announcement',
  'other',
] as const
export const AdPurpose = z.enum(AD_PURPOSES)
export type AdPurpose = z.infer<typeof AdPurpose>

/** What the screen finds an item to be; only `own_design` and `own_photo` items can be kept. */
export const SCREEN_KINDS = [
  'own_design',
  'own_photo',
  'screenshot',
  'co_branded',
  'template',
  'snapshot',
  'other',
] as const

/** One item of the screen's answer, by its number in the call. */
export const ScreenItem = z.object({
  n: z.number().int(),
  kind: z.enum(SCREEN_KINDS),
  keep: z.boolean(),
  purpose: AdPurpose,
  shows_product: z.boolean(),
  note: z.string(),
})
export type ScreenItem = z.infer<typeof ScreenItem>

/** The screen's answer: whether each item is the brand's own design, what it is and what it is for. */
export const ScreenAnswer = z.object({ items: z.array(ScreenItem) })
export type ScreenAnswer = z.infer<typeof ScreenAnswer>

/** A past ad's screen, as stored. */
export const PastAdScreen = ScreenItem.omit({ n: true })
export type PastAdScreen = z.infer<typeof PastAdScreen>

/** What a past ad's picture is. */
export const PICTURE_KINDS = [
  'studio product photo',
  'lifestyle photo',
  'people photo',
  'phone or ugc photo',
  'illustration',
  'flat graphic',
  'infographic',
  'words only',
  'photo with graphics',
  '3d render',
  'app screens',
  'collage',
] as const
export const PictureKind = z.enum(PICTURE_KINDS)
export type PictureKind = z.infer<typeof PictureKind>

/** How a past ad uses colour. */
export const COLOUR_SCHEMES = [
  'brand colours only',
  'one brand colour with neutrals',
  'several bright colours',
  'colours from the photo',
  'black and white or one tone',
] as const

/** A piece named and described: a graphic device or a selling part. */
const Piece = z.object({ name: z.string(), looks: z.string() })

/** One item of the full read's answer, by its number in the call. */
export const FullReadItem = z.object({
  n: z.number().int(),
  picture_kind: PictureKind,
  purpose: AdPurpose,
  backdrop: z.string(),
  colours: z.array(z.object({ hex: z.string(), role: z.string() })),
  colour_scheme: z.enum(COLOUR_SCHEMES),
  texts: z.array(
    z.object({
      role: z.string(),
      words: z.string(),
      lettering: z.string(),
      colour: z.string(),
      size: z.string(),
      place: z.string(),
    }),
  ),
  layout: z.string(),
  devices: z.array(Piece),
  ad_parts: z.array(Piece),
  product: z.string(),
  imagery: z.string(),
  mood: z.string(),
  slides: z.object({ each: z.array(z.object({ does: z.string(), layout: z.string() })), same_across: z.string() }),
})
export type FullReadItem = z.infer<typeof FullReadItem>

/** The full read's answer: each item's texts, colours, layout, devices, product and imagery. */
export const FullReadAnswer = z.object({ items: z.array(FullReadItem) })
export type FullReadAnswer = z.infer<typeof FullReadAnswer>

/** A past ad's full read, as stored. */
export const FullRead = FullReadItem.omit({ n: true })
export type FullRead = z.infer<typeof FullRead>

/** What varies between the versions of one design. */
export const FAMILY_VARIES = [
  'product or flavour',
  'colours',
  'words',
  'size or crop',
  'people or scene',
  'nothing: the same creative',
] as const

/** One design the brand made more than once, as the families call answers it: its versions by their numbers in the call. */
export const FamilyItem = z.object({
  members: z.array(z.number().int()),
  varies: z.array(z.enum(FAMILY_VARIES)),
  note: z.string(),
})
export type FamilyItem = z.infer<typeof FamilyItem>

/** The families call's answer: every design made two or more times. */
export const FamiliesAnswer = z.object({ families: z.array(FamilyItem) })
export type FamiliesAnswer = z.infer<typeof FamiliesAnswer>

/** One look as the group call answers it: its name, what makes it, what tells it apart, and its designs' numbers. */
export const GroupedLook = z.object({
  name: z.string(),
  what_makes_it: z.string(),
  tells_apart: z.string(),
  examples: z.array(z.number().int()),
  members: z.array(z.number().int()),
})
export type GroupedLook = z.infer<typeof GroupedLook>

/** The group call's answer: the brand's looks, most designs first, and the designs that fit none. */
export const LooksGroupAnswer = z.object({ styles: z.array(GroupedLook), outliers: z.array(z.number().int()) })
export type LooksGroupAnswer = z.infer<typeof LooksGroupAnswer>

/** The assign call's answer: each design's look by its exact name, or "none", and how well it fits, from 1 to 3. */
export const LooksAssignAnswer = z.object({
  items: z.array(z.object({ n: z.number().int(), style: z.string(), fit: z.number().int() })),
})
export type LooksAssignAnswer = z.infer<typeof LooksAssignAnswer>

/** Where a look's colours come from. */
export const COLOUR_SOURCES = [
  'the product',
  'fixed brand colours',
  'a set the brand rotates',
  "the photo's scene",
] as const

/**
 * A layout inside a look, as the card call answers it, where the call's words name it a kind of creative: designs by
 * their number in the call.
 */
const CardLayout = z.object({
  name: z.string(),
  for_what: z.string(),
  designs: z.array(z.number().int()),
  layout: z.string(),
  pieces: z.string(),
})

/** The card call's answer: a look's rules and its layouts, which the call's words name its kinds. */
export const LookCardAnswer = z.object({
  look: z.string(),
  used_for: z.string(),
  picture_kind: z.string(),
  colour_source: z.enum(COLOUR_SOURCES),
  colour_recipe: z.object({
    most_common: z.string(),
    items: z.number().int(),
    other_ways: z.array(z.object({ way: z.string(), items: z.number().int() })),
  }),
  colour_sets: z.array(
    z.object({
      backdrop: z.string(),
      second_tone: z.string(),
      headline: z.string(),
      body_text: z.string(),
      accent: z.string(),
    }),
  ),
  lettering: z.array(
    z.object({
      role: z.string(),
      looks: z.string(),
      colour: z.string(),
      size: z.string(),
      length: z.string(),
      closest_google_font: z.string(),
    }),
  ),
  kinds: z.array(CardLayout),
  devices: z.array(z.object({ name: z.string(), looks: z.string(), items: z.number().int() })),
  ad_parts: z.array(z.object({ name: z.string(), looks: z.string(), place: z.string(), items: z.number().int() })),
  product: z.string(),
  imagery: z.string(),
  copy: z.object({
    headline: z.string(),
    other_texts: z.string(),
    call_to_action: z.string(),
    examples: z.array(z.string()),
  }),
  logo: z.string(),
  carousel: z.string(),
  keep: z.array(z.string()),
  avoid: z.array(z.string()),
  image_description: z.string(),
})
export type LookCardAnswer = z.infer<typeof LookCardAnswer>

/** What a product line of the brand is; the same kinds as the brand profile's, which this replaces. */
export const LINE_KINDS = ['physical', 'software', 'service'] as const

/** The core step's answer: what the brand is, sells and sounds like. */
export const BrandCore = z.object({
  one_line: z.string(),
  audience: z.string(),
  positioning: z.string(),
  product_lines: z.array(z.object({ name: z.string(), kind: z.enum(LINE_KINDS) })),
  offers_seen: z.array(z.string()),
  voice: z.object({
    traits: z.array(z.string()),
    how_it_writes: z.string(),
    uses: z.array(z.string()),
    never: z.array(z.string()),
    own_lines: z.array(z.string()),
  }),
  ad_voice: z.string(),
  logo: z.string(),
  brand_colours: z.array(z.object({ hex: z.string(), name: z.string() })),
})
export type BrandCore = z.infer<typeof BrandCore>

/** A layout inside a look, as stored: its past ads by id, each design's lead, most proven first. */
export const LookLayout = CardLayout.omit({ designs: true }).extend({ pastAds: z.array(z.string()) })
export type LookLayout = z.infer<typeof LookLayout>

/** Where a look is used, from its paid ads' and posts' shares. */
export const LOOK_WHERE_USED = ['ads only', 'posts only', 'mostly ads', 'mostly posts', 'ads and posts'] as const

/**
 * A look, as stored: its name and what sets it apart; how many designs, past ads, paid ads and posts it holds; its
 * share of all designs, of paid ads and of posts by weight; where it is used; its backdrops by strength; its longest
 * running ad; its rules (the card) and layouts; its designs' past ads, most proven first; and its design sheet. Which
 * look a past ad is in is also kept on the past ad, for the kit page; the two are written together by a build.
 */
export const Look = z.object({
  id: z.string(),
  name: z.string(),
  whatMakesIt: z.string(),
  tellsApart: z.string(),
  designs: z.number().int().nonnegative(),
  pastAdCount: z.number().int().nonnegative(),
  ads: z.number().int().nonnegative(),
  posts: z.number().int().nonnegative(),
  share: z.number().min(0).max(1),
  adShare: z.number().min(0).max(1),
  postShare: z.number().min(0).max(1),
  whereUsed: z.enum(LOOK_WHERE_USED),
  backdropStrengths: z.record(z.string(), z.number().int().nonnegative()),
  longestRunningAdDays: z.number().int().nonnegative(),
  card: LookCardAnswer.omit({ kinds: true }),
  layouts: z.array(LookLayout),
  leads: z.array(z.string()),
  sheetKey: PictureKey.nullable(),
})
export type Look = z.infer<typeof Look>

/** The most looks a brand kit holds. */
export const MAX_LOOKS = 5

/**
 * A brand kit's looks, as stored: the brand core, up to `MAX_LOOKS` looks, the looks the person switched off (by id),
 * the names of looks they had switched off that the last rebuild turned back on, when the looks were built, whether a
 * past ad was removed or put back since, and when one last was, and the scan's counts: items collected and set aside,
 * past ads kept and how many are paid ads, designs and how many were made more than once, designs in a look and left
 * out.
 */
export const BrandLooks = z.object({
  core: BrandCore,
  looks: z.array(Look).max(MAX_LOOKS),
  off: z.array(z.string()),
  backOn: z.array(z.string()).default([]),
  builtAt: z.iso.datetime(),
  stale: z.boolean(),
  adsChangedAt: z.iso.datetime().nullable().default(null),
  counts: z.object({
    collected: z.number().int().nonnegative(),
    setAside: z.number().int().nonnegative(),
    kept: z.number().int().nonnegative(),
    keptAds: z.number().int().nonnegative(),
    designs: z.number().int().nonnegative(),
    repeated: z.number().int().nonnegative(),
    inLooks: z.number().int().nonnegative(),
    leftOut: z.number().int().nonnegative(),
  }),
})
export type BrandLooks = z.infer<typeof BrandLooks>

/** Whether a stored kit's looks give a planner something to plan from: a look switched on with a design in a layout. */
export function hasLooksOn(stored: unknown): boolean {
  const looks = BrandLooks.safeParse(stored)
  return (
    looks.success &&
    looks.data.looks.some(
      (look) => !looks.data.off.includes(look.id) && look.layouts.some((layout) => layout.pastAds.length > 0),
    )
  )
}

/**
 * A brand kit's looks as the AI functions other than the two planners read them: the brand core, and each look switched
 * on with its name, where the brand uses it, its share of paid ads, its rules a writer or director needs (how it looks,
 * its colours, lettering, devices, imagery, copy, logo, what it keeps and avoids) and its layouts by name, purpose and
 * arrangement.
 */
export const KitSummary = z.object({
  core: BrandCore,
  looks: z
    .array(
      z.object({
        name: z.string(),
        whereUsed: z.enum(LOOK_WHERE_USED),
        adShare: z.number().min(0).max(1),
        card: LookCardAnswer.pick({
          look: true,
          used_for: true,
          colour_sets: true,
          lettering: true,
          imagery: true,
          logo: true,
          keep: true,
          avoid: true,
        }).extend({
          colour_recipe: LookCardAnswer.shape.colour_recipe.pick({ most_common: true }),
          devices: z.array(LookCardAnswer.shape.devices.element.pick({ name: true, looks: true })),
          copy: LookCardAnswer.shape.copy.pick({ headline: true, other_texts: true, call_to_action: true }),
        }),
        layouts: z.array(CardLayout.pick({ name: true, for_what: true, layout: true })),
      }),
    )
    .max(MAX_LOOKS),
})
export type KitSummary = z.infer<typeof KitSummary>

/** The summary of a stored kit's looks, its switched-off looks left out; null for a kit with no looks built. */
export function kitSummary(stored: unknown): KitSummary | null {
  const kit = BrandLooks.safeParse(stored)
  if (!kit.success) return null
  return KitSummary.parse({
    core: kit.data.core,
    // Parsing keeps only the parts the summary holds.
    looks: kit.data.looks.filter((look) => !kit.data.off.includes(look.id)),
  })
}
