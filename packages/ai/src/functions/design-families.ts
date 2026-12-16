// The families call: which of a brand's own creatives are one design made again (for another product, in other
// colours, at another size, with changed words, or posted twice), told from numbered grids of their pictures at
// 2048 px in high detail and the headline read from each, as the brand kit lab found them. It is free to the
// workspace: the call log keeps what it really cost.
import {
  answerSchema,
  type CallInput,
  type CallOutput,
  FamiliesAnswer,
  type FamilyItem,
  type FullRead,
  type PastAdSource,
} from '@dazbee/schema'

import { DESIGN_FAMILIES_PROMPT } from '../prompts/brand/design-families.ts'
import type { AiFunctionDef } from './types.ts'

/** The side and detail each grid is sent at. */
const GRID_VIEW = { side: 2048, detail: 'high' } as const

/** The most characters of a creative's headline the call is told. */
const HEADLINE = 70

/** The most creatives the families call looks at. */
export const MAX_FAMILY_CREATIVES = 240

/** A creative the families call looks at: where it came from, how long it ran, and the headline read from it. */
export interface FamilyCreative {
  source: PastAdSource
  daysRunning: number | null
  headline: string
}

export const designFamilies: AiFunctionDef = {
  kind: 'text',
  prompt: DESIGN_FAMILIES_PROMPT,
  answer: FamiliesAnswer,
  ceiling: 12_000,
  // It looks at every grid with some reasoning: up to a couple of minutes for a big brand.
  timeoutMs: 240_000,
  presets: {
    // Up to twelve grids at 2048 px in high detail, about 33,000 tokens in and up to 5,000 out with reasoning.
    terra: {
      model: 'gpt-6.1-terra',
      settings: { effort: 'medium', tier: 'standard' },
      guess: { cost: 8_000_000n, seconds: 90 },
    },
  },
  fixedCharge: () => 0n,
}

/**
 * The families call of `creatives`, numbered from 1 in their order, each told by its source and headline; `grids`
 * holds the stored grids of their pictures, each tile numbered as its creative is.
 */
export function familiesCall(
  creatives: readonly FamilyCreative[],
  grids: readonly string[],
  instructions: string,
): CallInput {
  const lines = creatives.map(
    (creative, i) => `${i + 1} (${kindOf(creative)}): ${JSON.stringify(creative.headline.slice(0, HEADLINE))}`,
  )
  return {
    kind: 'text',
    instructions,
    prompt: [
      `${creatives.length} creatives:`,
      ...lines,
      '',
      `The pictures: ${grids.length} sheets, each tile numbered at its top left, in number order.`,
    ].join('\n'),
    pictures: [...grids],
    views: grids.map(() => GRID_VIEW),
    schema: answerSchema(FamiliesAnswer),
  }
}

/**
 * The families the answer finds among `count` creatives, each with its members' numbers in the call: a number out
 * of range is left out, as is a creative already in an earlier family, and a family left with fewer than two
 * members; none for an output that isn't such an answer.
 */
export function familiesOf(output: CallOutput | undefined, count: number): FamilyItem[] {
  if (output?.kind !== 'text') return []
  const answer = FamiliesAnswer.safeParse(output.json)
  if (!answer.success) return []
  const seen = new Set<number>()
  return answer.data.families.flatMap((family) => {
    const members = [...new Set(family.members)].filter((n) => n >= 1 && n <= count && !seen.has(n))
    if (members.length < 2) return []
    for (const n of members) seen.add(n)
    return [{ ...family, members }]
  })
}

/** What a creative is, as the call is told: a Meta ad with the days it ran, another ad, or a post. */
function kindOf(creative: FamilyCreative): string {
  if (creative.source === 'meta') return `ad, ${creative.daysRunning ?? 0} days`
  return creative.source === 'instagram' ? 'post' : 'ad'
}

/** A full read's headline: its text whose role is the headline, else its first text; empty when it has none. */
export function headlineOf(read: FullRead): string {
  const headline = read.texts.find((text) => text.role.toLowerCase().startsWith('head'))?.words
  return headline || read.texts[0]?.words || ''
}
