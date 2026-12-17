// A brand scan's looks, as the brand kit lab built them (`docs/spike/brand-kit-lab/kit.py`, steps 4 to 6): the
// designs its read past ads make, grouped into the looks the brand uses, each design sorted into one of them, and each
// look kept given its card, ready for the kit's write (`brand-kit-looks.ts`).
import { and, eq, inArray } from 'drizzle-orm'

import { newId, pastAds } from '@dazbee/db'
import {
  BRAND_SCAN_CALL,
  type CallInput,
  type CallOutput,
  type FullRead,
  FullRead as FullReadSchema,
  type GroupedLook,
  type Look,
  LOOK_CARD_CALL_INDEXES,
  LOOKS_ASSIGN_CALL_INDEXES,
  MAX_LOOKS,
  type PastAdSource,
} from '@dazbee/schema'

import { familiesCall, familiesOf, type FamilyCreative } from '../functions/design-families.ts'
import {
  CARD_CAROUSELS,
  CARD_PICTURES,
  cardCall,
  type CardDesign,
  cardOf,
  MORE_SLIDES,
  MORE_VERSIONS,
} from '../functions/look-card.ts'
import { assignCall, DESIGNS_AN_ASSIGN, EXAMPLES_A_LOOK, placedOf } from '../functions/looks-assign.ts'
import { groupCall, groupedOf } from '../functions/looks-group.ts'
import { type Design, designsOf, type KeptLook, keptLooks, MIN_DESIGNS } from './brand-looks.ts'
import type { PlacedDesign, PlannedDesign, ScanPlan } from './brand-scan-plan.ts'
import { drawGrids } from './look-grids.ts'
import { storedPictures, temporaryPictures } from './past-ads.ts'
import type { FeatureCall, FeatureRun } from './types.ts'

/**
 * A past ad a look is made of: its id, where it ran, its days running, its full read, its stored picture, its notes and,
 * for a carousel, the addresses of its next slides.
 */
export interface LookPastAd {
  pastAdId: string
  source: PastAdSource
  daysRunning: number | null
  fullRead: FullRead
  pictureKey: string
  notes: string
  slides: string[]
}

/** A look a scan kept, with the id it is stored by. */
export type ScannedLook = KeptLook<LookPastAd> & { id: string }

/** A look a build kept: as the scan worked it out, and as the kit stores it, its sheet not yet drawn. */
export interface BuiltLook {
  look: ScannedLook
  stored: Look
}

/**
 * What a scan works its looks out from, as it goes: every design its read past ads make, by its versions, its lead
 * first, for the kit's write to name each repeat's lead; the designs whose leads were read in full, in the order the
 * group call numbers them; the looks the group call found; whether the scan's plan already says which look each design is in, as
 * a retried scan's does; the looks kept once each design was sorted into one, and the designs
 * each one's card call is shown; the looks as the kit stores them, once their cards are written; and whether they were
 * worked out, which they aren't when the group call, every assign call or every card call failed.
 */
export interface LooksState {
  versions: { lead: { pastAdId: string }; repeats: { pastAdId: string }[] }[]
  designs: Design<LookPastAd>[]
  grouped: GroupedLook[]
  sorted: boolean
  looks: ScannedLook[]
  cards: CardDesign[][]
  kit: BuiltLook[]
  built: boolean
}

/** A past ad the families call looked at, as the scan's plan keeps it. */
export interface FamilyPastAd {
  pastAdId: string
  pictureKey: string
  source: PastAdSource
  daysRunning: number | null
  notes: string
  slides: string[]
}

/**
 * What a job that works out looks loads and adds to as it goes: what its first attempt planned, the past ads the
 * families call looks at with their grids, and its looks.
 */
export interface LooksLoaded {
  plan: ScanPlan | null
  families: { ads: (FamilyCreative & { pastAdId: string })[]; grids: string[] } | null
  looks: LooksState
}

/** A scan's looks before its designs are found. */
export function noLooks(): LooksState {
  return { versions: [], designs: [], grouped: [], sorted: false, looks: [], cards: [], kit: [], built: false }
}

/**
 * The stages that work a brand's looks out: the families call, the group call, the assign calls and the card calls,
 * each given the brand's name `nameOf` gives from its job's input and what it loaded.
 */
