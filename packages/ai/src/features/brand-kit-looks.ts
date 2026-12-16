// What a build of a brand's looks writes into its kit, in one step: each look's design sheet drawn and stored, then the
// brand core, the looks, the looks the person switched off and the scan's counts written on the kit's row while it is
// held, with each past ad's look; then the sheets nothing points to any more deleted.
import { and, eq, inArray, sql } from 'drizzle-orm'

import { aiJobs, brandKits, pastAds } from '@dazbee/db'
import type { BrandCore, BrandLooks, Look } from '@dazbee/schema'

import { NEVER_SAVED } from '../brand-kit/save.ts'
import type { BuiltLook, LooksState } from './brand-scan-looks.ts'
import { designLabels, drawSheet } from './design-sheets.ts'
import { storedPictures, writeLeads } from './past-ads.ts'
import type { FeatureRun } from './types.ts'

/**
 * What a build gives the kit: the brand core, or null to keep the kit's own; the looks, or null to keep the kit's own,
 * as a build whose looks couldn't be worked out does; every design it found, by its versions, its lead first; and its
 * counts.
 */
export interface BuiltKit {
  core: BrandCore | null
  looks: BuiltLook[] | null
  versions: LooksState['versions']
  counts: BrandLooks['counts']
}

/**
 * Writes `built` into the kit of the brand `brand`, made when missing: its looks' sheets drawn and stored, each look
 * without one when drawing fails, then, while the kit's row is held, the core and looks written, a look the person
 * switched off kept off when a new look holds most of its past ads found again, each repeat written with its design's
 * lead, and each version of a design in a look written on its past ad with the look and its fit, every other past ad
 * of the brand in none; the names of the switched-off looks that come back on are kept for the kit page to say so, and
 * the looks stay out of date when a past ad was removed or put back after the build's job was made. A build that found
 * no look keeps the looks and repeats the kit has. A kit with no core, before or now, is left unwritten. The sheets of the looks it
 * replaces, and any drawn and left unwritten, are deleted unless a kit still points to them.
 */
export async function writeKitLooks(on: FeatureRun, brand: string, built: BuiltKit): Promise<void> {
  if (built.looks) {
    try {
      await drawSheets(on, built.looks)
    } catch (error) {
      console.error(JSON.stringify({ msg: 'look sheets not drawn', brand, error: String(error) }))
    }
  }
  const drawn = sheetKeys(built.looks?.map(({ stored }) => stored) ?? [])
  const mine = and(eq(brandKits.brandId, brand), eq(brandKits.workspaceId, on.workspace))
  const replaced = await on.db.transaction(async (tx) => {
    await tx
      .insert(brandKits)
      .values({ brandId: brand, workspaceId: on.workspace, updatedAt: NEVER_SAVED })
      .onConflictDoNothing()
    const [row] = await tx.select({ looks: brandKits.looks }).from(brandKits).where(mine).for('update')
    const before = row?.looks ?? null
    const core = built.core ?? before?.core
    if (!core) return drawn
    // A build that found no look, as one whose ads and posts couldn't be fetched, keeps the looks the kit has.
    const fresh = built.looks && (built.looks.length > 0 || !before?.looks.length) ? built.looks : null
    const looks = fresh?.map(({ stored }) => stored)
    const ofBrand = and(eq(pastAds.workspaceId, on.workspace), eq(pastAds.brandId, brand))
    const offIds = before?.off ?? []
    const offAds =
      fresh && offIds.length > 0
        ? await tx
            .select({ id: pastAds.id, lookId: pastAds.lookId })
            .from(pastAds)
            .where(and(ofBrand, inArray(pastAds.lookId, offIds)))
        : []
    // A past ad removed or put back after the build began isn't in its looks as the person left it.
    const [job] = await tx.select({ createdAt: aiJobs.createdAt }).from(aiJobs).where(eq(aiJobs.id, on.job))
    const changed = before?.adsChangedAt ? new Date(before.adsChangedAt) : null
    const stale = changed !== null && job !== undefined && changed >= job.createdAt
    const carried = carriedOff(offAds, fresh ?? [])
    const names = new Map(before?.looks.map((look) => [look.id, look.name]))
    const kit: BrandLooks = looks
      ? {
          core,
          looks,
          off: carried.off,
          backOn: carried.backOn.flatMap((id) => names.get(id) ?? []),
          builtAt: new Date().toISOString(),
          stale,
          adsChangedAt: before?.adsChangedAt ?? null,
          counts: built.counts,
        }
      : {
          core,
          looks: before?.looks ?? [],
          off: before?.off ?? [],
          backOn: before?.backOn ?? [],
          builtAt: before?.builtAt ?? new Date().toISOString(),
          stale: before?.stale ?? false,
          adsChangedAt: before?.adsChangedAt ?? null,
          counts: before?.counts ?? built.counts,
        }
    await tx.update(brandKits).set({ looks: kit }).where(mine)
    if (fresh) {
      await writeLeads(tx, on.workspace, brand, built.versions)
      await tx.update(pastAds).set({ lookId: null, fit: null }).where(ofBrand)
      for (const { look } of fresh) {
        for (const design of look.members) {
          const ids = [design.lead, ...design.repeats].map((ad) => ad.pastAdId)
          await tx
            .update(pastAds)
            .set({ lookId: look.id, fit: design.fit })
            .where(and(ofBrand, inArray(pastAds.id, ids)))
        }
      }
    }
    const kept = new Set(sheetKeys(kit.looks))
    return [...sheetKeys(before?.looks ?? []), ...drawn].filter((key) => !kept.has(key))
  })
  await removeSheets(on, replaced)
}

