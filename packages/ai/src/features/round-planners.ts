// A round of the two planners, for a brand whose kit has looks: the strict idea call plans the round's first drafts
// on the brand's own designs, as many as the round asks for, none by default; the free idea call makes the rest fresh
// in its looks, told the strict ones; and one picture call a draft writes the paragraph it is drawn from. With a
// reference ad the advertiser attached, the strict ads, two by default, are built on it, read in full first. The four
// ads are kept on the brief as one round plan, for Try again.
import { type CallOutput, ROUND_DRAFTS, type RoundInput, type StoredRoundPlan } from '@dazbee/schema'

import { referenceFullReadCall, referenceFullReadOf } from '../functions/full-read.ts'
import { lookNamed, paragraphOf, type PlannerBrief } from '../functions/planner-calls.ts'
import { readIsAd } from '../functions/reference-read.ts'
import { type FreeAd, freeIdeaCall, freeIdeaOf, freePictureCall } from '../functions/round-free.ts'
import {
  blueprintOf,
  REFERENCE_BLUEPRINT,
  type StrictAd,
  strictIdeaCall,
  strictIdeaOf,
  strictPictureCall,
} from '../functions/round-strict.ts'
import type { PlannerLooks } from './planner-looks.ts'
import { PLANNER_CALL, ROUND_CALL } from './round-calls.ts'
import type { FeatureCall } from './types.ts'

/** What a round of the two planners loads: the brand kit's looks as the planners read them, or none. */
export type RoundLooks = PlannerLooks | null

type PlannerCall = FeatureCall<RoundInput, RoundLooks>

/**
 * The full read of the reference ad the advertiser attached, beside the reference read, when the kit has looks. It is
 * free to the workspace, as every full read is, so it is held at nothing.
 */
export const REFERENCE_FULL_READ: PlannerCall = {
  index: PLANNER_CALL.referenceFullRead,
  fn: 'full-read',
  held: () => ({ kind: 'text', instructions: '', prompt: '', pictures: [] }),
  build: ({ input, loaded, prompt }) =>
    loaded && input.referenceKey ? referenceFullReadCall(input.brand.name, input.referenceKey, prompt) : null,
}

/** How many of a round's ads the strict planner builds: as the round asks, else two on a reference ad, else none. */
export function strictAdsOf(strictAds: number | undefined, reference: boolean): number {
  return strictAds ?? (reference ? 2 : 0)
}

/** How many of `input`'s ads the strict planner builds. */
function strictOf(input: RoundInput): number {
  return strictAdsOf(input.strictAds, Boolean(input.referenceKey))
}

/** The strict idea call, which the round stands on. */
const STRICT_IDEA: PlannerCall = {
  index: PLANNER_CALL.strictIdea,
  fn: 'round-strict-idea',
  standsOn: true,
  build: ({ input, loaded, answers, prompt }) =>
    loaded ? strictIdeaCall(loaded, briefOf(input, answers), prompt, strictOf(input)) : null,
}

/** Strict draft `n`'s picture call. */
function strictPicture(n: number): PlannerCall {
  return {
    index: PLANNER_CALL.strictPicture(n),
    fn: 'round-strict-picture',
    build: ({ input, loaded, answers, prompt }) => {
      const ad = strictIdeaOf(answers.get(PLANNER_CALL.strictIdea))?.ads[n]
      return loaded && ad ? strictPictureCall(loaded, briefOf(input, answers), ad, prompt) : null
    },
  }
}

/** The free idea call, told the strict ads; the round stands on it when it has none. */
function freeIdea(standsOn: boolean): PlannerCall {
  return {
    index: PLANNER_CALL.freeIdea,
    fn: 'round-free-idea',
    standsOn,
    build: ({ input, loaded, answers, prompt }) => {
      if (!loaded) return null
      const strict = strictOf(input)
      const told = strict > 0 ? strictIdeaOf(answers.get(PLANNER_CALL.strictIdea)) : null
      const shown = told ? { ...told, ads: told.ads.slice(0, strict) } : null
      return freeIdeaCall(loaded, briefOf(input, answers), shown, prompt, ROUND_DRAFTS - strict)
    },
  }
}

/** Free draft `n`'s picture call. */
function freePicture(n: number): PlannerCall {
  return {
    index: PLANNER_CALL.freePicture(n),
    fn: 'round-free-picture',
    build: ({ input, loaded, answers, prompt }) => {
      const ad = freeIdeaOf(answers.get(PLANNER_CALL.freeIdea))?.ads[n]
      return loaded && ad ? freePictureCall(loaded, briefOf(input, answers), ad, prompt) : null
    },
  }
}

