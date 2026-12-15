// Brand kits (#53): one per brand, its colours, fonts and text styles that designs bind to as
// `brand:<token>`, its logo and its tone of voice. A brand that never saved one has the empty kit.
import { and, eq } from 'drizzle-orm'

import { assets, brandKits, type Db } from '@dazbee/db'
import { BrandKit, EMPTY_BRAND_KIT, type SaveBrandKit, type StoredBrandKit } from '@dazbee/schema'

export class InvalidKit extends Error {}
/** A save made from a kit saved since; thrown inside the save so it writes nothing, not even a new row. */
class KitChanged extends Error {}

/** The `updated_at` of a kit row a brand scan made before anyone saved the kit: the epoch, read as never saved. */
export const NEVER_SAVED = new Date(0)

/** How many times a save is tried again when the kit was saved by someone else meanwhile. */
const SAVE_ATTEMPTS = 3

export async function getBrandKit(db: Db, workspaceId: string, brandId: string): Promise<StoredBrandKit> {
  const [row] = await db
    .select()
    .from(brandKits)
    .where(and(eq(brandKits.brandId, brandId), eq(brandKits.workspaceId, workspaceId)))
  return row ? storedKit(row) : { ...EMPTY_BRAND_KIT, updatedAt: null }
}

/**
 * Saves the brand's whole kit. Its logo has to be an asset of the same brand. A save that leaves
 * the text styles out keeps the ones the kit has, and is refused when the kit it makes with them
 * isn't one, such as when one of its tokens names one of them. A save made from a kit saved since
 * (`basedOn` isn't the stored kit's `updatedAt`) writes nothing and gives `'changed'`.
 */
export async function saveBrandKit(
  db: Db,
  workspaceId: string,
  brandId: string,
  kit: SaveBrandKit,
): Promise<StoredBrandKit | 'changed'> {
  if (kit.logoAssetId && !(await isBrandAsset(db, workspaceId, brandId, kit.logoAssetId)))
    throw new InvalidKit('The logo is not an asset of this brand')
  const { textStyles, basedOn, ...rest } = kit
  const mine = and(eq(brandKits.brandId, brandId), eq(brandKits.workspaceId, workspaceId))
  try {
    return await db.transaction(async (tx) => {
      // The kit's row, made when missing, is held until the save ends, so saves of one kit run one at
      // a time, and the kit checked below is the one the save replaces.
      const made = await tx
        .insert(brandKits)
        .values({ brandId, workspaceId })
        .onConflictDoNothing()
        .returning({ brandId: brandKits.brandId })
      const [held] = await tx
        .select({ textStyles: brandKits.textStyles, updatedAt: brandKits.updatedAt })
        .from(brandKits)
        .where(mine)
        .for('update')
      // A row this save made, or one a scan made, holds no kit yet: the brand never saved one.
      const stored = made.length > 0 || !held || neverSaved(held.updatedAt) ? null : held.updatedAt.getTime()
      if (basedOn !== undefined && (basedOn === null ? null : Date.parse(basedOn)) !== stored) throw new KitChanged()
      if (!textStyles) {
        const merged = BrandKit.safeParse({ ...rest, textStyles: held?.textStyles ?? [] })
        if (!merged.success) throw new InvalidKit(merged.error.issues.map((i) => i.message).join('; '))
      }
      // Each save is later than the one before, even within a millisecond, so `basedOn` names one save.
      const updatedAt = new Date(Math.max(Date.now(), (stored ?? 0) + 1))
      // The kit as this save left it, not as a save after it may have.
      const [saved] = await tx
        .update(brandKits)
        .set({ ...rest, ...(textStyles ? { textStyles } : {}), updatedAt })
        .where(mine)
        .returning()
      if (!saved) throw new Error('The kit held for the save is gone')
      return storedKit(saved)
    })
  } catch (e) {
    if (e instanceof KitChanged) return 'changed'
    throw e
  }
}

/**
 * Saves the kit `fill` makes of the brand's kit, starting from `kit` as it was read. When someone else saved the kit
 * meanwhile, it reads the kit again and fills that, up to `SAVE_ATTEMPTS` times, then throws `InvalidKit`. A fill
 * whose `kit` is null changes nothing and saves nothing. It gives the kit as saved and the last fill.
 */
export async function fillBrandKit<Fill extends { kit: SaveBrandKit | null }>(
  db: Db,
  workspaceId: string,
  brandId: string,
  kit: StoredBrandKit,
  fill: (kit: StoredBrandKit) => Fill,
): Promise<{ kit: StoredBrandKit; fill: Fill }> {
  for (let attempt = 1; ; attempt++) {
    const filled = fill(kit)
    const saved = filled.kit === null ? kit : await saveBrandKit(db, workspaceId, brandId, filled.kit)
    if (saved !== 'changed') return { kit: saved, fill: filled }
    if (attempt === SAVE_ATTEMPTS) throw new InvalidKit('The brand kit kept changing while Dazbee filled it; ask again')
    kit = await getBrandKit(db, workspaceId, brandId)
  }
}

/** Whether `assetId` is an asset of the brand, deleted or not. */
async function isBrandAsset(db: Db, workspaceId: string, brandId: string, assetId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: assets.id })
    .from(assets)
    .where(and(eq(assets.id, assetId), eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId)))
  return Boolean(row)
}

/** Whether a kit row's `updated_at` says no one has saved the kit. */
function neverSaved(updatedAt: Date): boolean {
  return updatedAt.getTime() === NEVER_SAVED.getTime()
}

function storedKit(row: typeof brandKits.$inferSelect): StoredBrandKit {
  return {
    colors: row.colors,
    fonts: row.fonts,
    logoAssetId: row.logoAssetId,
    voice: row.voice,
    textStyles: row.textStyles,
    updatedAt: neverSaved(row.updatedAt) ? null : row.updatedAt.toISOString(),
  }
}
