// Brand scans as the kit page, brand creation and agents start them: the brand's website saved when one is given,
// the day's limits checked (one scan a brand and three a workspace, on the India day, failed and cancelled scans not
// counted), and the scan's AI job saved; and the brand's latest scan, stage by stage and how far it has got, as they
// read it, with the pictures it shows scaled down. Scanning is off without the scrapers' keys, and then no scan is
// saved.
import { and, desc, eq, inArray, isNotNull, isNull, notInArray, sql } from 'drizzle-orm'
import type { PgBoss } from 'pg-boss'

import { pictureTypeOf, saveJob, SITE_UNREADABLE } from '@dazbee/ai'
import { aiCalls, aiJobs, brandKits, brands, type Db, pastAds, type Tx } from '@dazbee/db'
import {
  BRAND_SCAN_CALL,
  BRAND_SCAN_STAGE_CALLS,
  BRAND_SCAN_STAGES,
  BrandScanProgress,
  type BrandScanRefusal,
  type BrandScanStageState,
  type BrandScanStatus,
  type CallState,
  type KitLooksView,
  MAX_URL_LENGTH,
  StoredScanProgress,
} from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'

import { makeThumbnail, type Thumbnail } from '../assets/thumbnails.ts'
import { logError } from '../log.ts'

/** What starting a scan runs on: the database, the pg-boss jobs are sent to, its queue, and whether scanning is on. */
export interface BrandScans {
  db: Db
  boss: PgBoss | null
  queue: string
  /** Whether Dazbee has both scrapers' keys. */
  on: boolean
}

/** Who starts a scan, of which brand. */
export interface ScanStarter {
  workspace: string
  brand: { id: string; name: string }
  member: string
}

/** A started scan's status, or why it wasn't started and when the next may start. */
export type ScanStart =
  { ok: true; status: BrandScanStatus } | { ok: false; refusal: BrandScanRefusal; nextAt: string | null }

/** Why a kit rebuild wasn't started: as a scan, or the brand has no looks, or too few past ads read in full. */
export type RebuildRefusal = BrandScanRefusal | 'no-looks' | 'no-past-ads'

/** How many scans a day a brand may have, and a workspace. */
export const SCANS_A_DAY = { brand: 1, workspace: 3 } as const

/** The job kind of a brand scan. */
const KIND = 'brand-scan'

/** The start of today in India, where the day's limits and the spending stop count from. */
const INDIA_DAY = sql`date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'`

/** A refused save, which rolls its transaction back. */
class Refused extends Error {
  readonly refusal: RebuildRefusal
  readonly nextAt: string | null

  constructor(refusal: RebuildRefusal, nextAt: string | null = null) {
    super(refusal)
    this.refusal = refusal
    this.nextAt = nextAt
  }
}

/**
 * Starts a scan of the brand's website, saving `website` as it first when given, as an https link when it names no
 * scheme. Refused while scanning is off, for a brand with no website, past the day's limits, while a rebuild of the
 * brand's looks is waiting or running, and when saving its AI job is refused; a refused start writes nothing. Runs in
 * `db`'s transaction, or one of its own.
 */
