// The posts: a brand's Instagram posts of its last 480 or so, or of those since its last scan, read by ScrapeCreators
// from its handle in pages, each with the picture it shows (a carousel's first, a reel's cover). A scan keeps the
// photos and carousels the post pick says sell with the product in the picture, as it tells from each one's picture
// and caption, the most liked and commented on first; when they are too few, the next best fill in: those that show
// the product, then those that sell, then the rest, the reels last. Paid partnerships and giveaways are left out,
// being other people's or a contest's, not the brand's own creative. For the looks, a scan collects every photo and
// carousel instead, with a carousel's first slides and no reel, a paid partnership noted rather than left out, for
// the screen to judge. It is free to the workspace: the call log keeps what it really cost.
import { z } from 'zod'

import { type CallInput, type CallOutput, POST_KINDS_LEFT_OUT, type PostPickAnswer } from '@dazbee/schema'

import { type AiFunctionDef, type CollectedItem, MAX_SLIDES, type ScrapedAd } from './types.ts'

/** The most of the brand's posts a scan keeps. */
export const MAX_POSTS = 60

/** How many posts a scan keeps when it can: the next best fill in when fewer pass the pick. */
export const MIN_POSTS = 12

/** How many pages of posts a scan reads, about 12 posts a page: most brands' last two years or so. */
const PAGES = 40

export const posts: AiFunctionDef = {
  kind: 'scrape',
  presets: {
    // One credit a page, up to 40 pages: US$0.0022 a credit with 18% GST at ₹96.31.
    scrapecreators: {
      model: 'scrapecreators-api',
      settings: {
        path: '/v2/instagram/user/posts',
        param: 'handle',
        pages: { most: PAGES, items: 'items', cursor: 'next_max_id', more: 'more_available', time: 'taken_at' },
      },
      guess: { cost: 8_546_160n, seconds: 90 },
    },
  },
  fixedCharge: () => 0n,
}

/** The most characters of a post's caption the screen and full read are told. */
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
            .array(
              z
                .object({ image_versions2: Versions, media_type: z.number().nullish().catch(null) })
                .nullable()
                .catch(null),
            )
            .nullish()
            .catch(null),
          coauthor_producers: z
            .array(z.object({ username: Text }).nullable().catch(null))
            .nullish()
            .catch(null),
        })
        .nullable()
        .catch(null),
    )
    .nullish()
    .catch(null),
})

/** The posts answer's account, as each post names it. */
const PostsAccount = z.object({
  items: z.array(
    z
      .object({ user: z.object({ username: z.string().min(1) }) })
      .nullable()
      .catch(null),
  ),
})

/**
 * The handle of the Instagram account most of the posts answer's posts are from, a pinned post of a partner's not
 * counting against it; null for any other output.
 */
