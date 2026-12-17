// Past ads: the brand's own ads and posts a brand scan kept, where each came from, and what the post pick and the
// screen tell of them.
import { z } from 'zod'

/** Where a past ad came from: the Meta ad library, the brand's Instagram posts, or the LinkedIn ad library. */
export const PAST_AD_SOURCES = ['meta', 'instagram', 'linkedin'] as const

export const PastAdSource = z.enum(PAST_AD_SOURCES)
export type PastAdSource = z.infer<typeof PastAdSource>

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
