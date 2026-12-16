// A brand kit's looks: what the brand scan learns from the brand's own ads and posts. Each past ad is screened (is it
// the brand's own design) and read (its texts, colours, layout, devices); repeats of one design are folded onto its
// lead; the designs are grouped into 3 to 5 looks, each with its rules and its layouts; and the brand core says what
// the brand is in words. The answers' fields are the brand kit lab's (`docs/spike/brand-kit-lab/kit.py`), whose
// prompts were tested with them, with the lab's "kinds" called layouts.
import { z } from 'zod'

import { PictureKey } from './ai.ts'

/** Free text of at most `max` characters. */
const Text = (max: number) => z.string().max(max)

/** A short name or value. */
const Short = Text(200)

/** A sentence or two. */
const Line = Text(1000)

/** A paragraph. */
const Paragraph = Text(4000)

/** A hex colour as a model writes it, such as #1A2B3C. */
const Hex = Text(32)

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

/** How a past ad uses colour. */
export const COLOUR_SCHEMES = [
  'brand colours only',
  'one brand colour with neutrals',
  'several bright colours',
  'colours from the photo',
  'black and white or one tone',
] as const

/** Where a look's colours come from. */
export const COLOUR_SOURCES = [
  'the product',
  'fixed brand colours',
  'a set the brand rotates',
  "the photo's scene",
] as const

/** What varies between the versions of one design. */
export const DESIGN_VARIES = [
  'product or flavour',
  'colours',
  'words',
  'size or crop',
  'people or scene',
  'nothing: the same creative',
] as const

/** What a product line of the brand is. */
export const LINE_KINDS = ['physical', 'software', 'service'] as const

/** The most items each list of a read, a card or the core holds. */
export const LOOK_LIST_LIMIT = 40

/** A list of at most `LOOK_LIST_LIMIT` items. */
const List = <T extends z.ZodType>(item: T) => z.array(item).max(LOOK_LIST_LIMIT)

/** One item of the screen's answer, by its number in the call. */
export const ScreenItem = z.object({
  n: z.number().int(),
  kind: z.enum(SCREEN_KINDS),
  keep: z.boolean(),
  purpose: AdPurpose,
  shows_product: z.boolean(),
  note: Short,
})

/** The screen's answer: whether each item is the brand's own design, what it is and what it is for. */
export const ScreenAnswer = z.object({ items: z.array(ScreenItem) })
export type ScreenAnswer = z.infer<typeof ScreenAnswer>

/** A past ad's screen, as stored. */
export const PastAdScreen = ScreenItem.omit({ n: true })
export type PastAdScreen = z.infer<typeof PastAdScreen>

/** A piece named and described: a graphic device or a selling part. */
const Piece = z.object({ name: Short, looks: Line })

/** One item of the read's answer, by its number in the call. */
export const LookReadItem = z.object({
  n: z.number().int(),
  picture_kind: PictureKind,
  purpose: AdPurpose,
  backdrop: Line,
  colours: List(z.object({ hex: Hex, role: Short })),
  colour_scheme: z.enum(COLOUR_SCHEMES),
  texts: List(z.object({ role: Short, words: Line, lettering: Line, colour: Short, size: Short, place: Short })),
  layout: Paragraph,
  devices: List(Piece),
  ad_parts: List(Piece),
  product: Line,
  imagery: Line,
  mood: Short,
  slides: z.object({ each: List(z.object({ does: Line, layout: Line })), same_across: Line }),
})

/** The read's answer: each item's texts, colours, layout, devices, product and imagery. */
export const LookReadAnswer = z.object({ items: z.array(LookReadItem) })
export type LookReadAnswer = z.infer<typeof LookReadAnswer>

/** A past ad's full read, as stored. */
export const LookRead = LookReadItem.omit({ n: true })
export type LookRead = z.infer<typeof LookRead>

/** A layout inside a look, as the card step answers it: designs by their number in the call. */
const CardLayout = z.object({
  name: Short,
  for_what: Line,
  designs: z.array(z.number().int()),
  layout: Paragraph,
  pieces: Line,
})

/** The card step's answer: a look's rules and its layouts. */
export const LookCardAnswer = z.object({
  look: Paragraph,
  used_for: Line,
  picture_kind: Line,
  colour_source: z.enum(COLOUR_SOURCES),
  colour_recipe: z.object({
    most_common: Line,
    items: z.number().int(),
    other_ways: List(z.object({ way: Line, items: z.number().int() })),
  }),
  colour_sets: List(
    z.object({ backdrop: Short, second_tone: Short, headline: Short, body_text: Short, accent: Short }),
  ),
  lettering: List(
    z.object({ role: Short, looks: Line, colour: Short, size: Short, length: Short, closest_google_font: Short }),
  ),
  layouts: List(CardLayout),
  devices: List(z.object({ name: Short, looks: Line, items: z.number().int() })),
  ad_parts: List(z.object({ name: Short, looks: Line, place: Short, items: z.number().int() })),
  product: Line,
  imagery: Line,
  copy: z.object({ headline: Line, other_texts: Line, call_to_action: Line, examples: List(Line) }),
  logo: Line,
  carousel: Line,
  keep: List(Line),
  avoid: List(Line),
  image_description: Paragraph,
})
export type LookCardAnswer = z.infer<typeof LookCardAnswer>

/** The core step's answer: what the brand is, sells and sounds like. */
export const BrandCore = z.object({
  one_line: Line,
  audience: Line,
  positioning: Line,
  product_lines: List(z.object({ name: Short, kind: z.enum(LINE_KINDS) })),
  offers_seen: List(Line),
  voice: z.object({
    traits: List(Short),
    how_it_writes: Paragraph,
    uses: List(Short),
    never: List(Short),
    own_lines: List(Line),
  }),
  ad_voice: Line,
  logo: Line,
  brand_colours: List(z.object({ hex: Hex, name: Short })),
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
 * running ad; its rules (the card) and layouts; its designs' past ads, most proven first; and its design sheet.
 */
export const Look = z.object({
  id: z.string(),
  name: Short,
  whatMakesIt: Line,
  tellsApart: Line,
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
  card: LookCardAnswer.omit({ layouts: true }),
  layouts: z.array(LookLayout),
  leads: z.array(z.string()),
  sheetKey: PictureKey.nullable(),
})
export type Look = z.infer<typeof Look>

/**
 * A brand kit's looks, as stored: the brand core, the looks, the looks the person switched off (by id), when the looks
 * were built, whether a past ad was removed since, and the scan's counts: items collected and set aside, past ads kept
 * and how many are paid ads, designs and how many were made more than once, designs in a look and left out.
 */
export const BrandLooks = z.object({
  core: BrandCore,
  looks: z.array(Look),
  off: z.array(z.string()),
  builtAt: z.iso.datetime(),
  stale: z.boolean(),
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
