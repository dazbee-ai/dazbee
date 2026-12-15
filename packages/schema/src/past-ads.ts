// Past ads and their ad reads: the brand's own ads and posts a brand scan kept, where each came from, and what one
// does in fields, as the ad read call answers it and as a past ad keeps it.
import { z } from 'zod'

import { clipText } from './brand-profile.ts'

/** Where a past ad came from: the Meta ad library, the brand's Instagram posts, or the LinkedIn ad library. */
export const PAST_AD_SOURCES = ['meta', 'instagram', 'linkedin'] as const

export const PastAdSource = z.enum(PAST_AD_SOURCES)
export type PastAdSource = z.infer<typeof PastAdSource>

/** How an ad opens: the kinds of hook an ad read names. */
export const HOOK_TYPES = [
  'question',
  'claim',
  'number',
  'offer',
  'pain',
  'humour',
  'testimonial',
  'comparison',
  'story',
  'none',
] as const

/** What an ad's picture is made as. */
export const AD_LOOKS = [
  'studio photo',
  'lifestyle photo',
  'ugc photo',
  'illustration',
  'graphic design',
  'photo and graphics',
  'screenshot',
  'meme',
] as const

/** How much text an ad's picture holds. */
export const TEXT_AMOUNTS = ['none', 'a headline', 'a few lines', 'a lot'] as const

/** The most characters of each text field of an ad read, and of each item of its lists. */
export const AD_READ_TEXT_LIMIT = 400

/** The most items of each list of an ad read. */
export const AD_READ_LIST_LIMIT = 10

/**
 * The ad read call's answer: for each picture, in the order given and numbered from 1, what it is made of, in the
 * picture's own language. A model's answer has no length limits; they are kept when it is stored.
 */
export const AdReadAnswer = z.object({
  reads: z.array(
    z.object({
      n: z.number().int(),
      ad_kind: z
        .string()
        .describe(
          "a short name for this kind of ad, in plain words, e.g. 'product on bold colour', 'customer quote', 'ingredient close-up', 'offer card', 'meme', 'founder note'",
        ),
      layout: z.string(),
      headline: z.string(),
      hook_type: z.enum(HOOK_TYPES),
      hook: z.string(),
      cta: z.string(),
      offer: z.string(),
      look: z.enum(AD_LOOKS),
      subject: z.string(),
      product_view: z.string(),
      people: z.string(),
      colours: z.array(z.string()),
      text_amount: z.enum(TEXT_AMOUNTS),
      type_style: z.string(),
      mood: z.string(),
      devices: z
        .array(z.string())
        .describe(
          'recurring graphic devices: stickers, badges, mascots, hand-drawn arrows, price bursts, review stars and the like',
        ),
      sells_something: z.boolean().describe('false for news, events, memes and culture posts that sell nothing'),
    }),
  ),
})
export type AdReadAnswer = z.infer<typeof AdReadAnswer>

/** A text of an ad read. */
const ReadText = z.string().max(AD_READ_TEXT_LIMIT)

/** A list of an ad read. */
const ReadList = z.array(ReadText).max(AD_READ_LIST_LIMIT)

/** What one past ad does, as the past ad keeps it: its kind, layout, words, look, colours as hex and the like. */
export const AdRead = z.object({
  adKind: ReadText,
  layout: ReadText,
  headline: ReadText,
  hookType: z.enum(HOOK_TYPES),
  hook: ReadText,
  cta: ReadText,
  offer: ReadText,
  look: z.enum(AD_LOOKS),
  subject: ReadText,
  productView: ReadText,
  people: ReadText,
  colours: ReadList,
  textAmount: z.enum(TEXT_AMOUNTS),
  typeStyle: ReadText,
  mood: ReadText,
  devices: ReadList,
  sellsSomething: z.boolean(),
})
export type AdRead = z.infer<typeof AdRead>

/** The ad read one picture's answer makes, each text cut to its limit. */
export function adReadOf(answer: AdReadAnswer['reads'][number]): AdRead {
  const text = (value: string) => clipText(value, AD_READ_TEXT_LIMIT)
  const list = (items: string[]) => items.slice(0, AD_READ_LIST_LIMIT).map(text)
  return AdRead.parse({
    adKind: text(answer.ad_kind),
    layout: text(answer.layout),
    headline: text(answer.headline),
    hookType: answer.hook_type,
    hook: text(answer.hook),
    cta: text(answer.cta),
    offer: text(answer.offer),
    look: answer.look,
    subject: text(answer.subject),
    productView: text(answer.product_view),
    people: text(answer.people),
    colours: list(answer.colours),
    textAmount: answer.text_amount,
    typeStyle: text(answer.type_style),
    mood: text(answer.mood),
    devices: list(answer.devices),
    sellsSomething: answer.sells_something,
  })
}

/** What a post's picture shows: the brand's product, mostly words, people, or something else. */
export const POST_SHOWS = ['product', 'text', 'people', 'other'] as const

/**
 * What kind of picture a post is: the brand's own finished ad, a plain photo, a screenshot or repost, a creative made
 * with another company, an imitation of something other than an ad, or anything else. Only the brand's own ads teach
 * its kit; the scan never keeps screenshots, co-branded creatives or imitations.
 */
export const POST_KINDS = ['own_ad', 'photo', 'screenshot', 'co_branded', 'imitation', 'other'] as const

/** The kinds of post a scan never keeps, since they show another brand's or another format's design. */
export const POST_KINDS_LEFT_OUT: readonly (typeof POST_KINDS)[number][] = ['screenshot', 'co_branded', 'imitation']

/** The post pick call's answer: for each of a brand's posts, by its number from 1, whether it sells, what it shows and what kind of picture it is. */
export const PostPickAnswer = z.object({
  posts: z.array(
    z.object({
      number: z.number().int(),
      sells: z.boolean().describe('whether the post puts forward a product, a launch, an offer, a price or a shop'),
      shows: z.enum(POST_SHOWS).describe('what the post’s picture shows'),
      kind: z.enum(POST_KINDS).describe('what kind of picture the post is'),
    }),
  ),
})
export type PostPickAnswer = z.infer<typeof PostPickAnswer>
