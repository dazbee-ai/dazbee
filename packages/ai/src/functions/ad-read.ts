// The ad read: up to five of a brand's own ads or posts read from their pictures and words, each into the fields of
// an ad read, in its own language. It is free to the workspace: the call log keeps what it really cost.
import { AdReadAnswer, answerSchema, type CallInput, type PastAdSource } from '@dazbee/schema'

import { AD_READ_PROMPT } from '../prompts/brand/ad-read.ts'
import type { AiFunctionDef, ScrapedAd } from './types.ts'

/** How many pictures one ad read call reads. */
export const READS_A_CALL = 5

/** What the ad read is told the pictures of each place are. */
const SOURCE_LINES: Record<PastAdSource, string> = {
  meta: 'Ads the brand runs now on Meta, longest-running first:',
  linkedin: 'Ads the brand runs now on LinkedIn:',
  instagram: 'The brand’s Instagram posts, those that sell with the product in the picture first:',
}

export const adRead: AiFunctionDef = {
  kind: 'text',
  prompt: AD_READ_PROMPT,
  answer: AdReadAnswer,
  ceiling: 8000,
  presets: {
    // About 2,000 tokens in and 1,250 out a call of five pictures, in about 28 s.
    luna: {
      model: 'gpt-6-luna',
      settings: { effort: 'low', tier: 'standard' },
      guess: { cost: 100_000n, seconds: 30 },
    },
  },
  fixedCharge: () => 0n,
}

/** The read of `ads`, all from `source`, each a picture stored under its key in `pictures`. */
export function adReadCall(
  source: PastAdSource,
  ads: readonly Pick<ScrapedAd, 'words'>[],
  pictures: readonly string[],
  instructions: string,
): CallInput {
  return {
    kind: 'text',
    instructions,
    prompt: [SOURCE_LINES[source], ...ads.map((ad, i) => `${i + 1}. ${ad.words}`)].join('\n'),
    pictures: [...pictures],
    schema: answerSchema(AdReadAnswer),
  }
}
