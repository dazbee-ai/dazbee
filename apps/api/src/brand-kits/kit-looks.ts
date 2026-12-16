// The brand's looks as the kit page reads and changes them: the kit's brand core and looks with every design its scans
// kept and whether a rebuild is going, and a look switched off or back on. Switching a look takes effect at once, in every later plan, and leaves the
// looks up to date; it never changes when the kit was last saved.
import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm'

import { assets, brandKits, type Db, pastAds } from '@dazbee/db'
import { KitLooksView } from '@dazbee/schema'

import { rebuildState } from './brand-scan.ts'

/**
 * The brand's looks, every design its scans kept and read in full, the longest-running first, and whether a rebuild of
 * them is going.
 */
export async function kitLooksView(db: Db, workspace: string, brand: string): Promise<KitLooksView> {
  const [kit] = await db
    .select({ looks: brandKits.looks })
    .from(brandKits)
    .where(and(eq(brandKits.brandId, brand), eq(brandKits.workspaceId, workspace)))
  const repeats = db
    .select({ leadId: pastAds.leadId, count: sql<number>`count(*)::int`.as('count') })
    .from(pastAds)
    .where(and(eq(pastAds.brandId, brand), eq(pastAds.workspaceId, workspace), isNotNull(pastAds.leadId)))
    .groupBy(pastAds.leadId)
    .as('repeats')
  const designs = await db
    .select({
      id: pastAds.id,
      assetId: pastAds.assetId,
      source: pastAds.source,
      link: pastAds.link,
      daysRunning: pastAds.daysRunning,
      repeats: sql<number>`coalesce(${repeats.count}, 0)`,
      lookId: pastAds.lookId,
      removedAt: pastAds.removedAt,
    })
    .from(pastAds)
    .innerJoin(assets, eq(assets.id, pastAds.assetId))
    .leftJoin(repeats, eq(repeats.leadId, pastAds.id))
    .where(
      and(
        eq(pastAds.brandId, brand),
        eq(pastAds.workspaceId, workspace),
        isNull(pastAds.leadId),
        isNotNull(pastAds.fullRead),
        isNull(assets.deletedAt),
      ),
    )
    .orderBy(sql`${pastAds.daysRunning} desc nulls last`, desc(pastAds.startedAt), pastAds.id)
  // Read through the view's schema, which leaves out where each look's sheet is stored.
  return KitLooksView.parse({
    looks: kit?.looks ?? null,
    designs: designs.map(({ removedAt, ...design }) => ({ ...design, removed: removedAt !== null })),
    rebuild: await rebuildState(db, workspace, brand),
  })
}

/** Switches the brand's look `look` off, or back on; false when its kit has no such look. */
export async function setLookOff(
  db: Db,
  workspace: string,
  brand: string,
  look: string,
  off: boolean,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const mine = and(eq(brandKits.brandId, brand), eq(brandKits.workspaceId, workspace))
    const [kit] = await tx.select({ looks: brandKits.looks }).from(brandKits).where(mine).for('update')
    const looks = kit?.looks
    if (!looks?.looks.some((each) => each.id === look)) return false
    const others = looks.off.filter((id) => id !== look)
    await tx
      .update(brandKits)
      .set({ looks: { ...looks, off: off ? [...others, look] : others } })
      .where(mine)
    return true
  })
}
