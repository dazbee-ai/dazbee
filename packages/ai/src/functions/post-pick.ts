// The post pick: which of a brand's Instagram posts sell something, told from their captions in one text call, so a
// brand scan keeps those first. It is free to the workspace: the call log keeps what it really cost.
import { answerSchema, type CallInput, type CallOutput, PostPickAnswer } from '@dazbee/schema'

import { POST_PICK_PROMPT } from '../prompts/brand/post-pick.ts'
import type { PostCandidate } from './posts.ts'
import type { AiFunctionDef } from './types.ts'

/** The most characters of a post's caption the pick is told. */
const CAPTION = 300

export const postPick: AiFunctionDef = {
  kind: 'text',
  prompt: POST_PICK_PROMPT,
  answer: PostPickAnswer,
  ceiling: 4000,
  presets: {
    // About 8,000 tokens in and 300 out for 100 posts, in about 10 s.
    luna: {
      model: 'gpt-6-luna',
      settings: { effort: 'low', tier: 'standard' },
      guess: { cost: 100_000n, seconds: 20 },
    },
  },
  fixedCharge: () => 0n,
}

/** The pick of `posts`, numbered from 1 in their order. */
export function postPickCall(posts: readonly PostCandidate[], instructions: string): CallInput {
  const lines = posts.map(
    (post, i) => `${i + 1}. ${post.reel ? 'reel' : 'post'}: ${JSON.stringify(post.caption.slice(0, CAPTION))}`,
  )
  return {
    kind: 'text',
    instructions,
    prompt: ['The brand’s posts:', ...lines].join('\n'),
    pictures: [],
    schema: answerSchema(PostPickAnswer),
  }
}

/** The codes of `posts` the pick's answer says sell; null for an output that isn't such an answer. */
export function sellingOf(output: CallOutput | undefined, posts: readonly PostCandidate[]): Set<string> | null {
  if (output?.kind !== 'text') return null
  const answer = PostPickAnswer.safeParse(output.json)
  if (!answer.success) return null
  return new Set(
    answer.data.selling.flatMap((n) => {
      const post = posts[n - 1]
      return post ? [post.code] : []
    }),
  )
}
