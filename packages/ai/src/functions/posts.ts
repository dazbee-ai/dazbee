// The posts: a brand's last 12 Instagram posts, read by ScrapeCreators from its handle, each with the picture it
// shows (a reel's cover, a carousel's first). It is free to the workspace: the call log keeps what it really cost.
import { z } from 'zod'

import type { CallInput, CallOutput } from '@dazbee/schema'

import type { AiFunctionDef, ScrapedAd } from './types.ts'

/** How many of the brand's latest posts a scan keeps. */
export const MAX_POSTS = 12

export const posts: AiFunctionDef = {
  kind: 'scrape',
  presets: {
    // One credit a request: US$0.0022 with 18% GST at ₹96.31.
    scrapecreators: {
      model: 'scrapecreators-api',
      settings: { path: '/v2/instagram/user/posts', param: 'handle' },
      guess: { cost: 213_654n, seconds: 10 },
    },
  },
  fixedCharge: () => 0n,
}

/** The most characters of a post's caption the ad read is told. */
const WORDS = 200

/** A text ScrapeCreators may give in some other shape, or not at all. */
const Text = z.string().nullish().catch(null)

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

/**
 * The latest `MAX_POSTS` posts the answer holds that show a picture, each once by its code, newest first; none for any
 * other output.
 */
export function instagramPostsOf(output: CallOutput | undefined): ScrapedAd[] {
  if (output?.kind !== 'text') return []
  const answer = PostsAnswer.safeParse(output.json)
  if (!answer.success) return []
  const first = (versions: z.infer<typeof Versions>) => versions?.candidates?.find(Boolean)?.url ?? null
  const seen = new Set<string>()
  return (answer.data.items ?? [])
    .flatMap((post): ScrapedAd[] => {
      if (!post || seen.has(post.code)) return []
      const picture =
        first(post.image_versions2) ?? post.display_uri ?? first(post.carousel_media?.find(Boolean)?.image_versions2)
      if (!picture) return []
      seen.add(post.code)
      return [
        {
          source: 'instagram',
          sourceId: post.code,
          picture,
          link: post.url ?? `https://www.instagram.com/p/${post.code}/`,
          startedAt: typeof post.taken_at === 'number' ? new Date(post.taken_at * 1000) : null,
          words: `caption: ${JSON.stringify((post.caption?.text ?? '').slice(0, WORDS))}`,
        },
      ]
    })
    .slice(0, MAX_POSTS)
}
