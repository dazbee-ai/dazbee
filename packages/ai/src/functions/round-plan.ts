// The round plan: four ads planned from a brief, the brand's facts and its pictures.
import { answerSchema, type CallInput, MAX_REFERENCES, type RoundInput, RoundPlanAnswer } from '@dazbee/schema'

import { brandText } from '../brand-text.ts'
import { shapeOf } from '../call-size.ts'
import { REFERENCE_AD, REFERENCE_KIND, REFERENCE_KIND_UNKNOWN } from '../prompts/ads/reference.ts'
import { LIKED_DRAFT, ROUND_DIRECTOR } from '../prompts/ads/round-director.ts'
import { briefPictures } from './draft.ts'
import type { AiFunctionDef } from './types.ts'

export const roundPlan: AiFunctionDef = {
  kind: 'text',
  answer: RoundPlanAnswer,
  // The planner reasons before writing four detailed prompts, past the 60 s a text call usually gets.
  timeoutMs: 240_000,
  presets: {
    // Brand-first creative director (Spec B, #485): single pipeline on gpt-6.1-terra.
    'brand-terra': {
      model: 'gpt-6.1-terra',
      settings: { effort: 'low', tier: 'standard' },
      prompt: ROUND_DIRECTOR,
      ceiling: 24_000,
      guess: { cost: 1_540_000n, seconds: 33 },
    },
  },
}

/** What the planner sees first: a reference ad with the kind read from it, or the draft the person liked. */
export type Lead = { kind: 'reference'; key: string; adKind: string | null } | { kind: 'liked'; key: string }

/**
 * The round plan's call: its preset's director as instructions, which every call of the preset starts with alike,
 * and a message with the canvas, the brand's facts and what each attached picture is, then the reference or
 * liked-draft words, and the brief's words last. The lead picture comes first, then the brief's pictures and the kit
 * logo.
 */
export function planCall(input: RoundInput, lead: Lead | null, director: string): CallInput {
  const own = briefPictures({ ...input, productPhotoKey: input.product?.photoKey }, true)
  const pictures = [...(lead ? [lead.key] : []), ...own].slice(0, MAX_REFERENCES)
  const parts = [
    `The canvas: ${shapeOf(input.size)}, ${input.size.width} × ${input.size.height} px.`,
    brandText(input.brand, input.profile ?? null),
    input.product ? productNote(input.product) : '',
    input.projectBrief ? `Project brief:\n${input.projectBrief}` : '',
    input.idea ? `Creative angle for all four ads:\n${input.idea}` : '',
    picturesNote(lead, Boolean(input.product?.photoKey), input.pictures.length, Boolean(input.logoKey)),
    lead ? leadWords(lead) : '',
    `What the advertiser asks for:\n${input.words}`,
  ]
  return {
    kind: 'text',
    instructions: director,
    prompt: parts.filter(Boolean).join('\n\n'),
    pictures,
    schema: answerSchema(RoundPlanAnswer),
  }
}

/** Picked product facts as the planner reads them. */
function productNote(product: NonNullable<RoundInput['product']>): string {
  const lines = product.facts.length > 0 ? product.facts.map((line) => `- ${line}`) : [`- Product: ${product.name}`]
  return `Picked product from the brand's feed:\n${lines.join('\n')}`
}

/** What each attached picture is, in order; nothing when there are none. */
function picturesNote(lead: Lead | null, hasProductPhoto: boolean, own: number, logo: boolean): string {
  const which = [
    lead?.kind === 'reference' && 'the reference ad',
    lead?.kind === 'liked' && 'the draft the advertiser liked',
    hasProductPhoto && "the picked product's real photo",
    own === 1 && "the advertiser's own picture",
    own > 1 && `${own} of the advertiser's own pictures`,
    logo && "the brand's logo",
  ].filter(Boolean)
  return which.length > 0 ? `The attached pictures, in order: ${which.join(', then ')}.` : ''
}

/** The words the planner is told for its lead picture. */
function leadWords(lead: Lead): string {
  if (lead.kind === 'liked') return LIKED_DRAFT
  const kind = lead.adKind ? REFERENCE_KIND.replace('{kind}', () => lead.adKind ?? '') : REFERENCE_KIND_UNKNOWN
  return REFERENCE_AD.replace('{kind}', () => kind)
}
