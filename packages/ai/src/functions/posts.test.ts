// Reading an Instagram posts answer into the posts a brand scan keeps.
import { describe, expect, it } from 'vitest'

import { instagramPostsOf, MAX_POSTS } from './posts.ts'

/** A post of code `code` with a picture, as the posts answer gives it, with `fields` over its own. */
function postOf(code: string, fields: Record<string, unknown> = {}) {
  return { code, display_uri: `https://cdn.example/${code}.jpg`, caption: { text: code }, media_type: 8, ...fields }
}

/** The codes of the posts kept from an answer of `items`. */
function keptOf(items: unknown[]) {
  const json = { items }
  return instagramPostsOf({ kind: 'text', text: JSON.stringify(json), json }).map((post) => post.sourceId)
}

describe('instagramPostsOf', () => {
  it('keeps each post once by its code', () => {
    expect(keptOf([postOf('a'), postOf('b'), postOf('a')])).toEqual(['a', 'b'])
  })

  it('keeps designed posts before reels, each by likes and comments, a comment worth three likes', () => {
    const items = [
      postOf('new-reel', { media_type: 2, like_count: 9000, comment_count: 10 }),
      postOf('quiet', { like_count: 100, comment_count: 0 }),
      postOf('talked-about', { like_count: 100, comment_count: 50 }),
      postOf('liked', { like_count: 200, comment_count: 0 }),
      postOf('hidden', { like_and_view_counts_disabled: true, like_count: 3 }),
      postOf('old-reel', { media_type: 2, like_count: 50, comment_count: 0 }),
    ]
    expect(keptOf(items)).toEqual(['talked-about', 'liked', 'quiet', 'hidden', 'new-reel', 'old-reel'])
  })

  it('leaves out paid partnerships and giveaways', () => {
    const items = [
      postOf('collab', { is_paid_partnership: true, like_count: 5000 }),
      postOf('giveaway', { caption: { text: 'Comment “PROTEIN” for my weekly planner!' }, like_count: 4000 }),
      postOf('contest', { caption: { text: 'Our big contest is live' }, like_count: 3000 }),
      postOf('own', { caption: { text: 'It’s 4:30 PM at work. You had an early lunch' }, like_count: 10 }),
    ]
    expect(keptOf(items)).toEqual(['own'])
  })

  it('keeps at most the best twelve', () => {
    const items = Array.from({ length: 20 }, (_, i) => postOf(`p${i}`, { like_count: i }))
    const kept = keptOf(items)
    expect(kept).toHaveLength(MAX_POSTS)
    expect(kept[0]).toBe('p19')
  })
})

describe('instagramPostsOf with the pick', () => {
  it('keeps the posts that sell first, reels after photos among each, and leaves out what it is told to', () => {
    const items = [
      postOf('statement', { like_count: 9000 }),
      postOf('selling-reel', { media_type: 2, like_count: 50 }),
      postOf('selling', { like_count: 10 }),
      postOf('removed', { like_count: 8000 }),
      postOf('other-reel', { media_type: 2, like_count: 7000 }),
    ]
    const json = { items }
    const kept = instagramPostsOf(
      { kind: 'text', text: '', json },
      new Set(['selling', 'selling-reel', 'removed']),
      (ad) => ad.sourceId === 'removed',
    )
    expect(kept.map((post) => post.sourceId)).toEqual(['selling', 'selling-reel', 'statement', 'other-reel'])
  })
})
