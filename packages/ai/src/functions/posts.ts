// The posts: a brand's 12 best Instagram posts of its last 240 or so, read by ScrapeCreators from its handle in
// pages, each with the picture it shows (a carousel's first, a reel's cover). The best sell something (as the post
// pick tells from their captions), then are photos and carousels rather than reels, then were liked and commented on
// most; paid partnerships and giveaways are left out, being other people's or a contest's, not the brand's own
// creative. It is free to the workspace: the call log keeps what it really cost.
import { z } from 'zod'

import type { CallInput, CallOutput } from '@dazbee/schema'

import type { AiFunctionDef, ScrapedAd } from './types.ts'

/** How many of the brand's posts a scan keeps. */
export const MAX_POSTS = 12

/** How many pages of posts a scan reads, about 12 posts a page: most brands' last year or so. */
const PAGES = 20

export const posts: AiFunctionDef = {
  kind: 'scrape',
  presets: {
    // One credit a page, up to 20 pages: US$0.0022 a credit with 18% GST at ₹96.31.
    scrapecreators: {
      model: 'scrapecreators-api',
      settings: {
        path: '/v2/instagram/user/posts',
        param: 'handle',
        pages: { most: PAGES, items: 'items', cursor: 'next_max_id', more: 'more_available' },
      },
      guess: { cost: 4_273_080n, seconds: 60 },
    },
  },
  fixedCharge: () => 0n,
}

/** The most characters of a post's caption the ad read is told. */
const WORDS = 200

/** A text ScrapeCreators may give in some other shape, or not at all. */
const Text = z.string().nullish().catch(null)

/** A count ScrapeCreators may give in some other shape, or not at all. */
const Count = z.number().nonnegative().nullish().catch(null)

/** Instagram's media type of a video, a reel among them. */
const VIDEO = 2

/** How much a comment counts against a like when posts are ranked: it takes more to write one. */
const COMMENT_WEIGHT = 3

/** A caption that runs a giveaway or a contest, or asks for a comment to send something. */
const GIVEAWAY = /\b(giveaways?|contests?)\b|\bcomment\s+["“'‘]?[\p{L}\p{N}]+["”'’]?\s+(to|for|and|below)\b/iu

/** A picture's versions, largest first, as Instagram gives them. */
const Versions = z
  .object({
    candidates: z
      .array(z.object({ url: z.string() }).nullable().catch(null))
      .nullish()
      .catch(null),
  })
  .nullish()
  .catch(null)

/** The posts answer: each post read on its own, so one odd post loses only itself. */
const PostsAnswer = z.object({
  items: z
    .array(
      z
        .object({
          code: z.string().min(1),
          url: Text,
          taken_at: z.number().nullish().catch(null),
          media_type: z.number().nullish().catch(null),
          like_count: Count,
          comment_count: Count,
          like_and_view_counts_disabled: z.boolean().nullish().catch(null),
          is_paid_partnership: z.boolean().nullish().catch(null),
          caption: z.object({ text: Text }).nullish().catch(null),
          image_versions2: Versions,
          display_uri: Text,
          carousel_media: z
            .array(z.object({ image_versions2: Versions }).nullable().catch(null))
            .nullish()
            .catch(null),
        })
        .nullable()
        .catch(null),
    )
    .nullish()
    .catch(null),
})

/** The read of the Instagram account `handle`'s latest posts. */
export function postsCall(handle: string): CallInput {
  return { kind: 'scrape', target: handle }
}

/** A post a scan may keep: its code, whether it is a reel, its caption, and what the scan keeps of it. */
export interface PostCandidate {
  code: string
  reel: boolean
  caption: string
  ad: ScrapedAd
  /** Its likes and three times its comments; null when its counts are hidden. */
  score: number | null
  taken: number
}

/**
 * The posts the answer holds that show a picture, each once by its code, paid partnerships and giveaways left out,
 * the most liked and commented on first; none for any other output.
 */
export function postCandidates(output: CallOutput | undefined): PostCandidate[] {
  if (output?.kind !== 'text') return []
  const answer = PostsAnswer.safeParse(output.json)
  if (!answer.success) return []
  const first = (versions: z.infer<typeof Versions>) => versions?.candidates?.find(Boolean)?.url ?? null
  const seen = new Set<string>()
  return (answer.data.items ?? [])
    .flatMap((post): PostCandidate[] => {
      if (!post || seen.has(post.code)) return []
      seen.add(post.code)
      const caption = post.caption?.text ?? ''
      if (post.is_paid_partnership === true || GIVEAWAY.test(caption)) return []
      const picture =
        first(post.image_versions2) ?? post.display_uri ?? first(post.carousel_media?.find(Boolean)?.image_versions2)
      if (!picture) return []
      const hidden = post.like_and_view_counts_disabled === true || post.like_count == null
      return [
        {
          code: post.code,
          reel: post.media_type === VIDEO,
          caption,
          ad: {
            source: 'instagram',
            sourceId: post.code,
            picture,
            link: post.url ?? `https://www.instagram.com/p/${post.code}/`,
            startedAt: typeof post.taken_at === 'number' ? new Date(post.taken_at * 1000) : null,
            words: `caption: ${JSON.stringify(caption.slice(0, WORDS))}`,
          },
          score: hidden ? null : (post.like_count ?? 0) + COMMENT_WEIGHT * (post.comment_count ?? 0),
          taken: post.taken_at ?? 0,
        },
      ]
    })
    .sort(
      (a, b) =>
        Number(a.score === null) - Number(b.score === null) || (b.score ?? 0) - (a.score ?? 0) || b.taken - a.taken,
    )
}

/**
 * The best `MAX_POSTS` of the answer's posts: those that sell (by the codes in `selling`) before those that don't, and
 * within each the photos and carousels before the reels, each by how much its followers liked and commented on it,
 * most first (posts whose counts are hidden after those with counts, newest first); paid partnerships and giveaways
 * left out, and those `leftOut` says. With no `selling`, the photos and carousels first. None for any other output.
 */
export function instagramPostsOf(
  output: CallOutput | undefined,
  selling: ReadonlySet<string> | null = null,
  leftOut: (ad: ScrapedAd) => boolean = () => false,
): ScrapedAd[] {
  const sells = (post: PostCandidate) => (selling ? selling.has(post.code) : true)
  return postCandidates(output)
    .filter((post) => !leftOut(post.ad))
    .map((post, rank) => ({ post, rank }))
    .sort(
      (a, b) =>
        Number(sells(b.post)) - Number(sells(a.post)) || Number(a.post.reel) - Number(b.post.reel) || a.rank - b.rank,
    )
    .slice(0, MAX_POSTS)
    .map(({ post }) => post.ad)
}
