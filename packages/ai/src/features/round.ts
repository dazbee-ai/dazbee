// Rounds, more like this and try again: the round plan (after reading a reference, when one is given), then four
// drafts side by side from the plan's prompts, each with the brief's pictures; or one draft again from the brief's
// stored plan. A round for a brand whose kit has looks is planned by the strict and the free planner instead
// (`round-planners.ts`). The plan is kept on the brief, for Try again.
import { and, eq } from 'drizzle-orm'

import { aiBriefs, type Db, type Tx } from '@dazbee/db'
import {
  briefTitle,
  type CallOutput,
  type MoreLikeThisInput,
  parseStoredRoundPlan,
  ROUND_DRAFTS,
  type RoundInput,
  RoundPlanAnswer,
  type StoredRoundPlan,
  type TryAgainInput,
} from '@dazbee/schema'

import { type DraftBrief, draftCall } from '../functions/draft.ts'
import { readKind, referenceReadCall } from '../functions/reference-read.ts'
import { type Lead, planCall } from '../functions/round-plan.ts'
import { plannerLooks } from './planner-looks.ts'
import { ROUND_CALL } from './round-calls.ts'
import {
  briefOf,
  PLAN_CALLS,
  plannersPlan,
  plannerStages,
  REFERENCE_FULL_READ,
  type RoundLooks,
  strictAdsOf,
} from './round-planners.ts'
import type { AiFeatureDef, FeatureCall, FeatureRun } from './types.ts'

/** A brief as a try-again draws from it: what a draft is made from, and its stored plan. */
type StoredBrief = DraftBrief & { plan: StoredRoundPlan | null }

/** A call of a round or more like this. */
type RoundCall = FeatureCall<RoundInput | MoreLikeThisInput, RoundLooks>

/** The reference read on the brief's reference ad. */
const REFERENCE_READ: RoundCall = {
  index: ROUND_CALL.referenceRead,
  fn: 'reference-read',
  build: ({ input, prompt }) => (input.referenceKey ? referenceReadCall(input.referenceKey, prompt) : null),
}

/** The round plan, with what the planner sees first; not made for a round the kit's looks plan. */
const PLAN: RoundCall = {
  index: ROUND_CALL.plan,
  fn: 'round-plan',
  standsOn: true,
  build: ({ input, loaded, answers, prompt }) => (loaded ? null : planCall(input, leadOf(input, answers), prompt)),
}

/**
 * A round: a reference read when the brief has a reference ad, the plan, which the job stands on and which is kept
 * on the brief, then four drafts. For a brand whose kit has looks: the reference ad's reads, when the brief has one,
 * then the two planners' calls, the strict drafts drawn beside the free pictures, then the free drafts, the plan kept
 * on the brief as each stage's paragraphs come. When the kit gives no look to plan from by the time the round runs,
 * the round plan is made in the planners' place, and the drafts are drawn from it.
 */
export const round: AiFeatureDef<RoundInput | MoreLikeThisInput, RoundLooks> = {
  shape: (input) => ({
    count: ROUND_DRAFTS,
    reference: Boolean(input.referenceKey),
    looks: Boolean(input.looks),
    strictAds: strictAdsOf(input.strictAds, Boolean(input.referenceKey)),
  }),
  stages: (shape) => {
    const drafts = Array.from({ length: ROUND_DRAFTS }, (_, n) => roundDraft(n))
    if (!shape.looks) return [shape.reference ? [REFERENCE_READ] : [], [PLAN], drafts]
    const strict = shape.strictAds ?? strictAdsOf(undefined, shape.reference)
    const [idea = [], ...pictures] = plannerStages(strict)
    const last = pictures.pop() ?? []
    const planned = [[PLAN, ...idea], ...pictures, [...last, ...drafts.slice(0, strict)], drafts.slice(strict)].filter(
      (stage) => stage.length > 0,
    )
    return shape.reference ? [[REFERENCE_READ, REFERENCE_FULL_READ], ...planned] : planned
  },
  async load(on, input) {
    const kit = input.looks ? await plannerLooks(on, input.brandId) : null
    return { loaded: kit && kit.looks.length > 0 ? kit : null }
  },
  name: (_on, input) => briefTitle(input.words),
  async kept(on, input, index, output) {
    if (index !== ROUND_CALL.plan) return
    await keepPlan(on, input.briefId, planIn(output))
  },
  async staged(on, input, calls, { loaded, answers }) {
    if (!loaded || !calls.some((call) => PLAN_CALLS.has(call))) return
    const brief = briefOf(input, answers)
    const strict = strictAdsOf(input.strictAds, Boolean(input.referenceKey))
    await keepPlan(on, input.briefId, plannersPlan(answers, loaded, brief, strict), brief.photo)
  },
}

