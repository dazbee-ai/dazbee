// What a brand's scans learned, as the kit page reads it beside the kit: the brand's website, its brand profile, the
// site's fonts Dazbee doesn't have, the accounts found and the past ads kept; and the person's corrections: a profile
// field's edit set or dropped, an account corrected, a past ad removed or put back. Writing any of these never changes
// when the kit was last saved, so an open kit editor's save is never refused for it.
import { and, asc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm'

import { assets, brandKits, brands, type Db, feedRows, feeds, pastAds } from '@dazbee/db'
import {
  type BrandAccount,
  type BrandAccountKind,
  type BrandAccounts,
  type BrandProfile,
  type BrandProfileView,
  NO_ACCOUNTS,
  type ProfileFieldName,
  profileWithEdit,
} from '@dazbee/schema'

/** Why an edit of the profile wasn't stored: the brand has no profile yet, or the value isn't one the field takes. */
export type ProfileEditRefusal = 'no-profile' | 'invalid'

/** The brand's website, its profile, the site's fonts its catalog doesn't have, its accounts, past ads and Products feed. */
export async function brandProfileView(db: Db, workspace: string, brand: string): Promise<BrandProfileView> {
  const [row] = await db
    .select({
      website: brands.website,
      profile: brandKits.profile,
      unmatchedFonts: brandKits.unmatchedFonts,
      accounts: brandKits.accounts,
    })
    .from(brands)
    .leftJoin(brandKits, eq(brandKits.brandId, brands.id))
    .where(and(eq(brands.id, brand), eq(brands.workspaceId, workspace)))
  const ads = await db
    .select({
      id: pastAds.id,
      assetId: pastAds.assetId,
      source: pastAds.source,
      link: pastAds.link,
      startedAt: pastAds.startedAt,
    })
    .from(pastAds)
    .innerJoin(assets, eq(assets.id, pastAds.assetId))
    .where(
      and(
        eq(pastAds.brandId, brand),
        eq(pastAds.workspaceId, workspace),
        isNull(pastAds.removedAt),
        isNull(assets.deletedAt),
      ),
    )
    .orderBy(sql`${pastAds.startedAt} asc nulls last`, asc(pastAds.createdAt))
  const [products] = await db
    .select({ id: feeds.id, products: sql<number>`count(${feedRows.id})::int` })
    .from(feeds)
    .leftJoin(feedRows, eq(feedRows.feedId, feeds.id))
    .where(and(eq(feeds.brandId, brand), eq(feeds.workspaceId, workspace), eq(feeds.fromScan, true)))
    .groupBy(feeds.id)
  return {
    website: row?.website ?? null,
    profile: row?.profile ?? null,
    unmatchedFonts: row?.unmatchedFonts ?? [],
    accounts: row?.accounts ?? null,
    pastAds: ads.map((ad) => ({ ...ad, startedAt: ad.startedAt?.toISOString() ?? null })),
    productsFeed: products ?? null,
  }
}

/**
 * Removes the brand's past ad, with the other versions of the design it leads, from every later profile and plan, or
 * puts them back, marking the kit's looks out of date; false when the brand has no such ad.
 */
export async function setPastAdRemoved(
  db: Db,
  workspace: string,
  brand: string,
  id: string,
  removed: boolean,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const kit = and(eq(brandKits.brandId, brand), eq(brandKits.workspaceId, workspace))
    // The kit's row is held first, as a build's write holds it before it writes the past ads, so neither waits on
    // the other.
    await tx.select({ brandId: brandKits.brandId }).from(brandKits).where(kit).for('update')
    const done = await tx
      .update(pastAds)
      .set({ removedAt: removed ? new Date() : null })
      .where(
        and(
          or(eq(pastAds.id, id), eq(pastAds.leadId, id)),
          eq(pastAds.brandId, brand),
          eq(pastAds.workspaceId, workspace),
        ),
      )
      .returning({ id: pastAds.id })
    // Another brand's past ad, or none, has no versions of this brand's to change.
    if (!done.some((row) => row.id === id)) return false
    // The looks were worked out with it: they are out of date until a rebuild.
    await tx
      .update(brandKits)
      .set({
        looks: sql`${brandKits.looks} || jsonb_build_object('stale', true, 'adsChangedAt', ${new Date().toISOString()}::text)`,
      })
      .where(and(kit, isNotNull(brandKits.looks)))
    return true
  })
}

/**
 * Stores the person's correction of one of the brand's accounts, kept above what any scan finds: `account`, or null
 * for one the brand doesn't have. The kit's row is made when missing, as never saved. Gives the accounts as they then
 * are.
 */
export async function correctAccount(
  db: Db,
  workspace: string,
  brand: string,
  kind: BrandAccountKind,
  account: BrandAccount | null,
): Promise<BrandAccounts> {
  const correction = JSON.stringify({ [kind]: account })
  const [row] = await db
    .insert(brandKits)
    .values({
      brandId: brand,
      workspaceId: workspace,
      updatedAt: new Date(0),
      accounts: { ...NO_ACCOUNTS, corrected: { [kind]: account } },
    })
    .onConflictDoUpdate({
      target: brandKits.brandId,
      set: {
        accounts: sql`jsonb_build_object(
          'found', coalesce(${brandKits.accounts} -> 'found', ${JSON.stringify(NO_ACCOUNTS.found)}::jsonb),
          'corrected', coalesce(${brandKits.accounts} -> 'corrected', '{}'::jsonb) || ${correction}::jsonb
        )`,
      },
    })
    .returning({ accounts: brandKits.accounts })
  return row?.accounts ?? NO_ACCOUNTS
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
