// The full read: up to three of a brand's own creatives a call, each read in detail from up to three of its pictures
// (a carousel's slides or a dynamic ad's variants) at 1024 px in high detail, as the brand kit lab read them: its
// texts, colours, layout, devices, product and imagery. It is free to the workspace: the call log keeps what it
// really cost.
import { answerSchema, type CallInput, type CallOutput, FullRead, FullReadAnswer } from '@dazbee/schema'

import { FULL_READ_PROMPT } from '../prompts/brand/full-read.ts'
import { isCarousel, notesOf } from './screen.ts'
import type { AiFunctionDef, CollectedItem } from './types.ts'

/** How many items one full read call reads. */
export const ITEMS_A_READ = 3

/** How many of an item's pictures the full read is sent. */
export const PICTURES_AN_ITEM = 3

/** The side and detail each read picture is sent at. */
const READ_VIEW = { side: 1024, detail: 'high' } as const

/** The most characters of an item's caption the full read is told. */
const CAPTION = 300

export const fullRead: AiFunctionDef = {
  kind: 'text',
  prompt: FULL_READ_PROMPT,
  answer: FullReadAnswer,
  ceiling: 12_000,
  presets: {
    // Up to nine pictures at 1024 px in high detail and about 2,500 tokens out a call of three items.
    luna: {
      model: 'gpt-6-luna',
      settings: { effort: 'low', tier: 'standard' },
      guess: { cost: 400_000n, seconds: 45 },
    },
  },
  fixedCharge: () => 0n,
}

/**
 * The full read of `items` of the brand `brand`, numbered from 1 in their order; `pictures` holds each item's stored
 * pictures, its first and up to two more.
 */
export function fullReadCall(
  brand: string,
  items: readonly CollectedItem[],
  pictures: readonly (readonly string[])[],
  instructions: string,
): CallInput {
  const sent = items.flatMap((item, i) =>
    (pictures[i] ?? []).slice(0, PICTURES_AN_ITEM).map((key, j) => ({
      key,
      label:
        j === 0
          ? `Item ${i + 1}. Notes: ${notesOf(item)}. Caption: ${JSON.stringify(item.caption.slice(0, CAPTION))}`
          : `Item ${i + 1}, ${isCarousel(item) ? 'slide' : 'variant'} ${j + 1}`,
    })),
  )
  return {
    kind: 'text',
    instructions,
    prompt: `Brand: ${brand}. ${items.length} items.`,
    pictures: sent.map(({ key }) => key),
    labels: sent.map(({ label }) => label),
    views: sent.map(() => READ_VIEW),
    schema: answerSchema(FullReadAnswer),
  }
}

/**
 * The full read of the reference ad the advertiser attached to a brief, stored at `key`, for the brand `brand`: one
 * item, told it may be another brand's ad.
 */
export function referenceFullReadCall(brand: string, key: string, instructions: string): CallInput {
  return {
    kind: 'text',
    instructions,
    prompt: `Brand: ${brand}. 1 item.`,
    pictures: [key],
    labels: ['Item 1. Notes: a reference ad the advertiser attached, which may be another brand\'s. Caption: ""'],
    views: [READ_VIEW],
    schema: answerSchema(FullReadAnswer),
  }
}

/** The full read of the reference ad, or null when the call gave none that can be read. */
export function referenceFullReadOf(output: CallOutput | undefined): FullRead | null {
  if (output?.kind !== 'text') return null
  const answer = FullReadAnswer.safeParse(output.json)
  const item = answer.success ? answer.data.items.find((each) => each.n === 1) : undefined
  // The stored read's parts, without the item's number.
  return item ? FullRead.parse(item) : null
}

/** What the full read's answer tells of each of `items`, by its place in them; none for an output that isn't such an answer. */
export function fullReadsOf<T extends CollectedItem>(
  output: CallOutput | undefined,
  items: readonly T[],
): Map<T, FullRead> {
  if (output?.kind !== 'text') return new Map()
  const answer = FullReadAnswer.safeParse(output.json)
  if (!answer.success) return new Map()
  return new Map(
    answer.data.items.flatMap(({ n, ...read }) => {
      const item = items[n - 1]
      return item ? [[item, read] as const] : []
    }),
  )
}
