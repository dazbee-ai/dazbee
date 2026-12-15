// The post pick: which of a brand's Instagram posts sell something and what each one's picture shows, told from its
// picture and the start of its caption, up to 48 posts a call, so a brand scan keeps the posts that sell with the
// product in the picture first. It is free to the workspace: the call log keeps what it really cost.
import { answerSchema, type CallInput, type CallOutput, MAX_TEXT_PICTURES, PostPickAnswer } from '@dazbee/schema'

import { POST_PICK_PROMPT } from '../prompts/brand/post-pick.ts'
import type { PostCandidate, PostLook } from './posts.ts'
import type { AiFunctionDef } from './types.ts'

/** How many posts one pick call looks at. */
export const POSTS_A_PICK = MAX_TEXT_PICTURES

/** The most characters of a post's caption the pick is told. */
const CAPTION = 200

export const postPick: AiFunctionDef = {
  kind: 'text',
  prompt: POST_PICK_PROMPT,
  answer: PostPickAnswer,
  ceiling: 6000,
  presets: {
    // About 12,000 tokens in and 700 out a call of 48 posts, in about 20 s.
    luna: {
      model: 'gpt-6-luna',
      settings: { effort: 'low', tier: 'standard' },
      guess: { cost: 300_000n, seconds: 30 },
    },
  },
  fixedCharge: () => 0n,
}

/** The pick of `posts`, numbered from 1 in their order, each a thumbnail stored under its key in `pictures`. */
export function postPickCall(
  posts: readonly Pick<PostCandidate, 'reel' | 'caption'>[],
  pictures: readonly string[],
  instructions: string,
): CallInput {
  return {
    kind: 'text',
    instructions,
    prompt: 'The brand’s posts:',
    pictures: [...pictures],
    labels: posts.map(
      (post, i) => `Post ${i + 1} (${post.reel ? 'reel' : 'post'}): ${JSON.stringify(post.caption.slice(0, CAPTION))}`,
    ),
    schema: answerSchema(PostPickAnswer),
  }
}

/** What the pick's answer tells of each of `posts`, by its code; none for an output that isn't such an answer. */
export function looksOf(output: CallOutput | undefined, posts: readonly PostCandidate[]): Map<string, PostLook> {
  if (output?.kind !== 'text') return new Map()
  const answer = PostPickAnswer.safeParse(output.json)
  if (!answer.success) return new Map()
  return new Map(
    answer.data.posts.flatMap(({ number, ...look }) => {
      const post = posts[number - 1]
      return post ? [[post.code, look] as const] : []
    }),
  )
}