export function looksStages<Input, Loaded extends LooksLoaded>(
  nameOf: (input: Input, loaded: Loaded) => string,
): FeatureCall<Input, Loaded>[][] {
  const held = (): CallInput => ({ kind: 'text', instructions: '', prompt: '', pictures: [] })
  return [
    [
      {
        index: BRAND_SCAN_CALL.families,
        fn: 'design-families',
        build({ loaded, prompt }) {
          // A retried job whose first attempt went on without this call's answer keeps the designs it went on with.
          const families = loaded.plan?.designs ? null : loaded.families
          return families ? familiesCall(families.ads, families.grids, prompt) : null
        },
        held,
      },
    ],
    [
      {
        index: BRAND_SCAN_CALL.looksGroup,
        fn: 'looks-group',
        build: ({ input, loaded, prompt }) => lookGroupCall(nameOf(input, loaded), loaded.looks, prompt),
        held,
      },
    ],
    LOOKS_ASSIGN_CALL_INDEXES.map((index, turn): FeatureCall<Input, Loaded> => ({
      index,
      fn: 'looks-assign',
      build: ({ input, loaded, prompt }) => lookAssignCall(nameOf(input, loaded), loaded.looks, turn, prompt),
      held,
    })),
    LOOK_CARD_CALL_INDEXES.map((index, k): FeatureCall<Input, Loaded> => ({
      index,
      fn: 'look-card',
      build: ({ input, loaded, prompt }) => lookCardCall(nameOf(input, loaded), loaded.looks, k, prompt),
      held,
    })),
  ]
}

/**
 * The past ads of `planned` the families call looks at, with their pictures drawn on numbered grids stored as the
 * job's temporary files; none for fewer than two.
 */
export async function familiesOfPlan(
  on: FeatureRun,
  planned: readonly (FamilyPastAd & { headline: string })[],
): Promise<LooksLoaded['families']> {
  if (planned.length < 2) return null
  const pictures = await storedPictures(
    on,
    planned.map(({ pictureKey }) => pictureKey),
  )
  const grids = await Promise.all(
    (await drawGrids(pictures)).map((grid) => on.files.saveTemporary(on.job, grid, 'image/jpeg')),
  )
  return {
    ads: planned.map(({ pastAdId, source, daysRunning, headline }) => ({ pastAdId, source, daysRunning, headline })),
    grids,
  }
}

/**
 * Works a scan's looks on once the stage of the calls at `calls` has ended: after the families call, the designs of
 * `plan.families`, the past ads it looked at, as `plan.designs` keeps them or else as the call answered, kept with
 * `save`; after the group call, the looks it found; after the assign calls,
 * the looks kept, from where `plan.placed` puts each design or else where the calls put them, kept with `save`, and what
 * their card calls are shown; after the card calls, the looks as the kit stores them.
 */
export async function looksStaged(
  on: FeatureRun,
  calls: readonly number[],
  plan: {
    families?: readonly FamilyPastAd[] | undefined
    designs?: PlannedDesign[] | undefined
    placed?: PlacedDesign[] | undefined
  },
  save: (part: { designs?: PlannedDesign[]; placed?: PlacedDesign[] }) => Promise<void>,
  state: LooksState,
  answers: ReadonlyMap<number, CallOutput>,
): Promise<void> {
  if (calls.includes(BRAND_SCAN_CALL.families)) {
    const planned = plan.families ?? []
    let designs = plan.designs
    if (!designs) {
      const numbered = planned.map((ad, i) => ({ ...ad, n: i + 1 }))
      designs = designsOf(numbered, familiesOf(answers.get(BRAND_SCAN_CALL.families), planned.length)).map(
        (design) => ({ members: [design.lead, ...design.repeats].map((ad) => ad.n), varies: design.varies }),
      )
      await save({ designs })
    }
    await planDesigns(on, planned, designs, state)
  } else if (calls.includes(BRAND_SCAN_CALL.looksGroup)) {
    planLooks(answers.get(BRAND_SCAN_CALL.looksGroup), state)
    state.sorted = plan.placed !== undefined
  } else if (calls.includes(LOOKS_ASSIGN_CALL_INDEXES[0] ?? -1)) await keepLooks(on, state, plan.placed, save, answers)
  else if (calls.includes(LOOK_CARD_CALL_INDEXES[0] ?? -1)) storeLooks(state, answers)
}

/**
 * Keeps `designs`, the designs of `planned`, the past ads the families call looked at, in `state`: each by its
 * versions, and each with its full reads, a design whose lead has no full read stored left out, and so a repeat with
 * none.
 */
