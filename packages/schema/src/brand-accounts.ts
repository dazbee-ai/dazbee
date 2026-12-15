// A brand's accounts: its Instagram, its Facebook page and its LinkedIn company, as the latest brand scan found them
// from the brand's own website, and as the person corrected them, which every scan reads before what it finds.
import { z } from 'zod'

import { MAX_URL_LENGTH } from './api.ts'

/** The accounts a brand scan reads. */
export const BRAND_ACCOUNT_KINDS = ['instagram', 'facebook', 'linkedin'] as const

export const BrandAccountKind = z.enum(BRAND_ACCOUNT_KINDS)
export type BrandAccountKind = z.infer<typeof BrandAccountKind>

/** One account: its link, and its own id and name where the scan knows them, such as a Facebook page's. */
export const BrandAccount = z.object({
  link: z.url({ protocol: /^https?$/ }).max(MAX_URL_LENGTH),
  id: z.string().min(1).max(100).optional(),
  name: z.string().max(200).optional(),
})
export type BrandAccount = z.infer<typeof BrandAccount>

/** The accounts a scan found, null for one it found none of. */
export const FoundAccounts = z.object({
  instagram: BrandAccount.nullable(),
  facebook: BrandAccount.nullable(),
  linkedin: BrandAccount.nullable(),
})
export type FoundAccounts = z.infer<typeof FoundAccounts>

/**
 * A brand's accounts as its brand kit keeps them: what the latest scan found, and the person's corrections, each an
 * account or null for one the brand doesn't have; an account not corrected is left out.
 */
export const BrandAccounts = z.object({
  found: FoundAccounts,
  corrected: z.object({
    instagram: BrandAccount.nullable().optional(),
    facebook: BrandAccount.nullable().optional(),
    linkedin: BrandAccount.nullable().optional(),
  }),
})
export type BrandAccounts = z.infer<typeof BrandAccounts>

/** No accounts found, and none corrected. */
export const NO_ACCOUNTS: BrandAccounts = {
  found: { instagram: null, facebook: null, linkedin: null },
  corrected: {},
}