/**
 * More like this: a round whose planner sees the liked draft first, in place of any reference ad, so no reference
 * read is held, waited for or made; it keeps the round plan of old, whatever the brand's kit holds.
 */
export const moreLikeThis: AiFeatureDef<MoreLikeThisInput, RoundLooks> = {
  ...round,
  shape: (input) => ({ ...round.shape(input), reference: false, looks: false }),
  stages: (shape) => round.stages({ ...shape, reference: false, looks: false }),
  load: async () => ({ loaded: null }),
}

/** Try again: draft `draft` of the brief again from its stored plan, or the plain prompt when it has none. */
export const tryAgain: AiFeatureDef<TryAgainInput, StoredBrief> = {
  shape: () => ({ count: 1, reference: false }),
  stages: () => [
    [
      {
        index: 0,
        fn: 'draft',
        build: ({ input, loaded, model, prompt }) => draftCall(loaded, loaded.plan, input.draft, model, prompt),
      },
    ],
  ],
  async check(db, workspace, input) {
    if (!(await storedBrief(db, workspace, input.briefId))) throw new Error(`no brief ${input.briefId}`)
  },
  async load(on: FeatureRun, input) {
    const brief = await storedBrief(on.db, on.workspace, input.briefId)
    return brief ? { loaded: brief } : { end: { state: 'failed', error: 'the brief is gone' } }
  },
  name: (_on, _input, brief) => briefTitle(brief.words),
}

/**
 * Draft `n` of a round, from the plan the round's planner calls made: the two planners' when it loaded looks, with the
 * product photo they planned for, which may be a reference that isn't an ad.
 */
function roundDraft(n: number): RoundCall {
  return {
    index: ROUND_CALL.draft(n),
    fn: 'draft',
    build: ({ input, loaded, answers, model, prompt }) => {
      if (!loaded)
        return draftCall({ ...input, productPhotoKey: input.product?.photoKey }, planOf(answers), n, model, prompt)
      const brief = briefOf(input, answers)
      return draftCall(
        { ...input, productPhotoKey: brief.photo ?? undefined },
        plannersPlan(answers, loaded, brief, strictAdsOf(input.strictAds, Boolean(input.referenceKey))),
        n,
        model,
        prompt,
      )
    },
  }
}

/** What the planner sees first: the liked draft, or the reference ad with the kind read from it, or nothing. */
function leadOf(input: RoundInput | MoreLikeThisInput, answers: ReadonlyMap<number, CallOutput>): Lead | null {
  if ('likedKey' in input) return { kind: 'liked', key: input.likedKey }
  if (!input.referenceKey) return null
  return {
    kind: 'reference',
    key: input.referenceKey,
    adKind: readKind(answers.get(ROUND_CALL.referenceRead) ?? null),
  }
}

/**
 * Keeps `plan` on the workspace's brief `brief`, for Try again, with the product photo `photo` its drafts are drawn
 * with when the plan was made for one, which may be a reference that isn't an ad.
 */
async function keepPlan(
  on: FeatureRun,
  brief: string,
  plan: StoredRoundPlan | null,
  photo?: string | null,
): Promise<void> {
  await on.db
    .update(aiBriefs)
    .set({ plan, ...(photo === undefined ? {} : { productPhotoKey: photo }) })
    .where(and(eq(aiBriefs.id, brief), eq(aiBriefs.workspaceId, on.workspace)))
}

/** The round plan among `answers`, or null when the plan gave none that can be read. */
function planOf(answers: ReadonlyMap<number, CallOutput>): RoundPlanAnswer | null {
  const output = answers.get(ROUND_CALL.plan)
  return output ? planIn(output) : null
}

/** The round plan a plan call's output holds, or null when it can't be read. */
function planIn(output: CallOutput): RoundPlanAnswer | null {
  const plan = output.kind === 'text' ? RoundPlanAnswer.safeParse(output.json) : null
  return plan?.success ? plan.data : null
}

/** The workspace's brief `id` as a draft is made from it, with its stored plan; null when it has none. */
async function storedBrief(db: Db | Tx, workspace: string, id: string): Promise<StoredBrief | null> {
  const [row] = await db
    .select()
    .from(aiBriefs)
    .where(and(eq(aiBriefs.id, id), eq(aiBriefs.workspaceId, workspace)))
  if (!row) return null
  return {
    words: row.words,
    pictures: row.pictureKeys,
    logoKey: row.logoKey ?? undefined,
    productPhotoKey: row.productPhotoKey ?? undefined,
    size: { width: row.width, height: row.height },
    plan: parseStoredRoundPlan(row.plan),
  }
}
