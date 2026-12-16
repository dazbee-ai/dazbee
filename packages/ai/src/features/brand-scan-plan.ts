// What a brand scan's first attempt plans its calls from, kept on its job so a retried attempt gives each call the
// same items again, in the same order, whatever was collected the second time.
import { z } from 'zod'

import { PastAdSource } from '@dazbee/schema'

import type { CollectedItem } from '../functions/types.ts'
import type { KeptPastAd } from './past-ads.ts'

/** A collected item as a scan's plan keeps it, whole, so a retried attempt needs nothing collected again. */
const PlannedItem = z.object({
  source: PastAdSource,
  sourceId: z.string(),
  picture: z.string(),
  link: z.string().nullable(),
  startedAt: z.coerce.date().nullable(),
  words: z.string(),
  pictures: z.array(z.string()),
  slides: z.number().int().nonnegative().default(0),
  daysRunning: z.number().nullable(),
  adType: z.string().nullable(),
  caption: z.string(),
  notes: z.string(),
})

/** A design as a scan's plan keeps it: its versions by their numbers among the past ads the families call looked at. */
export const PlannedDesign = z.object({ members: z.array(z.number().int().positive()), varies: z.array(z.string()) })
export type PlannedDesign = z.infer<typeof PlannedDesign>

/**
 * What a scan's first attempt planned its calls from, kept on its job: the items each screen call looks at by its call
 * index, and the items an earlier scan kept that were collected again; once planned, the past ads each full read call
 * reads, each with its item and its picture's stored original; and the past ads the families call looks at, each with
 * its picture's stored original, where it ran, its days running, its headline, its notes and, for a carousel, the
 * addresses of its next slides; and, once the families call has
 * answered or failed, the designs they make, each by its versions' numbers among those past ads, its lead first. A
 * retried attempt gives each call all of these again, in the same order.
 */
export const ScanPlan = z.object({
  screens: z.record(z.string(), z.array(PlannedItem)),
  keptBefore: z.array(PlannedItem),
  reads: z
    .record(z.string(), z.array(z.object({ item: PlannedItem, pastAdId: z.string(), pictureKey: z.string() })))
    .optional(),
  families: z
    .array(
      z.object({
        pastAdId: z.string(),
        pictureKey: z.string(),
        source: PastAdSource,
        daysRunning: z.number().nullable(),
        headline: z.string(),
        notes: z.string().default('none'),
        slides: z.array(z.string()).default([]),
      }),
    )
    .optional(),
  designs: z.array(PlannedDesign).optional(),
})
export type ScanPlan = z.infer<typeof ScanPlan>

/** A plan before anything is planned. */
export const NO_PLAN: ScanPlan = { screens: {}, keptBefore: [] }

/** The collected item `ad` was kept from, without what the scan added to it. */
export function collectedItemOf(ad: KeptPastAd): CollectedItem {
  const { source, sourceId, picture, link, startedAt, words, pictures, slides, daysRunning, adType, caption, notes } =
    ad
  return { source, sourceId, picture, link, startedAt, words, pictures, slides, daysRunning, adType, caption, notes }
}
