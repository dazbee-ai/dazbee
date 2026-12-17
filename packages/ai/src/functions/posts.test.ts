// Reading an Instagram posts answer into the posts a brand scan keeps, and the posts it collects for its looks.
import { describe, expect, it } from 'vitest'

import {
  collectedPosts,
  keptPosts,
  MAX_POSTS,
  MIN_POSTS,
  postCandidates,
  type PostLook,
  postsHandleOf,
  postsToPick,
  rankedPosts,
} from './posts.ts'
import { notesOf } from './screen.ts'
import type { ScrapedAd } from './types.ts'

/** A post of code `code` with a picture, as the posts answer gives it, with `fields` over its own. */
function postOf(code: string, fields: Record<string, unknown> = {}) {
  return { code, display_uri: `https://cdn.example/${code}.jpg`, caption: { text: code }, media_type: 8, ...fields }
}

/** The posts answer of `items`. */
function answerOf(items: unknown[]) {
  return { kind: 'text' as const, text: '', json: { items } }
}

/** The codes of `ads`. */
const codes = (ads: readonly ScrapedAd[]) => ads.map((ad) => ad.sourceId)

/** Posts `names` as ads. */
const adsOf = (...names: string[]): ScrapedAd[] =>
  names.map((name) => ({ source: 'instagram', sourceId: name, picture: '', link: '', startedAt: null, words: '' }))

describe('collectedPosts', () => {
  it('collects each photo and carousel once, newest first, with a carousel’s first four picture slides and its count, and no reel', () => {
    const slide = (n: number, media_type = 1) => ({
      media_type,
      image_versions2: {
        candidates: [{ url: `https://cdn.example/s${n}.jpg` }, { url: 'https://cdn.example/small.jpg' }],
      },
    })
    const items = [
      postOf('photo'),
      postOf('reel', { media_type: 2 }),
      postOf('carousel', { carousel_media: [slide(1), slide(2, 2), slide(3), slide(4), slide(5), slide(6)] }),
      postOf('partner', { is_paid_partnership: true, coauthor_producers: [{ username: 'friend' }] }),
      postOf('photo'),
      postOf('removed'),
    ]
    const collected = collectedPosts(answerOf(items), (ad) => ad.sourceId === 'removed')
    expect(collected.map((post) => [post.sourceId, post.adType, post.pictures, post.slides, post.notes])).toEqual([
      ['photo', 'IMAGE', ['https://cdn.example/photo.jpg'], 0, ''],
      ['carousel', 'CAROUSEL', [1, 3, 4, 5].map((n) => `https://cdn.example/s${n}.jpg`), 6, ''],
      ['partner', 'IMAGE', ['https://cdn.example/partner.jpg'], 0, 'paid partnership\nco-authors: friend'],
    ])
    // The screen, the full read and the card are told how long the carousel is, not how many slides were kept.
    const [, carousel] = collected
    if (!carousel) throw new Error('no carousel')
    expect(notesOf(carousel)).toBe('carousel of 6')
  })
})

describe('postCandidates', () => {
  it('keeps each post once by its code, the most liked and commented on first, a comment worth three likes', () => {
    const items = [
      postOf('quiet', { like_count: 100, comment_count: 0 }),
      postOf('talked-about', { like_count: 100, comment_count: 50 }),
      postOf('liked', { like_count: 200, comment_count: 0 }),
      postOf('hidden', { like_and_view_counts_disabled: true, like_count: 3 }),
      postOf('liked'),
    ]
    expect(postCandidates(answerOf(items)).map((post) => post.code)).toEqual([
      'talked-about',
      'liked',
      'quiet',
      'hidden',
    ])
  })

  it('leaves out paid partnerships and giveaways', () => {
    const items = [
      postOf('collab', { is_paid_partnership: true, like_count: 5000 }),
      postOf('giveaway', { caption: { text: 'Comment “PROTEIN” for my weekly planner!' }, like_count: 4000 }),
      postOf('contest', { caption: { text: 'Our big contest is live' }, like_count: 3000 }),
      postOf('own', { caption: { text: 'It’s 4:30 PM at work. You had an early lunch' }, like_count: 10 }),
    ]
    expect(postCandidates(answerOf(items)).map((post) => post.code)).toEqual(['own'])
  })

  it('gives the pick the smallest version of a post’s picture, and the scan the largest', () => {
    const versions = { candidates: [{ url: 'https://cdn.example/big.jpg' }, { url: 'https://cdn.example/small.jpg' }] }
    const [carousel] = postCandidates(answerOf([{ code: 'c', carousel_media: [{ image_versions2: versions }] }]))
    expect(carousel).toMatchObject({
      thumbnail: 'https://cdn.example/small.jpg',
      ad: { picture: 'https://cdn.example/big.jpg' },
    })
  })
})

