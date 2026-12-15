// The `ideas` AI function (Spec B #485/#490): writes 6 distinct ad angles in one fast metered
// text call from brand facts, profile, optional project brief, optional picked product, and user words.
import {
  answerSchema,
  type BrandFacts,
  type BrandProfile,
  type CallInput,
  type IdeaAngle,
  IdeasAnswer,
  type RoundProduct,
} from '@dazbee/schema'

import { brandText } from '../brand-text.ts'
import { IDEAS_PROMPT } from '../prompts/ads/ideas.ts'
import type { AiFunctionDef } from './types.ts'

/** Everything the `ideas` AI function reads to generate ad angles. */
export interface IdeasInput {
  request?: string | undefined
  brand: BrandFacts
  profile?: BrandProfile | null | undefined
  projectBrief?: string | null | undefined
  product?: RoundProduct | undefined
}

export const ideas: AiFunctionDef = {
  kind: 'text',
  answer: IdeasAnswer,
  prompt: IDEAS_PROMPT,
  ceiling: 4000,
  presets: {
    luna: {
      model: 'gpt-6-luna',
      settings: { effort: 'low', tier: 'fast' },
      guess: { cost: 250_000n, seconds: 8 },
    },
  },
}

/** Builds the metered text call for `ideas`. Never attaches project brief files. */
export function ideasCall(input: IdeasInput, instructions: string = IDEAS_PROMPT): CallInput {
  const parts = [
    brandText(input.brand, input.profile ?? null),
    input.product ? formatProduct(input.product) : '',
    input.projectBrief?.trim() ? `Project brief:\n${input.projectBrief.trim()}` : '',
    input.request?.trim()
      ? `What the advertiser asks for:\n${input.request.trim()}`
      : 'Write 6 ad angles directly from the brand profile and project brief above.',
  ]
  return {
    kind: 'text',
    instructions,
    prompt: parts.filter(Boolean).join('\n\n'),
    pictures: [],
    schema: answerSchema(IdeasAnswer),
  }
}

/** Formats one structured `IdeaAngle` as plain text for `RoundInput.idea` or a board sticky note. */
export function formatIdeaAngle(angle: IdeaAngle): string {
  const lines = [
    angle.title.trim(),
    angle.audience.trim() ? `For: ${angle.audience.trim()}` : '',
    angle.pain.trim() ? `Pain: ${angle.pain.trim()}` : '',
    angle.hook.trim() ? `Hook: ${angle.hook.trim()}` : '',
    angle.offer.trim() ? `Offer: ${angle.offer.trim()}` : '',
  ].filter(Boolean)
  return lines.join('\n').slice(0, 2000)
}

function formatProduct(product: RoundProduct): string {
  const lines = product.facts.length > 0 ? product.facts.map((line) => `- ${line}`) : [`- Product: ${product.name}`]
  return `Picked product from the brand's feed:\n${lines.join('\n')}`
}
