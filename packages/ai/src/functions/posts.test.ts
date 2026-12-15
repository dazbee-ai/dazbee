// Reading an Instagram posts answer into the posts a brand scan keeps.
import { describe, expect, it } from 'vitest'

import { instagramPostsOf } from './posts.ts'

/** A post of code `code` with a picture, as the posts answer gives it. */
function postOf(code: string) {
  return { code, display_uri: `https://cdn.example/${code}.jpg`, caption: { text: code } }
}

describe('instagramPostsOf', () => {
  it('keeps each post once by its code', () => {
    const json = { items: [postOf('a'), postOf('b'), postOf('a')] }
    const posts = instagramPostsOf({ kind: 'text', text: JSON.stringify(json), json })
    expect(posts.map((post) => post.sourceId)).toEqual(['a', 'b'])
  })
})