export async function startBrandScan(
  { db, boss, queue, on }: BrandScans,
  starter: ScanStarter,
  website?: string,
  tx: Db | Tx = db,
): Promise<ScanStart> {
  if (!on || !boss) return { ok: false, refusal: 'off', nextAt: null }
  try {
    return await tx.transaction(async (inner) => {
      await inner.execute(sql`select pg_advisory_xact_lock(hashtext(${`brand-scan:${starter.workspace}`}))`)
      const link = website === undefined ? undefined : websiteLink(website)
      if (link === null) throw new Refused('no-website')
      const mine = and(eq(brands.id, starter.brand.id), eq(brands.workspaceId, starter.workspace))
      if (link) await inner.update(brands).set({ website: link }).where(mine)
      const [brand] = await inner.select({ website: brands.website }).from(brands).where(mine)
      const saved = brand?.website ? websiteLink(brand.website) : null
      if (!saved) throw new Refused('no-website')
      const limit = await dayLimit(inner, starter.workspace, starter.brand.id)
      if (limit) throw new Refused(limit.refusal, limit.nextAt)
      if (await going(inner, starter.workspace, starter.brand.id, 'kit-rebuild')) throw new Refused('busy')
      const job = await saveJob(inner, boss, {
        workspace: starter.workspace,
        member: starter.member,
        queue,
        kind: KIND,
        input: { brandId: starter.brand.id, name: starter.brand.name, website: saved },
      })
      if (!job.ok) throw new Refused(job.refusal)
      return { ok: true as const, status: await scanStatus(inner, starter.workspace, starter.brand.id, true) }
    })
  } catch (error) {
    // A scan is only refused as a scan is: the rebuild's own refusals are never thrown here.
    if (error instanceof Refused) return { ok: false, refusal: error.refusal as BrandScanRefusal, nextAt: error.nextAt }
    throw error
  }
}

/** How many kit rebuilds a day a brand may have, and a workspace. */
export const REBUILDS_A_DAY = { brand: 1, workspace: 10 } as const

/** A started kit rebuild's job, or why it wasn't started and when the next may start. */
export type RebuildStart = { ok: true; job: string } | { ok: false; refusal: RebuildRefusal; nextAt: string | null }

/**
 * Starts a kit rebuild: the brand's looks worked out again from its past ads as they stand. Refused while scanning is
 * off, for a brand with no looks or fewer than two past ads read in full and not removed, past the day's limits, while
 * a scan of the brand is waiting or running, and when saving its AI job is refused; a refused start writes nothing.
 */
export async function startKitRebuild(
  { db, boss, queue, on }: BrandScans,
  starter: ScanStarter,
): Promise<RebuildStart> {
  if (!on || !boss) return { ok: false, refusal: 'off', nextAt: null }
  try {
    return await db.transaction(async (tx) => {
      // The scan's own lock, so a scan and a rebuild of the brand never both start.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`brand-scan:${starter.workspace}`}))`)
      const [kit] = await tx
        .select({ looks: brandKits.looks })
        .from(brandKits)
        .where(and(eq(brandKits.brandId, starter.brand.id), eq(brandKits.workspaceId, starter.workspace)))
      if (!kit?.looks) throw new Refused('no-looks')
      const readable = await tx
        .select({ id: pastAds.id })
        .from(pastAds)
        .where(
          and(
            eq(pastAds.brandId, starter.brand.id),
            eq(pastAds.workspaceId, starter.workspace),
            isNull(pastAds.removedAt),
            isNotNull(pastAds.pictureKey),
            isNotNull(pastAds.fullRead),
          ),
        )
        .limit(2)
      if (readable.length < 2) throw new Refused('no-past-ads')
      const limit = await dayLimit(tx, starter.workspace, starter.brand.id, 'kit-rebuild', REBUILDS_A_DAY)
      if (limit) throw new Refused(limit.refusal, limit.nextAt)
      if (await going(tx, starter.workspace, starter.brand.id, KIND)) throw new Refused('busy')
      const job = await saveJob(tx, boss, {
        workspace: starter.workspace,
        member: starter.member,
        queue,
        kind: 'kit-rebuild',
        input: { brandId: starter.brand.id },
      })
      if (!job.ok) throw new Refused(job.refusal)
      return { ok: true as const, job: job.job }
    })
  } catch (error) {
    if (error instanceof Refused) return { ok: false, refusal: error.refusal, nextAt: error.nextAt }
    throw error
  }
}

/**
 * Starts a scan of a brand just made with a website, while scanning is on. Onboarding never waits for it: a refused
 * scan is left for the kit page to start, and an error is logged, never answered.
 */
