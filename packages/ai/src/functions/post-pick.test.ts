// The post pick's call and answer: every post numbered with its caption, and the numbers it answers turned back into
// the posts' codes.
import { describe, expect, it } from 'vitest'

import { postPickCall, sellingOf } from './post-pick.ts'
import { postCandidates } from './posts.ts'

/** The candidates of posts `codes`, each a photo with its code as its caption, reels where `reels` says. */
function postsOf(codes: string[], reels: string[] = []) {
  const items = codes.map((code) => ({
    code,
    display_uri: `https://cdn.example/${code}.jpg`,
    caption: { text: `caption of ${code}` },
    media_type: reels.includes(code) ? 2 : 8,
    like_count: 1,
  }))
  return postCandidates({ kind: 'text', text: '', json: { items } })
}

describe('the post pick', () => {
  it('numbers every post from 1 with whether it is a reel and its caption', () => {
    const call = postPickCall(postsOf(['a', 'b'], ['b']), 'pick')
    expect(call.kind === 'text' && call.prompt).toBe(
      'The brand’s posts:\n1. post: "caption of a"\n2. reel: "caption of b"',
    )
  })

  it('turns the numbers it answers into the posts’ codes, ignoring numbers of no post', () => {
    const posts = postsOf(['a', 'b', 'c'])
    const json = { selling: [3, 1, 9] }
    expect(sellingOf({ kind: 'text', text: '', json }, posts)).toEqual(new Set(['c', 'a']))
    expect(sellingOf({ kind: 'text', text: '', json: { nope: true } }, posts)).toBeNull()
  })
})
