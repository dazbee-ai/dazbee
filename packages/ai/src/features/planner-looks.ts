// The looks a planner plans from, read from the brand's kit as they stand now: the looks the person switched off left
// out, and every past ad they removed since the looks were built left out of its look's layouts at once, without a
// rebuild; a look whose layouts lost a design is given a sheet drawn again without it, labelled as the kit's sheets are.
import { and, eq, inArray, isNotNull, or } from 'drizzle-orm'

import { assets, brandKits, pastAds } from '@dazbee/db'
import type { BrandCore, Look } from '@dazbee/schema'

import { designLabels, drawSheet } from './design-sheets.ts'
import { storedPictures } from './past-ads.ts'
import type { FeatureRun } from './types.ts'

/** A look as a planner is given it: its removed past ads left out, and the key of the design sheet it is shown. */
export type PlannerLook = Omit<Look, 'sheetKey'> & { sheet: string | null }

/** The brand core and the looks a planner plans from. */
export interface PlannerLooks {
  core: BrandCore
  looks: PlannerLook[]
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
  if (!kit?.looks) return null
  const { core, looks, off } = kit.looks
  const shown = looks.flatMap((look) => look.layouts.flatMap((layout) => layout.pastAds))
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
  // The labels stay those of the kit's own sheets, whatever is left out.
  const labels = designLabels(looks)
  const planned: PlannerLook[] = []
  for (const { sheetKey, ...look } of looks) {
    if (off.includes(look.id)) continue
    const layouts = look.layouts
      .map((layout) => ({ ...layout, pastAds: layout.pastAds.filter((id) => !removed.has(id)) }))
      .filter((layout) => layout.pastAds.length > 0)
    if (layouts.length === 0) continue
    const lost = look.layouts.some((layout) => layout.pastAds.some((id) => removed.has(id)))
    const leads = look.leads.filter((id) => !removed.has(id))
    const sheet = lost ? await drawAgain(on, look.name, layouts, labels) : sheetKey
    planned.push({ ...look, layouts, leads, sheet })
  }
  return { core, looks: planned }
}

/**
 * The sheet of the look `name` with `layouts` drawn again, each design labelled as `labels` gives, and stored as the
 * job's temporary file; null when it can't be drawn.
 */
async function drawAgain(
  on: FeatureRun,
  name: string,
  layouts: Look['layouts'],
  labels: ReadonlyMap<string, string>,
): Promise<string | null> {
  const ids = [...new Set(layouts.flatMap((layout) => layout.pastAds))]
  const rows = await on.db
    .select({ id: pastAds.id, pictureKey: pastAds.pictureKey })
    .from(pastAds)
    .where(and(eq(pastAds.workspaceId, on.workspace), inArray(pastAds.id, ids)))
  const keys = new Map(rows.map((row) => [row.id, row.pictureKey ?? '']))
  const bytes = await storedPictures(
    on,
    ids.map((id) => keys.get(id) ?? ''),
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
