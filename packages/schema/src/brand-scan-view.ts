// What a brand's scans learned, as the kit page reads it beside the kit and corrects it: the brand's website, its
// brand profile, the site's fonts Dazbee doesn't have, the accounts found, the past ads kept and the Products feed.
import { z } from 'zod'

import { BrandAccounts } from './brand-accounts.ts'
import { BrandLooks, Look } from './brand-looks.ts'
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

/**
 * A design a scan kept, as the kit page shows it: its lead past ad's id and its picture's asset, where it ran, its link,
 * its days running for a paid ad, how many other versions of it were made, the look it is in, and whether the person
 * removed it.
 */
export const LookPastAdView = z.object({
  id: z.string(),
  assetId: z.string(),
  source: PastAdSource,
  link: z.string().nullable(),
  daysRunning: z.number().int().nullable(),
  repeats: z.number().int().nonnegative(),
  lookId: z.string().nullable(),
  removed: z.boolean(),
})
export type LookPastAdView = z.infer<typeof LookPastAdView>

/**
 * The brand's looks as the kit page reads them: the kit's brand core and looks, without where their sheets are stored,
 * null before a scan wrote them; every design its scans kept and read in full, the longest-running first, the removed
 * ones too, so they can be put back; and whether a rebuild of the looks is going, with when the next may start once the
 * day's rebuilds are used (null when one may start now).
 */
export const KitLooksView = z.object({
  looks: BrandLooks.extend({ looks: z.array(Look.omit({ sheetKey: true })) }).nullable(),
  designs: z.array(LookPastAdView),
  rebuild: z.object({ going: z.boolean(), nextAt: z.iso.datetime().nullable() }),
})
export type KitLooksView = z.infer<typeof KitLooksView>

/** Switches a look off, so no plan uses it, or back on. */
export const SetLookOff = z.object({ off: z.boolean() })
export type SetLookOff = z.infer<typeof SetLookOff>

/** Removes a past ad, with the other versions of a design it leads, from every later profile, or puts it back. */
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
