// A round of the two planners, for a brand whose kit has looks: the strict idea call plans drafts 1 and 2 on the
// brand's own designs, the free idea call drafts 3 and 4 fresh in its looks, told the strict two, and one picture call
// a draft writes the paragraph it is drawn from. The four ads are kept on the brief as one round plan, for Try again.
import type { CallOutput, RoundInput, StoredRoundPlan } from '@dazbee/schema'

import { paragraphOf, type PlannerBrief } from '../functions/planner-calls.ts'
import { type FreeAd, freeIdeaCall, freeIdeaOf, freePictureCall, lookNamed } from '../functions/round-free.ts'
import {
  blueprintOf,
  STRICT_ADS,
  type StrictAd,
  strictIdeaCall,
  strictIdeaOf,
  strictPictureCall,
} from '../functions/round-strict.ts'
import type { PlannerLooks } from './planner-looks.ts'
import type { FeatureCall } from './types.ts'

/** What a round of the two planners loads: the brand kit's looks as the planners read them, or none. */
export type RoundLooks = PlannerLooks | null

type PlannerCall = FeatureCall<RoundInput, RoundLooks>

/** Each planner call's place in a round of the two planners, after the round's own calls. */
export const PLANNER_CALL = {
  strictIdea: 6,
  strictPicture: (n: number) => 7 + n,
  freeIdea: 9,
  freePicture: (n: number) => 10 + n,
} as const

/** The strict idea call, which the round stands on. */
const STRICT_IDEA: PlannerCall = {
  index: PLANNER_CALL.strictIdea,
  fn: 'round-strict-idea',
  standsOn: true,
  build: ({ input, loaded, prompt }) => (loaded ? strictIdeaCall(loaded, briefOf(input), prompt) : null),
}

/** Strict draft `n`'s picture call. */
function strictPicture(n: number): PlannerCall {
  return {
    index: PLANNER_CALL.strictPicture(n),
    fn: 'round-strict-picture',
    build: ({ input, loaded, answers, prompt }) => {
      const ad = strictIdeaOf(answers.get(PLANNER_CALL.strictIdea))?.ads[n]
      return loaded && ad ? strictPictureCall(loaded, briefOf(input), ad, prompt) : null
    },
  }
}

/** The free idea call, told the strict two. */
const FREE_IDEA: PlannerCall = {
  index: PLANNER_CALL.freeIdea,
  fn: 'round-free-idea',
  build: ({ input, loaded, answers, prompt }) =>
    loaded ? freeIdeaCall(loaded, briefOf(input), strictIdeaOf(answers.get(PLANNER_CALL.strictIdea)), prompt) : null,
}

/** Free draft `n`'s picture call. */
function freePicture(n: number): PlannerCall {
  return {
    index: PLANNER_CALL.freePicture(n),
    fn: 'round-free-picture',
    build: ({ input, loaded, answers, prompt }) => {
      const ad = freeIdeaOf(answers.get(PLANNER_CALL.freeIdea))?.ads[n]
      return loaded && ad ? freePictureCall(loaded, briefOf(input), ad, prompt) : null
    },
  }
}

/**
 * The planner calls of a round of the two planners, by stage: the strict idea; the strict pictures beside the free
 * idea; then the free pictures, which the round's first two drafts are drawn beside.
 */
export const PLANNER_STAGES: readonly (readonly PlannerCall[])[] = [
  [STRICT_IDEA],
  [strictPicture(0), strictPicture(1), FREE_IDEA],
  [freePicture(0), freePicture(1)],
]

/** The planner calls' places whose answers change the round plan kept on the brief. */
export const PLAN_CALLS: ReadonlySet<number> = new Set([
  PLANNER_CALL.strictPicture(0),
  PLANNER_CALL.strictPicture(1),
  PLANNER_CALL.freePicture(0),
  PLANNER_CALL.freePicture(1),
])

/**
 * What the two planners plan the round's input for: the person's words as the brief, the project brief and the idea
 * picked from Ideas beside them, the picked product, the advertiser's own pictures and the voice they wrote in their
 * kit.
 */
export function briefOf(input: RoundInput): PlannerBrief {
  return {
    brand: input.brand.name,
    words: input.words,
    facts: input.product ? [`Name: ${input.product.name}`, ...input.product.facts] : [],
    photo: input.product?.photoKey ?? null,
    size: input.size,
    projectBrief: input.projectBrief ?? null,
    idea: input.idea ?? null,
    pictures: input.pictures,
    voice: input.brand.voice,
  }
}

/**
 * The round plan the two planners' `answers` make, in the shape a brief keeps: the round's idea, then the strict two
 * and the free two, each with its planner, look and blueprint, and the paragraph it is drawn from, empty for a draft
 * whose picture call gave none; null before the strict idea call answered.
 */
export function plannersPlan(answers: ReadonlyMap<number, CallOutput>, kit: RoundLooks): StoredRoundPlan | null {
  const strict = strictIdeaOf(answers.get(PLANNER_CALL.strictIdea))
  if (!strict) return null
  const free = freeIdeaOf(answers.get(PLANNER_CALL.freeIdea))
  const strictAd = (n: number) => {
    const ad: StrictAd | undefined = strict.ads[n]
    const paragraph = paragraphOf(answers.get(PLANNER_CALL.strictPicture(n)))
    const blueprint = ad && kit ? blueprintOf(kit, ad.blueprint) : null
    return {
      // A stored plan's ad always names its kind: the lab's plan named a strict ad's kind by its blueprint's layout.
      kind: blueprint?.layout.name || ad?.kind || 'strict',
      shows_product: ad?.shows_product ?? false,
      idea: ad?.angle ?? '',
      arrangement: ad?.why ?? '',
      picture: ad?.texts.map((text) => text.words).join(' / ') ?? '',
      prompt: paragraph ?? '',
      planner: 'strict' as const,
      look: blueprint?.look.name ?? ad?.style ?? '',
      ...(blueprint ? { blueprint: blueprint.id } : {}),
    }
  }
  const freeAd = (n: number) => {
    const ad: FreeAd | undefined = free?.ads[n]
    const look = ad && kit ? lookNamed(kit, ad.style) : null
    return {
      kind: 'free',
      shows_product: ad?.shows_product ?? false,
      idea: ad?.angle ?? '',
      arrangement: ad?.direction ?? '',
      picture: ad?.texts.map((text) => text.words).join(' / ') ?? '',
      prompt: paragraphOf(answers.get(PLANNER_CALL.freePicture(n))) ?? '',
      planner: 'free' as const,
      look: look?.name ?? ad?.style ?? '',
    }
  }
  return {
    brand: strict.idea,
    ads: [
      ...Array.from({ length: STRICT_ADS }, (_, n) => strictAd(n)),
      ...Array.from({ length: STRICT_ADS }, (_, n) => freeAd(n)),
    ],
  }
}
