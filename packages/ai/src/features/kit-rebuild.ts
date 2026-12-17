// A kit rebuild: the brand's looks worked out again from its past ads as they stand now, as a scan's last steps do (the
// repeats, the looks, each design sorted into one, their cards and sheets), from the full reads, notes and days running
// stored on the past ads, the removed ones left out. It fetches nothing and keeps the brand core; a look the person
// switched off stays off when a new look holds most of its past ads. Free to the workspace, like the scan.
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm'

import { aiJobs, assets, brandKits, brands, pastAds } from '@dazbee/db'
import type { BrandLooks, KitRebuildInput, PastAdSource } from '@dazbee/schema'

import { headlineOf, MAX_FAMILY_CREATIVES } from '../functions/design-families.ts'
import { notesOf } from '../functions/screen.ts'
import { writeKitLooks } from './brand-kit-looks.ts'
import { familiesOfPlan, type LooksLoaded, looksStaged, looksStages, noLooks } from './brand-scan-looks.ts'
import { NO_PLAN, ScanPlan } from './brand-scan-plan.ts'
import { removeTemporary } from './past-ads.ts'
import type { AiFeatureDef, FeatureRun } from './types.ts'

/** What a rebuild loads: the brand's name, its kit's counts, and what the looks are worked out from. */
interface RebuildState extends LooksLoaded {
  name: string
  counts: BrandLooks['counts']
}

/** Why a rebuild ends without a call: the brand's kit has no looks yet. */
export const NO_LOOKS = 'the brand has no looks to rebuild; scan its website first'

/** Why a rebuild ends without a call: the brand has too few past ads read in full to find looks in. */
export const NO_PAST_ADS = 'the brand has no past ads read in full to rebuild its looks from'

export const kitRebuild: AiFeatureDef<KitRebuildInput, RebuildState> = {
  shape: () => ({ count: 1, reference: false }),
  stages: () => looksStages<KitRebuildInput, RebuildState>((_input, loaded) => loaded.name),
  async load(on, input) {
    // An earlier attempt that stopped before its calls ended leaves the grids its families call looked at.
    await removeTemporary(on)
    const [brand] = await on.db
      .select({ name: brands.name, looks: brandKits.looks })
      .from(brands)
      .leftJoin(brandKits, eq(brandKits.brandId, brands.id))
      .where(and(eq(brands.id, input.brandId), eq(brands.workspaceId, on.workspace)))
    if (!brand?.looks) return { end: { state: 'failed', error: NO_LOOKS } }
    const [job] = await on.db.select({ plan: aiJobs.plan }).from(aiJobs).where(eq(aiJobs.id, on.job))
    const parsed = ScanPlan.safeParse(job?.plan)
    let plan = parsed.success ? parsed.data : null
    let planned = plan?.families
    if (!planned) {
      planned = await familyPastAds(on, input.brandId)
      plan = { ...NO_PLAN, families: planned }
      await on.db.update(aiJobs).set({ plan }).where(eq(aiJobs.id, on.job))
    }
    if (planned.length < 2) return { end: { state: 'failed', error: NO_PAST_ADS } }
    const kept = planned.length
    const keptAds = planned.filter((ad) => ad.source !== 'instagram').length
    return {
      loaded: {
        name: brand.name,
        counts: { ...brand.looks.counts, kept, keptAds },
        plan,
        families: await familiesOfPlan(on, planned),
        looks: noLooks(),
      },
    }
  },
  name: (_on, _input, loaded) => loaded.name,
  async staged(on, input, calls, { loaded, answers }) {
    const save = async (part: Partial<ScanPlan>) => {
      const plan = { ...(loaded.plan ?? NO_PLAN), ...part }
      await on.db.update(aiJobs).set({ plan }).where(eq(aiJobs.id, on.job))
      loaded.plan = plan
    }
    await looksStaged(on, calls, loaded.plan ?? NO_PLAN, save, loaded.looks, answers)
  },
  async finished(on, input, _answers, loaded) {
    await removeTemporary(on)
    const { designs, kit, built } = loaded.looks
    const inLooks = kit.reduce((sum, { look }) => sum + look.members.length, 0)
    await writeKitLooks(on, input.brandId, {
      core: null,
      looks: built ? kit : null,
      versions: loaded.looks.versions,
      counts: {
        ...loaded.counts,
        designs: designs.length,
        repeated: designs.filter((design) => design.repeats.length > 0).length,
        inLooks,
        leftOut: designs.length - inLooks,
      },
    })
  },
}

/** The order a rebuild gives the families call its past ads in, as a scan collects them: the paid ads first. */
const SOURCE_ORDER = sql`case ${pastAds.source} when 'meta' then 0 when 'linkedin' then 1 else 2 end`

/**
 * The past ads of the brand `brand` the families call looks at: those not removed, whose picture is stored and kept
 * and that were read in full, the paid ads first and each place's newest first, at most `MAX_FAMILY_CREATIVES`.
 */
async function familyPastAds(on: FeatureRun, brand: string): Promise<NonNullable<ScanPlan['families']>> {
  const rows = await on.db
    .select({
      id: pastAds.id,
      pictureKey: pastAds.pictureKey,
      source: pastAds.source,
      daysRunning: pastAds.daysRunning,
      adType: pastAds.adType,
      notes: pastAds.notes,
      fullRead: pastAds.fullRead,
    })
    .from(pastAds)
    .innerJoin(assets, eq(assets.id, pastAds.assetId))
    .where(
      and(
        eq(pastAds.brandId, brand),
        eq(pastAds.workspaceId, on.workspace),
        isNull(pastAds.removedAt),
        isNull(assets.deletedAt),
        isNotNull(pastAds.pictureKey),
        isNotNull(pastAds.fullRead),
      ),
    )
    .orderBy(SOURCE_ORDER, sql`${pastAds.startedAt} desc nulls last`, desc(pastAds.daysRunning), asc(pastAds.id))
    .limit(MAX_FAMILY_CREATIVES)
  return rows.flatMap((row) =>
    row.pictureKey && row.fullRead
      ? [
          {
            pastAdId: row.id,
            pictureKey: row.pictureKey,
            source: row.source satisfies PastAdSource,
            daysRunning: row.daysRunning,
            headline: headlineOf(row.fullRead),
            notes: notesOf({ ...row, pictures: [], slides: 0, notes: row.notes ?? '' }),
            slides: [],
          },
        ]
      : [],
  )
}
