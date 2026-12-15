// What a brand's scans learned, as the kit page reads it beside the kit: the brand's website, its brand profile and the
// site's fonts Dazbee doesn't have; and the person's edits of the profile, each field's edit set or dropped. Writing
// the profile never changes when the kit was last saved, so an open kit editor's save is never refused for it.
import { and, eq } from 'drizzle-orm'

import { brandKits, brands, type Db } from '@dazbee/db'
import { type BrandProfile, type BrandProfileView, type ProfileFieldName, profileWithEdit } from '@dazbee/schema'

/** Why an edit of the profile wasn't stored: the brand has no profile yet, or the value isn't one the field takes. */
export type ProfileEditRefusal = 'no-profile' | 'invalid'

/** The brand's website, its profile and the site's fonts its catalog doesn't have. */
export async function brandProfileView(db: Db, workspace: string, brand: string): Promise<BrandProfileView> {
  const [row] = await db
    .select({ website: brands.website, profile: brandKits.profile, unmatchedFonts: brandKits.unmatchedFonts })
    .from(brands)
    .leftJoin(brandKits, eq(brandKits.brandId, brands.id))
    .where(and(eq(brands.id, brand), eq(brands.workspaceId, workspace)))
  return { website: row?.website ?? null, profile: row?.profile ?? null, unmatchedFonts: row?.unmatchedFonts ?? [] }
}

/**
 * Stores `value` as the person's edit of the profile's field, or drops the field's edit when `value` is undefined, so
 * the field reads its latest scanned text again. The kit's row is held while the profile is read and written, so a
 * scan writing the profile meanwhile waits for it, and reads the edit.
 */
export async function editProfile(
  db: Db,
  workspace: string,
  brand: string,
  field: ProfileFieldName,
  value: unknown,
): Promise<BrandProfile | ProfileEditRefusal> {
  return db.transaction(async (tx) => {
    const mine = and(eq(brandKits.brandId, brand), eq(brandKits.workspaceId, workspace))
    const [row] = await tx.select({ profile: brandKits.profile }).from(brandKits).where(mine).for('update')
    if (!row?.profile) return 'no-profile'
    const profile = profileWithEdit(row.profile, field, value)
    if (!profile) return 'invalid'
    await tx.update(brandKits).set({ profile }).where(mine)
    return profile
  })
}