export async function scanNewBrand(db: Db, scans: Omit<BrandScans, 'db'>, starter: ScanStarter): Promise<void> {
  if (!scans.on) return
  try {
    await startBrandScan({ db, ...scans }, starter)
  } catch (error) {
    logError('brand-scan-not-started', error, { brand: starter.brand.id })
  }
}

/** Whether a rebuild of the brand's looks is going, and when the next may start once the day's rebuilds are used. */
export async function rebuildState(db: Db | Tx, workspace: string, brand: string): Promise<KitLooksView['rebuild']> {
  const limit = await dayLimit(db, workspace, brand, 'kit-rebuild', REBUILDS_A_DAY)
  return { going: await going(db, workspace, brand, 'kit-rebuild'), nextAt: limit?.nextAt ?? null }
}

/** The brand's latest scan as the kit page and agents read it; `on` says whether scanning is on. */
export async function scanStatus(db: Db | Tx, workspace: string, brand: string, on: boolean): Promise<BrandScanStatus> {
  const none: BrandScanStatus = {
    state: on ? 'none' : 'off',
    job: null,
    stages: [],
    failure: null,
    createdAt: null,
    endedAt: null,
    nextAt: null,
    progress: null,
  }
  if (!on) return none
  const nextAt = (await dayLimit(db, workspace, brand))?.nextAt ?? null
  const [job] = await db
    .select({
      id: aiJobs.id,
      state: aiJobs.state,
      error: aiJobs.error,
      createdAt: aiJobs.createdAt,
      endedAt: aiJobs.endedAt,
      progress: aiJobs.progress,
    })
    .from(aiJobs)
    .where(ofBrand(workspace, brand))
    .orderBy(desc(aiJobs.createdAt))
    .limit(1)
  if (!job) return { ...none, nextAt }
  // Read as the page sees it, which leaves out where the pictures are stored: the page asks for each by its place.
  const progress = BrandScanProgress.safeParse(job.progress)
  const tries = await db
    .select({ index: aiCalls.callIndex, state: aiCalls.state })
    .from(aiCalls)
    .where(eq(aiCalls.jobId, job.id))
    .orderBy(aiCalls.callIndex, aiCalls.try)
  const latest = new Map(tries.map((t) => [t.index, t.state]))
  const ended = job.endedAt !== null
  const stages = BRAND_SCAN_STAGES.map((stage, place) => ({
    stage,
    state: stageState(
      BRAND_SCAN_STAGE_CALLS[stage].map((index) => latest.get(index)),
      {
        waiting: job.state === 'waiting',
        ended,
        done: job.state === 'done',
        later: BRAND_SCAN_STAGES.slice(place + 1).some((next) =>
          BRAND_SCAN_STAGE_CALLS[next].some((index) => latest.has(index)),
        ),
      },
    ),
  }))
  const failed = job.state === 'failed' || job.state === 'cancelled'
  const site = latest.get(BRAND_SCAN_CALL.site)
  const siteFailed = site === 'failed' || site === 'unknown' || job.error === SITE_UNREADABLE
  return {
    state: job.state === 'cancelled' ? 'failed' : job.state,
    job: job.id,
    stages,
    failure: failed ? (siteFailed ? 'site' : 'other') : null,
    createdAt: job.createdAt.toISOString(),
    endedAt: job.endedAt?.toISOString() ?? null,
    nextAt,
    progress: progress.success ? progress.data : null,
  }
}

/**
 * A website's address as a link to scan: https added when it names no scheme; null for one that is no web address or
 * is longer than a link may be.
 */
export function websiteLink(text: string): string | null {
  const trimmed = text.trim()
  const link = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const url = new URL(link)
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) return null
    return url.href.length > MAX_URL_LENGTH ? null : url.href
  } catch {
    return null
  }
}

