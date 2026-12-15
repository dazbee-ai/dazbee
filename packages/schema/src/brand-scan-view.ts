// What a brand's scans learned, as the kit page reads it beside the kit and corrects it: the brand's website, its
// brand profile, the site's fonts Dazbee doesn't have, the accounts found, the past ads kept and the Products feed.
import { z } from 'zod'

import { BrandAccounts } from './brand-accounts.ts'
import { BrandProfile, BrandScanRefused, BrandScanStatus } from './brand-profile.ts'
import { PastAdSource } from './past-ads.ts'

/** A past ad as the kit page shows it: its picture's asset, where it came from, its link and when it started. */
export const PastAdView = z.object({
  id: z.string(),
  assetId: z.string(),
  source: PastAdSource,
  link: z.string().nullable(),
  startedAt: z.iso.datetime().nullable(),
})
export type PastAdView = z.infer<typeof PastAdView>

/**
 * The brand's website and what its scans learned: the brand profile, null before a scan wrote one; the site's fonts
 * Dazbee's font catalog doesn't have, for the person to upload; the accounts found and corrected, null before both;
 * the past ads kept, longest-running first, without those the person removed; and the Products feed a scan made, by
 * its id and how many products it holds, null when there is none.
 */
export const BrandProfileView = z.object({
  website: z.string().nullable(),
  profile: BrandProfile.nullable(),
  unmatchedFonts: z.array(z.string()),
  accounts: BrandAccounts.nullable(),
  pastAds: z.array(PastAdView),
  productsFeed: z.object({ id: z.string(), products: z.number().int().nonnegative() }).nullable(),
})
export type BrandProfileView = z.infer<typeof BrandProfileView>

/** Removes a past ad from every later profile, or puts it back. */
export const SetPastAdRemoved = z.object({ removed: z.boolean() })
export type SetPastAdRemoved = z.infer<typeof SetPastAdRemoved>

/** A person's correction of an account: its link, such as instagram.com/brand, or null for one the brand doesn't have. */
export const CorrectAccount = z.object({ link: z.string().trim().min(1).max(2048).nullable() })
export type CorrectAccount = z.infer<typeof CorrectAccount>

/** A stored correction: the accounts as they then are, and the Refresh it started, or why none started and until when. */
export const AccountCorrected = z.object({
  accounts: BrandAccounts,
  scan: BrandScanStatus.nullable(),
  refused: BrandScanRefused.nullable(),
})
export type AccountCorrected = z.infer<typeof AccountCorrected>
