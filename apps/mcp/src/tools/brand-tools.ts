// The tool that scans a brand's website: the API saves the link as the brand's website and starts the scan, which
// fills the brand kit's empty roles and writes the brand's looks and brand core; without a link the tool answers how the latest
// scan went, starting one when the brand was never scanned.
import { z } from 'zod'

import { type BrandScanStatus, StartBrandScan } from '@dazbee/schema'

import { ApiRefusal } from '../api.ts'
import { defineTool, type Tool, ToolRefusal, WithNotes } from './define-tool.ts'
import { BrandId, viewOnly } from './workspace-tools.ts'

export const BRAND_TOOLS: Tool[] = [
  defineTool({
    name: 'brand_from_website',
    title: 'Scan a brand’s website into its kit',
    description:
      'With a link, saves it as the brand’s website and starts a scan of it, which fills the brand kit’s empty roles (the logo, added to the brand’s images, the colours Primary, Secondary, Accent, Background and Text, and the fonts Heading and Body), sorts the designs of the brand’s ads and posts into looks and writes the brand’s brand core; it never changes what the person set. The scan runs for a few minutes. Without a link, it answers how the brand’s latest scan went, and starts one of the website the brand has when it was never scanned. A brand is scanned once a day; a failed scan may be started again with its link. Needs an access that edits, from a member who may edit the kit.',
    readOnly: false,
    openWorld: true,
    input: z.object({
      brand: BrandId,
      link: StartBrandScan.shape.website
        .unwrap()
        .optional()
        .describe(
          'The website’s address, such as example.com or https://example.com/; left out, the one the brand has',
        ),
    }),
    run: async ({ brand, link }, { api }) => {
      let status: BrandScanStatus
      try {
        const latest = link === undefined ? await api.brandScan(brand) : null
        status =
          latest && latest.state !== 'none'
            ? latest
            : await api.startBrandScan(brand, link === undefined ? {} : { website: link })
      } catch (error) {
        if (!(error instanceof ApiRefusal) || error.status !== 429) throw viewOnly(error, 'scan the brand’s website')
        throw new ToolRefusal(limitRefusal(error.message, link, (await api.brandScan(brand)).nextAt))
      }
      const stages = Object.fromEntries(status.stages.map(({ stage, state }) => [stage, state]))
      return new WithNotes(
        {
          state: status.state,
          stages,
          failure: status.failure,
          startedAt: status.createdAt,
          endedAt: status.endedAt,
          nextScanAt: status.nextAt,
        },
        scanNotes(status),
      )
    },
  }),
]

/** What an agent is told of a scan refused for the day's limits: nothing saved or started, and when to try again. */
function limitRefusal(message: string, link: string | undefined, nextAt: string | null): string {
  const saved = link === undefined ? 'No scan was started' : 'The link wasn’t saved and no scan was started'
  const next = nextAt ? `the next scan may start at ${nextAt}` : 'a scan may start again tomorrow'
  return `${sentence(message)} ${saved}; ${next}. Call brand_from_website without the link to see the latest scan.`
}

/** `text` ending as a sentence. */
function sentence(text: string): string {
  return /[.?!]$/.test(text) ? text : `${text}.`
}

/** What an agent is told of a scan in `status`. */
function scanNotes(status: BrandScanStatus): string[] {
  switch (status.state) {
    case 'waiting':
    case 'running':
      return [
        'The scan reads the site and the brand’s ads and posts, fills the kit’s empty roles, sorts the brand’s designs into looks and writes its brand core. Call brand_from_website again for this brand, without the link, in a few minutes to see how it went.',
      ]
    case 'done':
      return [
        'The scan is done: the brand kit’s empty roles were filled from the site, and the brand’s looks and brand core were written.',
      ]
    case 'failed':
      return status.failure === 'site'
        ? ['Dazbee couldn’t read the site; ask the person for their logo, brand colours and fonts instead.']
        : ['The scan read the site but failed after; call brand_from_website again with the link to scan once more.']
    case 'off':
      return [
        'Website scans are off on this Dazbee server, so trying again won’t help; ask the person for their logo, brand colours and fonts instead.',
      ]
    default:
      return []
  }
}