/** Which of the day's limits a new scan of the brand would pass, and when the next scan may start; null for none. */
async function dayLimit(
  db: Db | Tx,
  workspace: string,
  brand: string,
  kind: typeof KIND | 'kit-rebuild' = KIND,
  limits: { brand: number; workspace: number } = SCANS_A_DAY,
) {
  const counted = and(
    eq(aiJobs.workspaceId, workspace),
    eq(aiJobs.kind, kind),
    notInArray(aiJobs.state, ['failed', 'cancelled']),
    sql`${aiJobs.createdAt} >= ${INDIA_DAY}`,
  )
  const [today] = await db
    .select({
      brand: sql<number>`count(*) filter (where ${aiJobs.input}->>'brandId' = ${brand})::int`,
      workspace: sql<number>`count(*)::int`,
      nextAt: sql<string>`to_char((${INDIA_DAY} + interval '1 day') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
    })
    .from(aiJobs)
    .where(counted)
  if (!today) return null
  if (today.brand >= limits.brand) return { refusal: 'brand-limit' as const, nextAt: today.nextAt }
  if (today.workspace >= limits.workspace) return { refusal: 'workspace-limit' as const, nextAt: today.nextAt }
  return null
}

/** Whether a job of `kind` for the brand is waiting or running. */
async function going(db: Db | Tx, workspace: string, brand: string, kind: typeof KIND | 'kit-rebuild') {
  const [job] = await db
    .select({ id: aiJobs.id })
    .from(aiJobs)
    .where(
      and(
        eq(aiJobs.workspaceId, workspace),
        eq(aiJobs.kind, kind),
        sql`${aiJobs.input}->>'brandId' = ${brand}`,
        inArray(aiJobs.state, ['waiting', 'running']),
      ),
    )
    .limit(1)
  return job !== undefined
}

/** The brand's scans, of every state. */
/**
 * The picture at `place` in the progress of the brand's scan `job`, scaled down; null when the scan isn't the brand's,
 * has no picture there, or its picture is gone, as a scan's pictures are once it ends.
 */
export async function scanPicture(
  db: Db,
  storage: Storage,
  { workspace, brand, job, place }: { workspace: string; brand: string; job: string; place: number },
): Promise<Thumbnail | null> {
  const [row] = await db
    .select({ progress: aiJobs.progress })
    .from(aiJobs)
    .where(and(eq(aiJobs.id, job), ofBrand(workspace, brand)))
  const progress = StoredScanProgress.safeParse(row?.progress)
  const key = progress.success ? progress.data.pictures[place] : undefined
  if (!key?.startsWith(`workspaces/${workspace}/`)) return null
  const bytes = await storage.get(key)
  const type = bytes ? pictureTypeOf(bytes) : null
  return bytes && type ? makeThumbnail(bytes, type) : null
}

function ofBrand(workspace: string, brand: string) {
  return and(eq(aiJobs.workspaceId, workspace), eq(aiJobs.kind, KIND), sql`${aiJobs.input}->>'brandId' = ${brand}`)
}

/**
 * Where a stage is from its calls' latest tries, of the calls it made: failed once one failed for good; done once the
 * calls it made are done and a later stage started or the scan ended, a stage that made none counting as done when the
 * scan did; running while any is being made; failed when the scan ended without it; and otherwise waiting.
 */
function stageState(
  calls: (CallState | undefined)[],
  scan: { waiting: boolean; ended: boolean; done: boolean; later: boolean },
): BrandScanStageState {
  if (scan.waiting) return 'waiting'
  const made = calls.filter((state) => state !== undefined)
  if (made.some((state) => state === 'failed' || state === 'unknown')) return 'failed'
  const settled = made.every((state) => state === 'done')
  if (made.length > 0 && settled && (scan.later || scan.ended)) return 'done'
  if (made.length === 0 && (scan.later || scan.done)) return 'done'
  if (scan.ended) return 'failed'
  return made.length > 0 ? 'running' : 'waiting'
}