async function planDesigns(
  on: FeatureRun,
  planned: readonly FamilyPastAd[],
  designs: readonly PlannedDesign[],
  state: LooksState,
): Promise<void> {
  const reads = await fullReadsOf(
    on,
    planned.map((ad) => ad.pastAdId),
  )
  const versions = (design: PlannedDesign) => design.members.flatMap((n) => planned[n - 1] ?? [])
  state.versions = designs.flatMap((design) => {
    const [lead, ...repeats] = versions(design)
    return lead ? [{ lead, repeats }] : []
  })
  const read = (ad: FamilyPastAd): LookPastAd[] => {
    const fullRead = reads.get(ad.pastAdId)
    return fullRead ? [{ ...ad, fullRead }] : []
  }
  state.designs = designs.flatMap((design) => {
    const [lead, ...repeats] = versions(design)
    const [first] = lead ? read(lead) : []
    return first ? [{ lead: first, repeats: repeats.flatMap(read), varies: design.varies }] : []
  })
}

/** The group call of the brand `brand`'s designs, each shown by its lead; none for fewer designs than a look needs. */
export function lookGroupCall(brand: string, state: LooksState, instructions: string): CallInput | null {
  if (state.designs.length < MIN_DESIGNS) return null
  return groupCall(
    brand,
    state.designs.map((design) => ({
      source: design.lead.source,
      fullRead: design.lead.fullRead,
      versions: 1 + design.repeats.length,
      varies: design.varies,
    })),
    state.designs.map((design) => design.lead.pictureKey),
    instructions,
  )
}

/**
 * Keeps the looks the group call's answer `output` found, most designs first, at most `MAX_LOOKS`; a look named as an
 * earlier one is, whatever its case, is left out.
 */
function planLooks(output: CallOutput | undefined, state: LooksState): void {
  const named = new Set<string>()
  state.grouped = groupedOf(output, state.designs.length)
    .filter((look) => !named.has(look.name.toLowerCase()) && named.add(look.name.toLowerCase()))
    .slice(0, MAX_LOOKS)
}

/**
 * The assign call that sorts the `turn`th `DESIGNS_AN_ASSIGN` designs of the brand `brand` into its looks, each look
 * shown by its first examples' leads; none past the last design, when no look was found, or when the scan's plan
 * already says which look each design is in.
 */
export function lookAssignCall(brand: string, state: LooksState, turn: number, instructions: string): CallInput | null {
  const batch = state.designs.slice(turn * DESIGNS_AN_ASSIGN, (turn + 1) * DESIGNS_AN_ASSIGN)
  if (batch.length === 0 || state.grouped.length === 0 || state.sorted) return null
  const looks = state.grouped.map((look) => ({
    name: look.name,
    whatMakesIt: look.what_makes_it,
    tellsApart: look.tells_apart,
    examples: look.examples.slice(0, EXAMPLES_A_LOOK).flatMap((n) => state.designs[n - 1]?.lead.pictureKey ?? []),
  }))
  return assignCall(
    brand,
    looks,
    batch.map((design) => design.lead.pictureKey),
    instructions,
  )
}

/**
 * Keeps the looks that fill with at least `MIN_DESIGNS` designs, each with a new id, and what each one's card call is
 * shown: each design in the look `planned` puts it in, or else where the assign calls' answers in `answers` put it,
 * kept with `save`. When there were designs enough for a look but the group call or every assign call failed, nothing
 * is worked out, and the past ads keep the looks an earlier scan gave them.
 */
async function keepLooks(
  on: FeatureRun,
  state: LooksState,
  planned: readonly PlacedDesign[] | undefined,
  save: (part: { placed: PlacedDesign[] }) => Promise<void>,
  answers: ReadonlyMap<number, CallOutput>,
): Promise<void> {
  const answered = planned !== undefined || LOOKS_ASSIGN_CALL_INDEXES.some((index) => answers.has(index))
  if (state.designs.length >= MIN_DESIGNS && (state.grouped.length === 0 || !answered)) return
  state.built = true
  let places = planned
  if (!places) {
    const names = state.grouped.map((look) => look.name)
    const found: PlacedDesign[] = []
    LOOKS_ASSIGN_CALL_INDEXES.forEach((index, turn) => {
      const start = turn * DESIGNS_AN_ASSIGN
      const count = state.designs.slice(start, start + DESIGNS_AN_ASSIGN).length
      for (const [n, place] of placedOf(answers.get(index), count, names))
        found.push({ design: start + n - 1, ...place })
    })
    places = found
    await save({ placed: found })
  }
  const placed = new Map(places.map(({ design, look, fit }) => [design, { look, fit }]))
  state.looks = keptLooks(state.grouped, state.designs, placed).map((look) => ({ ...look, id: newId() }))
  state.cards = await Promise.all(state.looks.map((look) => cardDesigns(on, look)))
}

