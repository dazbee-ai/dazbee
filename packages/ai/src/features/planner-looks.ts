// The looks a planner plans from, read from the brand's kit as they stand now: the looks the person switched off left
// out, and every past ad they removed since the looks were built left out of its look's layouts at once, without a
// rebuild; a look whose layouts lost a design is given a sheet drawn again without it, labelled as the kit's sheets are;
// and each design the looks place, as a planner reads it.
import { and, eq, inArray, isNotNull, or } from 'drizzle-orm'

import { assets, brandKits, pastAds } from '@dazbee/db'
import { type BrandCore, BrandLooks, FullRead, type Look, type PastAdSource } from '@dazbee/schema'

import { designLabels, drawSheet } from './design-sheets.ts'
import { storedPictures } from './past-ads.ts'
import type { FeatureRun } from './types.ts'

/** A look as a planner is given it: its removed past ads left out, and the key of the design sheet it is shown. */
export type PlannerLook = Omit<Look, 'sheetKey'> & { sheet: string | null }

/**
 * A design a look places, by its lead's past ad, as a planner reads it: where it ran, how many days a paid ad had run,
 * its stored picture and its full read.
 */
export interface PlannerDesign {
  source: PastAdSource
  daysRunning: number | null
  pictureKey: string
  fullRead: FullRead
}

/**
 * The brand core and the looks a planner plans from, each design they place by its lead's past ad id with its label
 * on the sheets (D1, D2, …). A design with no stored picture or full read is left out of its layout.
 */
export interface PlannerLooks {
  core: BrandCore
  looks: PlannerLook[]
  designs: ReadonlyMap<string, PlannerDesign>
  labels: ReadonlyMap<string, string>
}

/**
 * The brand core and the looks switched on of the brand `brand`'s kit, each without the past ads removed since it
 * was built, a layout left with none dropped and a look left with none dropped; null before a scan wrote looks. A look
 * that lost a design is shown a sheet drawn again and stored as the job's temporary file, any other the kit's own.
 */
export async function plannerLooks(on: FeatureRun, brand: string): Promise<PlannerLooks | null> {
  const [kit] = await on.db
    .select({ looks: brandKits.looks })
    .from(brandKits)
    .where(and(eq(brandKits.brandId, brand), eq(brandKits.workspaceId, on.workspace)))
  // Read again through their schemas, as everything below is: a stored kit or full read comes back with its keys in
  // the database's order, not the answer's, and the planner's calls show them as JSON.
  const stored = BrandLooks.safeParse(kit?.looks)
  if (!stored.success) return null
  const { core, looks, off } = stored.data
  // A look's leads hold every design of it, those its layouts leave out too: a free picture call is shown its leads.
  const shown = looks.flatMap((look) => [...look.layouts.flatMap((layout) => layout.pastAds), ...look.leads])
  const removed = new Set(
    shown.length === 0
      ? []
      : (
          await on.db
            .select({ id: pastAds.id })
            .from(pastAds)
            .innerJoin(assets, eq(assets.id, pastAds.assetId))
            .where(
              and(
                eq(pastAds.workspaceId, on.workspace),
                inArray(pastAds.id, shown),
                or(isNotNull(pastAds.removedAt), isNotNull(assets.deletedAt)),
              ),
            )
        ).map((row) => row.id),
  )
  const designs = await designsOf(
    on,
    shown.filter((id) => !removed.has(id)),
  )
  // The labels stay those of the kit's own sheets, whatever is left out.
  const labels = designLabels(looks)
  const planned: PlannerLook[] = []
  for (const { sheetKey, ...look } of looks) {
    if (off.includes(look.id)) continue
    const layouts = look.layouts
      .map((layout) => ({ ...layout, pastAds: layout.pastAds.filter((id) => designs.has(id)) }))
      .filter((layout) => layout.pastAds.length > 0)
    if (layouts.length === 0) continue
    const lost = look.layouts.some((layout) => layout.pastAds.some((id) => removed.has(id)))
    const leads = look.leads.filter((id) => designs.has(id))
    const sheet = lost ? await drawAgain(on, look.name, layouts, labels, designs) : sheetKey
    planned.push({ ...look, layouts, leads, sheet })
  }
  return { core, looks: planned, designs, labels }
}

/** The designs `ids` of the workspace's past ads that have a stored picture and a full read, as a planner reads them. */
async function designsOf(on: FeatureRun, ids: readonly string[]): Promise<Map<string, PlannerDesign>> {
  if (ids.length === 0) return new Map()
  const rows = await on.db
    .select({
      id: pastAds.id,
      source: pastAds.source,
      daysRunning: pastAds.daysRunning,
      pictureKey: pastAds.pictureKey,
      fullRead: pastAds.fullRead,
    })
    .from(pastAds)
    .where(and(eq(pastAds.workspaceId, on.workspace), inArray(pastAds.id, [...new Set(ids)])))
  return new Map(
    rows.flatMap(({ id, source, daysRunning, pictureKey, fullRead }) => {
      const read = FullRead.safeParse(fullRead)
      return pictureKey && read.success ? [[id, { source, daysRunning, pictureKey, fullRead: read.data }] as const] : []
    }),
  )
}

/**
 * The sheet of the look `name` with `layouts` drawn again, each design labelled as `labels` gives, from its picture in
 * `designs`, and stored as the
 * job's temporary file; null when it can't be drawn.
 */
async function drawAgain(
  on: FeatureRun,
  name: string,
  layouts: Look['layouts'],
  labels: ReadonlyMap<string, string>,
  designs: ReadonlyMap<string, PlannerDesign>,
): Promise<string | null> {
  const ids = [...new Set(layouts.flatMap((layout) => layout.pastAds))]
  const bytes = await storedPictures(
    on,
    ids.map((id) => designs.get(id)?.pictureKey ?? ''),
  )
  const pictures = new Map(ids.map((id, i) => [id, bytes[i] ?? new Uint8Array()]))
  try {
    const sheet = await drawSheet(
      name,
      layouts.map((layout) => ({
        name: layout.name,
        designs: layout.pastAds.map((id) => ({
          label: labels.get(id) ?? '',
          picture: pictures.get(id) ?? new Uint8Array(),
        })),
      })),
    )
    return sheet ? await on.files.saveTemporary(on.job, sheet, 'image/jpeg') : null
  } catch (error) {
    console.error(JSON.stringify({ msg: 'look sheet not drawn again', look: name, error: String(error) }))
    return null
  }
}