/**
 * The looks of `looks` the person keeps off after a build: each new look that holds more than half of the past ads,
 * every version counted, that a look they switched off held and the build found again, `offAds` giving each past ad
 * of a switched-off look with its look; and, by their old ids, the switched-off looks whose past ads the build found
 * again with no new look holding most of them, which come back on.
 */
export function carriedOff(
  offAds: readonly { id: string; lookId: string | null }[],
  looks: readonly Pick<BuiltLook, 'look' | 'stored'>[],
): { off: string[]; backOn: string[] } {
  const versionsOf = (look: Pick<BuiltLook, 'look'>) =>
    look.look.members.flatMap((design) => [design.lead, ...design.repeats].map((ad) => ad.pastAdId))
  const found = new Set(looks.flatMap(versionsOf))
  const byLook = new Map<string, string[]>()
  for (const ad of offAds)
    if (ad.lookId && found.has(ad.id)) byLook.set(ad.lookId, [...(byLook.get(ad.lookId) ?? []), ad.id])
  const holdsMost = (look: Pick<BuiltLook, 'look'>, old: readonly string[]) => {
    const held = new Set(versionsOf(look))
    return old.filter((id) => held.has(id)).length > old.length / 2
  }
  return {
    off: looks
      .filter((look) => [...byLook.values()].some((old) => holdsMost(look, old)))
      .map(({ stored }) => stored.id),
    backOn: [...byLook].filter(([, old]) => !looks.some((look) => holdsMost(look, old))).map(([id]) => id),
  }
}

/** The keys of the sheets of `looks`. */
function sheetKeys(looks: readonly Look[]): string[] {
  return looks.flatMap((look) => (look.sheetKey ? [look.sheetKey] : []))
}

/** Deletes each sheet of `keys` that no kit of the workspace points to; one that can't be deleted is left. */
async function removeSheets(on: FeatureRun, keys: readonly string[]): Promise<void> {
  for (const key of new Set(keys)) {
    const [used] = await on.db
      .select({ brandId: brandKits.brandId })
      .from(brandKits)
      .where(
        and(
          eq(brandKits.workspaceId, on.workspace),
          sql`${brandKits.looks} -> 'looks' @> ${JSON.stringify([{ sheetKey: key }])}::jsonb`,
        ),
      )
      .limit(1)
    if (used) continue
    try {
      await on.files.remove(key)
    } catch (error) {
      console.error(JSON.stringify({ msg: 'look sheet not deleted', key, error: String(error) }))
    }
  }
}

/**
 * Draws the design sheet of each look of `kit`, a row a layout, each design labelled as `designLabels` numbers them
 * across the looks, and stores it, its key kept on the look.
 */
async function drawSheets(on: FeatureRun, kit: readonly BuiltLook[]): Promise<void> {
  const labels = designLabels(kit.map(({ stored }) => stored))
  const keys = new Map(
    kit.flatMap(({ look }) => look.members.map((design) => [design.lead.pastAdId, design.lead.pictureKey] as const)),
  )
  const shown = [...new Set(kit.flatMap(({ stored }) => stored.layouts.flatMap((layout) => layout.pastAds)))]
  const bytes = await storedPictures(
    on,
    shown.map((id) => keys.get(id) ?? ''),
  )
  const pictures = new Map(shown.map((id, i) => [id, bytes[i] ?? new Uint8Array()]))
  for (const { stored } of kit) {
    const sheet = await drawSheet(
      stored.name,
      stored.layouts.map((layout) => ({
        name: layout.name,
        designs: layout.pastAds.map((id) => ({
          label: labels.get(id) ?? '',
          picture: pictures.get(id) ?? new Uint8Array(),
        })),
      })),
    )
    if (sheet) stored.sheetKey = await on.files.save(sheet, 'image/jpeg')
  }
}
