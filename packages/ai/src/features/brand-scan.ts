// The brand scan: the brand's website scraped, then its brand profile written from what the site gave. The site's
// branding fills the kit's empty logo, colours and fonts as soon as it is read, and the profile's voice the kit's
// empty voice. The scan stands on both calls: without its site or its profile the scan fails, keeping what the site
// filled. Every call is free to the workspace.
import { BRAND_SCAN_CALL, BrandProfileAnswer, type BrandScanInput, type CallOutput } from '@dazbee/schema'

import { profileCall } from '../functions/brand-profile.ts'
import { siteCall, type SiteRead, siteReadOf } from '../functions/site-scrape.ts'
import { fillKitFromSite, writeProfile } from './brand-scan-kit.ts'
import type { AiFeatureDef } from './types.ts'

/** Why a scan fails when its site's scrape gave no page to read. */
export const SITE_UNREADABLE = 'the website gave no page to read'

/** Why a scan fails when its profile call's answer isn't a profile. */
const PROFILE_UNREADABLE = 'the brand profile answer could not be read'

/** A brand scan: its site first, then its profile from the site. */
export const brandScan: AiFeatureDef<BrandScanInput> = {
  shape: () => ({ count: 1, reference: false }),
  stages: () => [
    [
      {
        index: BRAND_SCAN_CALL.site,
        fn: 'site-scrape',
        standsOn: true,
        unusable: (output) => (readable(output) ? null : SITE_UNREADABLE),
        build: ({ input }) => siteCall(input.website),
        held: () => siteCall('https://example.com'),
      },
    ],
    [
      {
        index: BRAND_SCAN_CALL.profile,
        fn: 'brand-profile',
        standsOn: true,
        unusable: (output) => (profileOf(output) ? null : PROFILE_UNREADABLE),
        build({ input, answers, prompt }) {
          const site = siteOf(answers.get(BRAND_SCAN_CALL.site))
          return site ? profileCall(input.name, input.website, site, prompt) : null
        },
        held: () => ({ kind: 'text', instructions: '', prompt: '', pictures: [] }),
      },
    ],
  ],
  name: (_on, input) => input.name,
  async kept(on, input, index, output) {
    const brand = { id: input.brandId, name: input.name }
    try {
      const site = index === BRAND_SCAN_CALL.site ? siteOf(output) : null
      const profile = index === BRAND_SCAN_CALL.profile ? profileOf(output) : null
      if (site) await fillKitFromSite(on, brand, site)
      if (profile) await writeProfile(on, brand, profile)
    } catch (error) {
      // A made call stays made: its write into the kit is left out, and the scan goes on.
      console.error(JSON.stringify({ msg: 'brand scan write left out', brand: brand.id, index, error: String(error) }))
    }
  },
}

/** The profile call's answer, when it is one. */
function profileOf(output: CallOutput | undefined): BrandProfileAnswer | null {
  if (output?.kind !== 'text') return null
  const answer = BrandProfileAnswer.safeParse(output.json)
  return answer.success ? answer.data : null
}

/** What the site scrape's output read of the site, when it read one. */
function siteOf(output: CallOutput | undefined): SiteRead | null {
  const site = output ? siteReadOf(output) : null
  return site && readable(site) ? site : null
}

/** Whether the site gave a page with words or branding to read. */
function readable(output: CallOutput | SiteRead): boolean {
  const site = 'kind' in output ? siteReadOf(output) : output
  return Boolean(site && (site.markdown.trim() || site.brandName || Object.keys(site.colors).length > 0))
}
