// How far a brand scan has got, as the kit page plays it: the step it is on, the site's colours and logo once it is
// read, the looks it found, and each item it collected, with what became of it: kept as a past ad, set aside, folded
// onto the design it repeats, or sorted into a look. The stored progress also holds where each picture it shows is
// kept, which the page never reads.
import { z } from 'zod'

/**
 * The steps of a brand scan as its page plays them, in order: the site read; the ads and posts collected; each
 * screened, kept or set aside; those kept read in full; their designs made more than once found; the designs grouped
 * into looks; and done.
 */
export const BRAND_SCAN_STEPS = ['site', 'collecting', 'screening', 'reading', 'folding', 'grouping', 'done'] as const

export const BrandScanStep = z.enum(BRAND_SCAN_STEPS)
export type BrandScanStep = z.infer<typeof BrandScanStep>

/**
 * One item a scan collected, as its page shows it: its key (where it came from and its id there), where it came from
 * (the same places as a past ad's), the place of its picture in the scan's pictures, its past ad once kept, whether it
 * was set aside, the past ad of the design it repeats once it is found to repeat one, and the place of the look its
 * design was sorted into.
 */
export const ScanTile = z.object({
  key: z.string(),
  source: z.enum(['meta', 'instagram', 'linkedin']),
  picture: z.number().int().nonnegative(),
  pastAdId: z.string().nullable(),
  setAside: z.boolean(),
  lead: z.string().nullable(),
  look: z.number().int().nonnegative().nullable(),
})
export type ScanTile = z.infer<typeof ScanTile>

/**
 * A scan's progress as its page reads it: its step, the site's colours as hex, the place of the site's logo in the
 * scan's pictures (null without one), the names of the looks its designs were sorted into, and each item collected, in
 * the order the scan screens them.
 */
export const BrandScanProgress = z.object({
  step: BrandScanStep,
  colours: z.array(z.string()),
  logo: z.number().int().nonnegative().nullable(),
  looks: z.array(z.string()),
  tiles: z.array(ScanTile),
})
export type BrandScanProgress = z.infer<typeof BrandScanProgress>

/** A scan's progress as its job stores it: with where each of its pictures is stored, by its place. */
export const StoredScanProgress = BrandScanProgress.extend({ pictures: z.array(z.string()) })
export type StoredScanProgress = z.infer<typeof StoredScanProgress>