/**
 * The planner calls of a round of the two planners whose strict planner builds `strict` of its ads, by stage: the
 * strict idea; the strict pictures beside the free idea; then the free pictures. With no strict ad: the free idea,
 * which the round then stands on, then the free pictures.
 */
export function plannerStages(strict: number): PlannerCall[][] {
  const range = (length: number) => Array.from({ length }, (_, n) => n)
  const freePictures = range(ROUND_DRAFTS - strict).map(freePicture)
  if (strict === 0) return [[freeIdea(true)], freePictures]
  return [[STRICT_IDEA], [...range(strict).map(strictPicture), freeIdea(false)], freePictures]
}

/** The planner calls' places whose answers change the round plan kept on the brief: every picture call's. */
export const PLAN_CALLS: ReadonlySet<number> = new Set(
  Array.from({ length: ROUND_DRAFTS }, (_, n) => [PLANNER_CALL.strictPicture(n), PLANNER_CALL.freePicture(n)]).flat(),
)

/**
 * What the two planners plan the round's input for, with the round's `answers` so far: the person's words as the
 * brief, the project brief and the idea picked from Ideas beside them, the picked product, the advertiser's own
 * pictures, the voice they wrote in their kit, and their reference ad with its full read. A reference the reference
 * read finds isn't an ad is the product photo when no picked product has one, and one of their own pictures when one
 * does; one whose reference read failed is taken as the ad the person attached it as, and one whose full read failed
 * is left out.
 */
export function briefOf(input: RoundInput, answers: ReadonlyMap<number, CallOutput>): PlannerBrief {
  const key = input.referenceKey ?? null
  const notAd = key !== null && readIsAd(answers.get(ROUND_CALL.referenceRead)) === false
  const read = key && !notAd ? referenceFullReadOf(answers.get(PLANNER_CALL.referenceFullRead)) : null
  const productPhoto = input.product?.photoKey ?? null
  const photo = productPhoto ?? (notAd ? key : null)
  return {
    brand: input.brand.name,
    words: input.words,
    facts: input.product ? [`Name: ${input.product.name}`, ...input.product.facts] : [],
    photo,
    size: input.size,
    projectBrief: input.projectBrief ?? null,
    idea: input.idea ?? null,
    pictures: notAd && key && photo !== key ? [...input.pictures, key] : input.pictures,
    voice: input.brand.voice,
    reference: key && read ? { key, read } : null,
  }
}

/**
 * The round plan the two planners' `answers` make for `brief`, when the strict planner builds `strictAds` of its ads,
 * in the shape a brief keeps: the round's idea, then the strict ads and the free ones, each with its planner, look and
 * blueprint (the reference ad's for the strict ads when the brief has one), and the paragraph it is drawn from, empty
 * for a draft whose picture call gave none; null before the idea call the round stands on answered.
 */
export function plannersPlan(
  answers: ReadonlyMap<number, CallOutput>,
  kit: RoundLooks,
  brief: PlannerBrief,
  strictAds: number,
): StoredRoundPlan | null {
  const strict = strictAds > 0 ? strictIdeaOf(answers.get(PLANNER_CALL.strictIdea)) : null
  const free = freeIdeaOf(answers.get(PLANNER_CALL.freeIdea))
  const idea = strictAds > 0 ? strict?.idea : free?.idea
  if (idea === undefined) return null
  const onReference = brief.reference !== null
  const strictAd = (n: number) => {
    const ad: StrictAd | undefined = strict?.ads[n]
    const paragraph = paragraphOf(answers.get(PLANNER_CALL.strictPicture(n)))
    const blueprint = ad && kit && !onReference ? blueprintOf(kit, ad.blueprint) : null
    const look = ad && kit && onReference ? lookNamed(kit, ad.style) : null
    return {
      // A stored plan's ad always names its kind: the lab's plan named a strict ad's kind by its blueprint's layout.
      kind: blueprint?.layout.name || ad?.kind || 'strict',
      shows_product: ad?.shows_product ?? false,
      idea: ad?.angle ?? '',
      arrangement: ad?.why ?? '',
      picture: ad?.texts.map((text) => text.words).join(' / ') ?? '',
      prompt: paragraph ?? '',
      planner: 'strict' as const,
      look: blueprint?.look.name ?? look?.name ?? ad?.style ?? '',
      ...(blueprint ? { blueprint: blueprint.id } : onReference ? { blueprint: REFERENCE_BLUEPRINT } : {}),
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
    brand: idea,
    ads: [
      ...Array.from({ length: strictAds }, (_, n) => strictAd(n)),
      ...Array.from({ length: ROUND_DRAFTS - strictAds }, (_, n) => freeAd(n)),
    ],
  }
}
