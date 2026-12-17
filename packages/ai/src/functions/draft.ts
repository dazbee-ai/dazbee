// The draft: one ad drawn from a round plan's prompt, with the brief's pictures.
import { type AiSize, type CallInput, MAX_REFERENCES, type StoredRoundPlan } from '@dazbee/schema'

import { callSize, pictureLimits, shapeOf } from '../call-size.ts'
import { DRAFT_PROMPT, PICTURES_SENTENCE } from '../prompts/ads/draft.ts'
import type { AiFunctionDef } from './types.ts'

export const draft: AiFunctionDef = {
  kind: 'picture',
  // The prompt of a draft whose plan gave none; a planned draft is drawn from the plan's own prompt.
  prompt: DRAFT_PROMPT,
  presets: {
    // 14–28 s a draft; the dearest of 13 paid square drafts at medium, each with one brief picture
    // (`docs/research/ai-flow-image-models.md`, the runs of 26 Nov 2026).
    'gpt-image-medium': {
      model: 'gpt-image-2.5-sunburst',
      settings: { quality: 'medium' },
      guess: { cost: 3_050_000n, seconds: 28 },
    },
  },
}

/** What a draft is made from: the brief's words, its pictures, kit logo, optional picked product photo, and size. */
export interface DraftBrief {
  words: string
  pictures: string[]
  logoKey?: string | undefined
  productPhotoKey?: string | undefined
  size: AiSize
}

/**
 * The brief's own pictures, optional picked product photo (when `includeProduct` is true), and kit
 * logo, each once, as many as a call sends.
 */
export function briefPictures(brief: DraftBrief, includeProduct = true): string[] {
  return [
    ...new Set([
      ...(includeProduct && brief.productPhotoKey ? [brief.productPhotoKey] : []),
      ...brief.pictures,
      ...(brief.logoKey ? [brief.logoKey] : []),
    ]),
  ].slice(0, MAX_REFERENCES)
}

/**
 * `pictures`, or none when the kit logo is the only one: an edit call given a logo alone draws the
 * whole ad hazy, so such a draft is drawn from its prompt alone.
 */
export function withoutLogoAlone(pictures: string[], logoKey: string | undefined): string[] {
  return pictures.length === 1 && pictures[0] === logoKey ? [] : pictures
}

/**
 * Draft `n`'s picture call: the plan's prompt for it with the pictures sentence when the call
 * sends pictures, or `plain`, the draft preset's own prompt, filled in when the plan gave none;
 * the picked product photo is included only when `plan.ads[n].shows_product` is true, and the
 * logo is never sent on its own. A draft the two planners planned is sent the product photo alone,
 * when it shows the product, and no picture otherwise, as the brand kit lab drew it.
 */
export function draftCall(
  brief: DraftBrief,
  plan: StoredRoundPlan | null,
  n: number,
  model: string,
  plain: string,
): CallInput {
  const ad = plan?.ads[n]
  const showsProduct = ad?.shows_product ?? true
  const pictures = ad?.planner
    ? showsProduct && brief.productPhotoKey
      ? [brief.productPhotoKey]
      : []
    : withoutLogoAlone(briefPictures(brief, showsProduct), brief.logoKey)
  const planned = ad?.prompt.trim()
  const prompt = planned
    ? [planned, ...(pictures.length > 0 ? [PICTURES_SENTENCE] : [])].join('\n\n')
    : plain
        .replace('{shape}', () => shapeOf(brief.size))
        .replace('{brief}', () => brief.words)
        .replace('{pictures}', () => (pictures.length > 0 ? `- ${PICTURES_SENTENCE}\n` : ''))
  return { kind: 'picture', prompt, pictures, ...callSize(brief.size, pictureLimits(model)) }
}