describe('postsToPick', () => {
  it('gives the pick the photos and carousels, never the reels', () => {
    const posts = postCandidates(answerOf([postOf('reel', { media_type: 2 }), postOf('photo', { media_type: 1 })]))
    expect(postsToPick(posts).map((post) => post.code)).toEqual(['photo'])
  })
})

describe('rankedPosts', () => {
  it('passes the photos that sell with the product in the picture, and ranks the rest by what they show', () => {
    const items = [
      postOf('statement', { like_count: 9000 }),
      postOf('reel', { media_type: 2, like_count: 8000 }),
      postOf('sells-in-words', { like_count: 700 }),
      postOf('shows-product', { like_count: 600 }),
      postOf('launch', { like_count: 300 }),
      postOf('removed', { like_count: 8000 }),
      postOf('second-launch', { like_count: 200 }),
    ]
    const looks = new Map<string, PostLook>([
      ['statement', { sells: false, shows: 'text', kind: 'other' }],
      ['sells-in-words', { sells: true, shows: 'text', kind: 'own_ad' }],
      ['shows-product', { sells: false, shows: 'product', kind: 'photo' }],
      ['launch', { sells: true, shows: 'product', kind: 'own_ad' }],
      ['removed', { sells: true, shows: 'product', kind: 'own_ad' }],
      ['second-launch', { sells: true, shows: 'product', kind: 'own_ad' }],
    ])
    const { passed, others } = rankedPosts(answerOf(items), looks, (ad) => ad.sourceId === 'removed')
    expect(codes(passed)).toEqual(['launch', 'second-launch'])
    expect(codes(others)).toEqual(['shows-product', 'sells-in-words', 'statement', 'reel'])
  })

  it("leaves out screenshots, co-branded posts and imitations, and passes only the brand's own ads", () => {
    const items = [
      postOf('tweet', { like_count: 900 }),
      postOf('collab', { like_count: 800 }),
      postOf('parody', { like_count: 700 }),
      postOf('pack-shot', { like_count: 600 }),
      postOf('ad', { like_count: 500 }),
    ]
    const looks = new Map<string, PostLook>([
      ['tweet', { sells: true, shows: 'product', kind: 'screenshot' }],
      ['collab', { sells: true, shows: 'product', kind: 'co_branded' }],
      ['parody', { sells: true, shows: 'product', kind: 'imitation' }],
      ['pack-shot', { sells: true, shows: 'product', kind: 'photo' }],
      ['ad', { sells: true, shows: 'product', kind: 'own_ad' }],
    ])
    const { passed, others } = rankedPosts(answerOf(items), looks)
    expect(codes(passed)).toEqual(['ad'])
    expect(codes(others)).toEqual(['pack-shot'])
  })

  it('passes none when the pick told nothing, so the most liked photos come first', () => {
    const items = [postOf('reel', { media_type: 2, like_count: 900 }), postOf('a', { like_count: 5 }), postOf('b')]
    const { passed, others } = rankedPosts(answerOf(items), new Map())
    expect(passed).toEqual([])
    expect(codes(others)).toEqual(['a', 'b', 'reel'])
  })
})

describe('keptPosts', () => {
  it('keeps every post that passed, then those kept before, up to the most', () => {
    const passed = adsOf(...Array.from({ length: MAX_POSTS - 1 }, (_, i) => `new${i}`))
    const kept = keptPosts(passed, adsOf('old1', 'new0', 'old2'), adsOf('other'))
    expect(kept).toHaveLength(MAX_POSTS)
    expect(codes(kept).slice(-2)).toEqual(['new58', 'old1'])
  })

  it('fills in with the best of the others when too few passed', () => {
    const others = adsOf(...Array.from({ length: 20 }, (_, i) => `other${i}`))
    const kept = keptPosts(adsOf('launch'), adsOf('old'), others)
    expect(kept).toHaveLength(MIN_POSTS)
    expect(codes(kept).slice(0, 3)).toEqual(['launch', 'old', 'other0'])
  })
})

describe('postsHandleOf', () => {
  it('reads the account the posts are from', () => {
    const partner = postOf('pinned', { user: { username: 'partner' } })
    const own = [postOf('a', { user: { username: 'brand' } }), postOf('b', { user: { username: 'brand' } })]
    expect(postsHandleOf(answerOf([null, partner, ...own]))).toBe('brand')
    expect(postsHandleOf(answerOf([]))).toBeNull()
  })
})
