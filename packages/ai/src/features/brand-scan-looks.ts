// A brand scan's looks, as the brand kit lab built them (`docs/spike/brand-kit-lab/kit.py`, steps 4 and 5): the
// designs its read past ads make, grouped into the looks the brand uses, each design sorted into one of them, and the
// looks kept written on their past ads.
import { and, eq, inArray } from 'drizzle-orm'

import { newId, pastAds } from '@dazbee/db'
import {
  BRAND_SCAN_CALL,
  type CallInput,
  type CallOutput,
  type FullRead,
  type GroupedLook,
  LOOKS_ASSIGN_CALL_INDEXES,
  MAX_LOOKS,
  type PastAdSource,
} from '@dazbee/schema'

import { familiesOf } from '../functions/design-families.ts'
import { assignCall, DESIGNS_AN_ASSIGN, EXAMPLES_A_LOOK, placedOf } from '../functions/looks-assign.ts'
import { groupCall, groupedOf } from '../functions/looks-group.ts'
import { type Design, designsOf, type KeptLook, keptLooks, MIN_DESIGNS } from './brand-looks.ts'
import type { FeatureRun } from './types.ts'

/** A past ad a look is made of: its id, where it ran, its days running, its full read and its stored picture. */
export interface LookPastAd {
  pastAdId: string
  source: PastAdSource
  daysRunning: number | null
  fullRead: FullRead
  pictureKey: string
}

/** A look a scan kept, with the id it is stored by. */
export type ScannedLook = KeptLook<LookPastAd> & { id: string }

/**
 * What a scan works its looks out from, as it goes: the designs its read past ads make, in the order the group call
 * numbers them; the looks the group call found; and the looks kept once each design was sorted into one.
 */
export interface LooksState {
  designs: Design<LookPastAd>[]
  grouped: GroupedLook[]
  looks: ScannedLook[]
}

/** A past ad the families call looked at, as the scan's plan keeps it. */
interface FamilyPastAd {
  pastAdId: string
  pictureKey: string
  source: PastAdSource
  daysRunning: number | null
}

/** A scan's looks before its designs are found. */
export function noLooks(): LooksState {
  return { designs: [], grouped: [], looks: [] }
}

/**
 * Works a scan's looks on once the stage of the calls at `calls` has ended: after the families call, the designs of
 * `planned`, the past ads it looked at; after the group call, the looks it found; after the assign calls, the looks
 * kept, written on the brand `brand`'s past ads.
 */
export async function looksStaged(
  on: FeatureRun,
  brand: string,
  calls: readonly number[],
  planned: readonly FamilyPastAd[],
  state: LooksState,
  answers: ReadonlyMap<number, CallOutput>,
): Promise<void> {
  if (calls.includes(BRAND_SCAN_CALL.families))
    await planDesigns(on, planned, answers.get(BRAND_SCAN_CALL.families), state)
  else if (calls.includes(BRAND_SCAN_CALL.looksGroup)) planLooks(answers.get(BRAND_SCAN_CALL.looksGroup), state)
  else if (calls.includes(LOOKS_ASSIGN_CALL_INDEXES[0] ?? -1)) await keepLooks(on, brand, state, answers)
}

/**
 * Finds the designs of `planned`, the past ads the families call looked at, in their order, from the call's answer
 * `families`: each design led by its heaviest version, those in no family designs of their own. A design whose lead has
 * no full read stored is left out, and so is a repeat with none.
 */
async function planDesigns(
  on: FeatureRun,
  planned: readonly FamilyPastAd[],
  families: CallOutput | undefined,
  state: LooksState,
): Promise<void> {
  const reads = await fullReadsOf(
    on,
    planned.map((ad) => ad.pastAdId),
  )
  const ads = planned.map((ad) => ({ ...ad, fullRead: reads.get(ad.pastAdId) ?? null }))
  const read = (ad: (typeof ads)[number]): LookPastAd[] => (ad.fullRead ? [{ ...ad, fullRead: ad.fullRead }] : [])
  state.designs = designsOf(ads, familiesOf(families, ads.length)).flatMap(({ lead, repeats, varies }) => {
    const [first] = read(lead)
    return first ? [{ lead: first, repeats: repeats.flatMap(read), varies }] : []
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

/** Keeps the looks the group call's answer `output` found, at most `MAX_LOOKS`, most designs first. */
function planLooks(output: CallOutput | undefined, state: LooksState): void {
  state.grouped = groupedOf(output, state.designs.length).slice(0, MAX_LOOKS)
}

/**
 * The assign call that sorts the `turn`th `DESIGNS_AN_ASSIGN` designs of the brand `brand` into its looks, each look
 * shown by its first examples' leads; none past the last design, or when no look was found.
 */
export function lookAssignCall(brand: string, state: LooksState, turn: number, instructions: string): CallInput | null {
  const batch = state.designs.slice(turn * DESIGNS_AN_ASSIGN, (turn + 1) * DESIGNS_AN_ASSIGN)
  if (batch.length === 0 || state.grouped.length === 0) return null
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
 * Keeps the looks the assign calls' answers in `answers` fill with at least `MIN_DESIGNS` designs, each with a new id,
 * and writes them on the brand's past ads: every version of a design in a kept look names that look and its fit, and
 * every other past ad of the brand is in none.
 */
async function keepLooks(
  on: FeatureRun,
  brand: string,
  state: LooksState,
  answers: ReadonlyMap<number, CallOutput>,
): Promise<void> {
  const names = state.grouped.map((look) => look.name)
  const placed = new Map<number, { look: string; fit: number }>()
  LOOKS_ASSIGN_CALL_INDEXES.forEach((index, turn) => {
    const start = turn * DESIGNS_AN_ASSIGN
    const count = state.designs.slice(start, start + DESIGNS_AN_ASSIGN).length
    for (const [n, place] of placedOf(answers.get(index), count, names)) placed.set(start + n - 1, place)
  })
  state.looks = keptLooks(state.grouped, state.designs, placed).map((look) => ({ ...look, id: newId() }))
  await on.db.transaction(async (tx) => {
    const ofBrand = and(eq(pastAds.workspaceId, on.workspace), eq(pastAds.brandId, brand))
    await tx.update(pastAds).set({ lookId: null, fit: null }).where(ofBrand)
    for (const look of state.looks) {
      for (const design of look.members) {
        const ids = [design.lead, ...design.repeats].map((ad) => ad.pastAdId)
        await tx
          .update(pastAds)
          .set({ lookId: look.id, fit: design.fit })
          .where(and(ofBrand, inArray(pastAds.id, ids)))
      }
    }
  })
}

/** The full reads stored on the past ads `ids`, by id. */
async function fullReadsOf(on: FeatureRun, ids: readonly string[]): Promise<Map<string, FullRead>> {
  if (ids.length === 0) return new Map()
  const rows = await on.db
    .select({ id: pastAds.id, fullRead: pastAds.fullRead })
    .from(pastAds)
    .where(and(eq(pastAds.workspaceId, on.workspace), inArray(pastAds.id, [...ids])))
  return new Map(rows.flatMap((row) => (row.fullRead ? [[row.id, row.fullRead] as const] : [])))
}