/**
 * The designs of `look` its card call is shown, in its order: each with its lead's notes, full read and picture and up
 * to `MORE_VERSIONS` of its other versions' pictures; the first `CARD_CAROUSELS` carousels of its first
 * `CARD_PICTURES` designs also with their next slides, fetched as the job's temporary files.
 */
async function cardDesigns(on: FeatureRun, look: ScannedLook): Promise<CardDesign[]> {
  const carousels = new Set(
    look.members
      .slice(0, CARD_PICTURES)
      .filter((design) => design.lead.slides.length > 0)
      .slice(0, CARD_CAROUSELS),
  )
  return Promise.all(
    look.members.map(async (design) => ({
      source: design.lead.source,
      notes: design.lead.notes,
      fullRead: design.lead.fullRead,
      versions: 1 + design.repeats.length,
      varies: design.varies,
      picture: design.lead.pictureKey,
      others: design.repeats.slice(0, MORE_VERSIONS).map((ad) => ad.pictureKey),
      slides: carousels.has(design) ? await temporaryPictures(on, design.lead.slides.slice(0, MORE_SLIDES)) : [],
    })),
  )
}

/** The card call of the `k`th look kept of the brand `brand`; none past the last look. */
export function lookCardCall(brand: string, state: LooksState, k: number, instructions: string): CallInput | null {
  const look = state.looks[k]
  const designs = state.cards[k]
  if (!look || !designs) return null
  const shown = { name: look.grouped.name, whatMakesIt: look.grouped.what_makes_it, backdrops: look.backdropStrengths }
  return cardCall(brand, shown, designs, instructions)
}

/**
 * Keeps the looks whose card call answered as the kit stores them, each with its layouts' designs by their leads' past
 * ads; a look whose card call failed is left out, and when every one failed, the looks weren't worked out.
 */
function storeLooks(state: LooksState, answers: ReadonlyMap<number, CallOutput>): void {
  if (!state.built) return
  const carded = state.looks.flatMap((look, k) => {
    const card = cardOf(answers.get(LOOK_CARD_CALL_INDEXES[k] ?? -1))
    return card ? [{ look, card }] : []
  })
  if (state.looks.length > 0 && carded.length === 0) {
    state.built = false
    return
  }
  state.kit = carded.map(({ look, card: { kinds, ...card } }): BuiltLook => ({
    look,
    stored: {
      id: look.id,
      name: look.grouped.name,
      whatMakesIt: look.grouped.what_makes_it,
      tellsApart: look.grouped.tells_apart,
      designs: look.designs,
      pastAdCount: look.pastAdCount,
      ads: look.ads,
      posts: look.posts,
      share: look.share,
      adShare: look.adShare,
      postShare: look.postShare,
      whereUsed: look.whereUsed,
      backdropStrengths: look.backdropStrengths,
      longestRunningAdDays: look.longestRunningAdDays,
      card,
      layouts: kinds.map(({ designs, ...layout }) => ({
        ...layout,
        pastAds: designs.flatMap((n) => look.members[n - 1]?.lead.pastAdId ?? []),
      })),
      leads: look.members.map((design) => design.lead.pastAdId),
      sheetKey: null,
    },
  }))
}

/** The full reads stored on the past ads `ids`, by id. */
async function fullReadsOf(on: FeatureRun, ids: readonly string[]): Promise<Map<string, FullRead>> {
  if (ids.length === 0) return new Map()
  const rows = await on.db
    .select({ id: pastAds.id, fullRead: pastAds.fullRead })
    .from(pastAds)
    .where(and(eq(pastAds.workspaceId, on.workspace), inArray(pastAds.id, [...ids])))
  // Read again through its schema: a stored full read comes back with its keys in the database's order, not the answer's,
  // and the card call shows it whole.
  return new Map(
    rows.flatMap((row) => {
      const read = FullReadSchema.safeParse(row.fullRead)
      return read.success ? [[row.id, read.data] as const] : []
    }),
  )
}
