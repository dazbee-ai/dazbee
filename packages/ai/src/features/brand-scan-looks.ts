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
import type { PlannedDesign } from './brand-scan-plan.ts'
import { writeLeads } from './past-ads.ts'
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
 * numbers them; the looks the group call found; the looks kept once each design was sorted into one; and whether they
 * were worked out, which they aren't when the group call or every assign call failed.
 */
export interface LooksState {
  designs: Design<LookPastAd>[]
  grouped: GroupedLook[]
  looks: ScannedLook[]
  built: boolean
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
  return { designs: [], grouped: [], looks: [], built: false }
}

/**
 * Works a scan's looks on once the stage of the calls at `calls` has ended: after the families call, the designs of
 * `plan.families`, the past ads it looked at, as `plan.designs` keeps them or else as the call answered, kept with
 * `save` and written on the brand `brand`'s past ads; after the group call, the looks it found; after the assign calls,
 * the looks kept, written on the past ads.
 */
export async function looksStaged(
  on: FeatureRun,
  brand: string,
  calls: readonly number[],
  plan: { families?: readonly FamilyPastAd[] | undefined; designs?: PlannedDesign[] | undefined },
  save: (designs: PlannedDesign[]) => Promise<void>,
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
      await save(designs)
    }
    await planDesigns(on, brand, planned, designs, state)
  } else if (calls.includes(BRAND_SCAN_CALL.looksGroup)) planLooks(answers.get(BRAND_SCAN_CALL.looksGroup), state)
  else if (calls.includes(LOOKS_ASSIGN_CALL_INDEXES[0] ?? -1)) await keepLooks(on, brand, state, answers)
}

/**
 * Writes `designs`, the designs of `planned`, the past ads the families call looked at, on the brand `brand`'s past
 * ads, and keeps them in `state` with their full reads; a design whose lead has no full read stored is left out, and so
 * is a repeat with none.
 */
async function planDesigns(
  on: FeatureRun,
  brand: string,
  planned: readonly FamilyPastAd[],
  designs: readonly PlannedDesign[],
  state: LooksState,
): Promise<void> {
  const reads = await fullReadsOf(
    on,
    planned.map((ad) => ad.pastAdId),
  )
  const versions = (design: PlannedDesign) => design.members.flatMap((n) => planned[n - 1] ?? [])
  await writeLeads(
    on,
    brand,
    designs.flatMap((design) => {
      const [lead, ...repeats] = versions(design)
      return lead ? [{ lead, repeats }] : []
    }),
  )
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
 * every other past ad of the brand is in none. When there were designs enough for a look but the group call or every
 * assign call failed, nothing is worked out or written, and the past ads keep the looks an earlier scan gave them.
 */
async function keepLooks(
  on: FeatureRun,
  brand: string,
  state: LooksState,
  answers: ReadonlyMap<number, CallOutput>,
): Promise<void> {
  const answered = LOOKS_ASSIGN_CALL_INDEXES.some((index) => answers.has(index))
  if (state.designs.length >= MIN_DESIGNS && (state.grouped.length === 0 || !answered)) return
  state.built = true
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
