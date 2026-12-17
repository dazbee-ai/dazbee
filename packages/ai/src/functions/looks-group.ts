// The group call: the 3 to 5 looks a brand's own designs fall into, each design shown as its lead's picture at
// 384 px in low detail with a short note of how it is made, as the brand kit lab grouped them. It is free to the
// workspace: the call log keeps what it really cost.
import {
  answerSchema,
  type CallInput,
  type CallOutput,
  type FullRead,
  type GroupedLook,
  LooksGroupAnswer,
  type PastAdSource,
} from '@dazbee/schema'

import { LOOKS_GROUP_PROMPT } from '../prompts/brand/looks-group.ts'
import type { AiFunctionDef } from './types.ts'

/** The side and detail each design's picture is sent at. */
const GROUP_VIEW = { side: 384, detail: 'low' } as const

/** A design the group call looks at: where its lead ran, its lead's full read, and what varies between its versions. */
export interface GroupedDesign {
  source: PastAdSource
  fullRead: FullRead
  versions: number
  varies: readonly string[]
}

export const looksGroup: AiFunctionDef = {
  kind: 'text',
  prompt: LOOKS_GROUP_PROMPT,
  answer: LooksGroupAnswer,
  ceiling: 24_000,
  // It looks at every design with high reasoning: a few minutes for a big brand.
  timeoutMs: 420_000,
  presets: {
    // Up to 240 small pictures and their notes, about 40,000 tokens in and 8,000 out with reasoning.
    terra: {
      model: 'gpt-6.1-terra',
      settings: { effort: 'high', tier: 'standard' },
      guess: { cost: 12_000_000n, seconds: 180 },
    },
  },
  fixedCharge: () => 0n,
}

/**
 * The group call of the brand `brand`'s `designs`, numbered from 1 in their order, each with its lead's stored
 * picture in `pictures`.
 */
export function groupCall(
  brand: string,
  designs: readonly GroupedDesign[],
  pictures: readonly string[],
  instructions: string,
): CallInput {
  return {
    kind: 'text',
    instructions,
    prompt: `Brand: ${brand}. ${designs.length} items.`,
    pictures: [...pictures],
    labels: designs.map((design, i) => `Item ${i + 1}: ${noteOf(design)}`),
    views: pictures.map(() => GROUP_VIEW),
    schema: answerSchema(LooksGroupAnswer),
  }
}

/**
 * The looks the answer finds among `count` designs, each with its examples and members by their numbers in the call,
 * those out of range left out; none for an output that isn't such an answer.
 */
export function groupedOf(output: CallOutput | undefined, count: number): GroupedLook[] {
  if (output?.kind !== 'text') return []
  const answer = LooksGroupAnswer.safeParse(output.json)
  if (!answer.success) return []
  const inRange = (n: number) => n >= 1 && n <= count
  return answer.data.styles.map((look) => ({
    ...look,
    examples: look.examples.filter(inRange),
    members: look.members.filter(inRange),
  }))
}

/**
 * How a design is made, in a line: an ad or a post, its picture's kind, its colours, its backdrop and layout, its
 * first five devices and selling parts, its headline, and how many times it was made and what varies.
 */
function noteOf(design: GroupedDesign): string {
  const read = design.fullRead
  const headline = read.texts.find((text) => text.role.toLowerCase().startsWith('head'))?.words ?? ''
  const devices = [...read.devices, ...read.ad_parts]
    .slice(0, 5)
    .map((piece) => piece.name)
    .join(', ')
  const note = [
    design.source === 'instagram' ? 'post' : 'ad',
    read.picture_kind,
    read.colour_scheme,
    `backdrop ${read.backdrop.slice(0, 60)}`,
    `layout ${read.layout.slice(0, 160)}`,
    `devices ${devices || 'none'}`,
    `headline ${JSON.stringify(headline.slice(0, 60))}`,
  ].join('; ')
  return design.versions > 1 ? `${note}; made ${design.versions} times (${design.varies.join(', ')})` : note
}