export function postsHandleOf(output: CallOutput | undefined): string | null {
  if (output?.kind !== 'text') return null
  const answer = PostsAccount.safeParse(output.json)
  if (!answer.success) return null
  const counts = new Map<string, number>()
  for (const item of answer.data.items) {
    if (item) counts.set(item.user.username, (counts.get(item.user.username) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

/** The read of the Instagram account `handle`'s latest posts, back to `since` (Unix seconds) when given. */
export function postsCall(handle: string, since: number | null = null): CallInput {
  return { kind: 'scrape', target: handle, ...(since === null ? {} : { since }) }
}

/**
 * A post a scan may keep: its code, whether it is a reel, its caption, what the scan keeps of it, and the smallest
 * version of its picture, which the post pick looks at.
 */
export interface PostCandidate {
  code: string
  reel: boolean
  caption: string
  ad: ScrapedAd
  thumbnail: string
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
  const last = (versions: z.infer<typeof Versions>) => versions?.candidates?.findLast(Boolean)?.url ?? null
  const seen = new Set<string>()
  return (answer.data.items ?? [])
    .flatMap((post): PostCandidate[] => {
      if (!post || seen.has(post.code)) return []
      seen.add(post.code)
      const caption = post.caption?.text ?? ''
      if (post.is_paid_partnership === true || GIVEAWAY.test(caption)) return []
      const versions = post.image_versions2?.candidates?.some(Boolean)
        ? post.image_versions2
        : post.carousel_media?.find(Boolean)?.image_versions2
      const picture = first(post.image_versions2) ?? post.display_uri ?? first(versions)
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
          thumbnail: last(versions) ?? picture,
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

/** What the post pick tells of a post: whether it sells, and what its picture shows. */
export type PostLook = Omit<PostPickAnswer['posts'][number], 'number'>

/** The photos and carousels of `posts`, which the post pick looks at, in their order. */
export function postsToPick(posts: readonly PostCandidate[]): PostCandidate[] {
  return posts.filter((post) => !post.reel)
}

/**
 * The answer's posts as a scan ranks them, by what the post pick told of each in `looks` (by its code): `passed`, the
 * photos and carousels that are the brand's own ads selling with the product in the picture; then `others`, those that show the product, then
 * those that sell, then the rest, the reels last; each by how much its followers liked and commented on it, most
 * first (posts whose counts are hidden after those with counts, newest first). Paid partnerships and giveaways are
 * left out, and those `leftOut` says, and so are screenshots, co-branded creatives and imitations. None for any other output.
 */
export function rankedPosts(
  output: CallOutput | undefined,
  looks: ReadonlyMap<string, PostLook>,
  leftOut: (ad: ScrapedAd) => boolean = () => false,
): { passed: ScrapedAd[]; others: ScrapedAd[] } {
  const tier = (post: PostCandidate) => {
    const look = looks.get(post.code)
    if (post.reel) return 4
    const product = look?.shows === 'product'
    return look?.sells && product && look.kind === 'own_ad' ? 0 : product ? 1 : look?.sells ? 2 : 3
  }
  const ranked = postCandidates(output)
    .filter((post) => !leftOut(post.ad) && !POST_KINDS_LEFT_OUT.includes(looks.get(post.code)?.kind ?? 'other'))
    .map((post, rank) => ({ post, rank, tier: tier(post) }))
    .sort((a, b) => a.tier - b.tier || a.rank - b.rank)
  return {
    passed: ranked.filter(({ tier }) => tier === 0).map(({ post }) => post.ad),
    others: ranked.filter(({ tier }) => tier > 0).map(({ post }) => post.ad),
  }
}

/**
 * The posts a scan keeps: those that `passed` the pick, then those an earlier scan kept (`before`), up to `MAX_POSTS`;
 * when they are fewer than `MIN_POSTS`, the best `others` fill in up to it. Each post once, by its code.
 */
export function keptPosts(
  passed: readonly ScrapedAd[],
  before: readonly ScrapedAd[],
  others: readonly ScrapedAd[],
): ScrapedAd[] {
  const kept: ScrapedAd[] = []
  const codes = new Set<string>()
  const add = (ads: readonly ScrapedAd[], most: number) => {
    for (const ad of ads) {
      if (kept.length >= most) return
      if (codes.has(ad.sourceId)) continue
      codes.add(ad.sourceId)
      kept.push(ad)
    }
  }
  add(passed, MAX_POSTS)
  add(before, MAX_POSTS)
  add(others, MIN_POSTS)
  return kept
}

/**
 * The posts a scan collects for its looks: each photo and carousel once by its code, newest first as the answer gives
 * them, none the person removed and no reel; each with its picture and a carousel's next slides that are no video, at
 * most `MAX_SLIDES`, its caption, and in its notes, a paid partnership and its co-authors. None for
 * any other output.
 */
export function collectedPosts(output: CallOutput | undefined, removed: (ad: ScrapedAd) => boolean): CollectedItem[] {
  if (output?.kind !== 'text') return []
  const answer = PostsAnswer.safeParse(output.json)
  if (!answer.success) return []
  const largest = (versions: z.infer<typeof Versions>) => versions?.candidates?.find(Boolean)?.url ?? null
  const seen = new Set<string>()
  return (answer.data.items ?? []).flatMap((post): CollectedItem[] => {
    if (!post || post.media_type === VIDEO || seen.has(post.code)) return []
    seen.add(post.code)
    const slides = post.carousel_media?.filter((slide) => slide !== null) ?? []
    const pictures = (
      slides.length > 0
        ? slides.filter((slide) => slide.media_type !== VIDEO).map((slide) => largest(slide.image_versions2))
        : [largest(post.image_versions2) ?? post.display_uri ?? null]
    )
      .filter((link): link is string => Boolean(link))
      .slice(0, MAX_SLIDES)
    const [picture] = pictures
    if (!picture) return []
    const caption = post.caption?.text ?? ''
    const ad: ScrapedAd = {
      source: 'instagram',
      sourceId: post.code,
      picture,
      link: post.url ?? `https://www.instagram.com/p/${post.code}/`,
      startedAt: typeof post.taken_at === 'number' ? new Date(post.taken_at * 1000) : null,
      words: `caption: ${JSON.stringify(caption.slice(0, WORDS))}`,
    }
    if (removed(ad)) return []
    const partners = (post.coauthor_producers ?? []).flatMap((account) => (account?.username ? [account.username] : []))
    const notes = [
      post.is_paid_partnership === true ? 'paid partnership' : '',
      partners.length > 0 ? `co-authors: ${partners.join(', ')}` : '',
    ]
    return [
      {
        ...ad,
        pictures,
        slides: slides.length,
        daysRunning: null,
        adType: slides.length > 0 ? 'CAROUSEL' : 'IMAGE',
        caption,
        notes: notes.filter(Boolean).join('\n'),
      },
    ]
  })
}
