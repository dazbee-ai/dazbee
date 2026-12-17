// A brand scan as the kit page and agents start it and read its progress: its stages and their calls' places in the
// job, its state and why it failed or wasn't started, and the brand's website it reads.
import { z } from 'zod'

import { AiJobRefusal } from './ai.ts'
import { MAX_URL_LENGTH } from './api.ts'
import { BrandScanProgress } from './brand-scan-progress.ts'

/**
 * The stages of a brand scan, in order: the site read, its ads, posts and LinkedIn ads found, the past ads read, their
 * designs found and grouped into looks, then the brand core written.
 */
export const BRAND_SCAN_STAGES = ['site', 'ads', 'reads', 'looks', 'core'] as const

export const BrandScanStage = z.enum(BRAND_SCAN_STAGES)
export type BrandScanStage = z.infer<typeof BrandScanStage>

/**
 * The place of each call of a brand scan in its job: the site, the Facebook page search, the LinkedIn ads, the page's
 * ads, the Instagram posts, the shop read, which no stage waits on, then the screens of the items collected and the
 * full reads of those kept, the families of the designs read, then the group of the designs into looks, the sorting
 * of each design into one, each look's card, and the brand core. Places 1 and 30 held the brand profile and style,
 * which are no longer made; stored jobs keep them, as they keep other calls at places 6 to 29.
 */
export const BRAND_SCAN_CALL = {
  site: 0,
  pageSearch: 2,
  linkedinAds: 3,
  pageAds: 4,
  posts: 5,
  shop: 13,
  screens: 40,
  fullReads: 50,
  families: 110,
  looksGroup: 111,
  looksAssigns: 112,
  lookCards: 132,
  core: 140,
} as const

/** The most items a scan screens: the paid ads first, then the newest posts. */
export const MAX_SCREENED = 240

/** The most items a scan reads in full. */
export const MAX_FULL_READS = 180

/** The places of the screen calls, 24 items a call. */
export const SCREEN_CALL_INDEXES: readonly number[] = Array.from({ length: 10 }, (_, i) => BRAND_SCAN_CALL.screens + i)

/** The places of the full read calls, 3 items a call. */
export const FULL_READ_CALL_INDEXES: readonly number[] = Array.from(
  { length: 60 },
  (_, i) => BRAND_SCAN_CALL.fullReads + i,
)

/** The places of the calls that sort the designs into looks, 12 designs a call. */
export const LOOKS_ASSIGN_CALL_INDEXES: readonly number[] = Array.from(
  { length: 20 },
  (_, i) => BRAND_SCAN_CALL.looksAssigns + i,
)

/** The places of the card calls, one a look, as many as a kit's most looks. */
export const LOOK_CARD_CALL_INDEXES: readonly number[] = Array.from(
  { length: 5 },
  (_, i) => BRAND_SCAN_CALL.lookCards + i,
)

/** The calls each stage of a brand scan may make, by their place in the job. */
export const BRAND_SCAN_STAGE_CALLS: Readonly<Record<BrandScanStage, readonly number[]>> = {
  site: [BRAND_SCAN_CALL.site],
  ads: [
    BRAND_SCAN_CALL.pageSearch,
    BRAND_SCAN_CALL.linkedinAds,
    BRAND_SCAN_CALL.pageAds,
    BRAND_SCAN_CALL.posts,
    ...SCREEN_CALL_INDEXES,
  ],
  reads: [...FULL_READ_CALL_INDEXES],
  looks: [
    BRAND_SCAN_CALL.families,
    BRAND_SCAN_CALL.looksGroup,
    ...LOOKS_ASSIGN_CALL_INDEXES,
    ...LOOK_CARD_CALL_INDEXES,
  ],
  core: [BRAND_SCAN_CALL.core],
}

/** Where a stage of a scan is. */
export const BrandScanStageState = z.enum(['waiting', 'running', 'done', 'failed'])
export type BrandScanStageState = z.infer<typeof BrandScanStageState>

/**
 * Where a brand's scan is: scanning is off (Dazbee has no scraper keys), the brand was never scanned, or its latest
 * scan is waiting, running, done or failed.
 */
export const BRAND_SCAN_STATES = ['off', 'none', 'waiting', 'running', 'done', 'failed'] as const

export const BrandScanState = z.enum(BRAND_SCAN_STATES)
export type BrandScanState = z.infer<typeof BrandScanState>

/** Why a scan failed: the website couldn't be read, or something else went wrong. */
export const BrandScanFailure = z.enum(['site', 'other'])
export type BrandScanFailure = z.infer<typeof BrandScanFailure>

/**
 * A brand's latest scan as the kit page and agents read it: its state, its job, each stage's state, how far it has got
 * as its page plays it (null before it reported any), why it failed, when it was asked for and ended, and when the
 * next scan may start (null when one may start now, or never while scanning is off).
 */
export const BrandScanStatus = z.object({
  state: BrandScanState,
  job: z.string().nullable(),
  stages: z.array(z.object({ stage: BrandScanStage, state: BrandScanStageState })),
  progress: BrandScanProgress.nullable(),
  failure: BrandScanFailure.nullable(),
  createdAt: z.iso.datetime().nullable(),
  endedAt: z.iso.datetime().nullable(),
  nextAt: z.iso.datetime().nullable(),
})
export type BrandScanStatus = z.infer<typeof BrandScanStatus>

/** Starts a scan of the brand's website; a website given, such as example.com, is saved as the brand's website first. */
export const StartBrandScan = z.object({ website: z.string().trim().min(1).max(MAX_URL_LENGTH).optional() })
export type StartBrandScan = z.infer<typeof StartBrandScan>

/**
 * Why a scan wasn't started: scanning is off, the brand has no website, it was scanned today or its workspace scanned
 * as many brands as it may today, its looks are being rebuilt, or saving its AI job was refused.
 */
export const BrandScanRefusal = z.union([
  z.enum(['off', 'no-website', 'brand-limit', 'workspace-limit', 'busy']),
  AiJobRefusal,
])
export type BrandScanRefusal = z.infer<typeof BrandScanRefusal>

/** A refused scan as the API answers it: why, in a sentence and as a refusal, and when the next may start. */
export const BrandScanRefused = z.object({
  error: z.string(),
  refusal: BrandScanRefusal,
  nextAt: z.iso.datetime().nullable(),
})
export type BrandScanRefused = z.infer<typeof BrandScanRefused>

/** Sets the brand's website, such as example.com, without scanning it. */
export const SetBrandWebsite = z.object({ website: z.string().trim().min(1).max(MAX_URL_LENGTH) })
export type SetBrandWebsite = z.infer<typeof SetBrandWebsite>

/** The brand's website as it is saved. */
export const BrandWebsite = z.object({ website: z.string() })
export type BrandWebsite = z.infer<typeof BrandWebsite>
