// The post pick's call and answer: every post labelled with its number, kind and caption just before its picture, and
// what it answers of each number turned back into the posts' codes.
import { describe, expect, it } from 'vitest'

import { looksOf, postPickCall } from './post-pick.ts'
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
  it('labels each picture with its post’s number, whether it is a reel, and its caption', () => {
    const call = postPickCall(postsOf(['a', 'b'], ['b']), ['key-a', 'key-b'], 'pick')
    expect(call).toMatchObject({
      prompt: 'The brand’s posts:',
      pictures: ['key-a', 'key-b'],
      labels: ['Post 1 (post): "caption of a"', 'Post 2 (reel): "caption of b"'],
    })
  })

  it('turns what it answers of each number into the posts’ codes, ignoring numbers of no post', () => {
    const posts = postsOf(['a', 'b', 'c'])
    const json = {
      posts: [
        { number: 3, sells: true, shows: 'product', kind: 'own_ad' },
        { number: 1, sells: false, shows: 'text', kind: 'screenshot' },
        { number: 9, sells: true, shows: 'product', kind: 'own_ad' },
      ],
    }
    expect(looksOf({ kind: 'text', text: '', json }, posts)).toEqual(
      new Map([
        ['c', { sells: true, shows: 'product', kind: 'own_ad' }],
        ['a', { sells: false, shows: 'text', kind: 'screenshot' }],
      ]),
    )
    expect(looksOf({ kind: 'text', text: '', json: { nope: true } }, posts)).toEqual(new Map())
  })
})
