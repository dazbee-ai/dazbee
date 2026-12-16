// The site scrape: a brand's website read by Firecrawl, as its page's text, its links, its branding (logo, colours and
// fonts) and a screenshot. It is free to the workspace: the call log keeps what it really cost.
import { z } from 'zod'

import type { CallInput, CallOutput } from '@dazbee/schema'

import type { AiFunctionDef } from './types.ts'

/** What a site scrape read of a website, every part of Firecrawl's answer it may lack left empty. */
export interface SiteRead {
  /** The page's address after its redirects. */
  url: string | null
  /** The HTTP status the site answered the page with, when Firecrawl says. */
  status: number | null
  title: string | null
  description: string | null
  language: string | null
  /** The page's text, as markdown. */
  markdown: string
  /** Every link on the page. */
  links: string[]
  brandName: string | null
  /** The site's logo, a link to a picture. */
  logo: string | null
  /** The site's colours by Firecrawl's name for each, such as primary or textPrimary, as CSS colours. */
  colors: Record<string, string>
  /** The site's fonts, each with the role Firecrawl gives it, such as heading or body. */
  fonts: { family: string; role: string | null }[]
  /** What Firecrawl says of the brand's personality, as it gave it. */
  personality: unknown
  /** Firecrawl's branding as it gave it: its colours, fonts, personality and logo, each null when it gave none. */
  branding: { colors: unknown; fonts: unknown; personality: unknown; logo: unknown }
}

/** A text Firecrawl may give in some other shape, or not at all. */
const Text = z.string().nullish().catch(null)

/** The parts of Firecrawl's answer a site read takes, each part read on its own, so one odd part loses only itself. */
const FirecrawlPage = z.object({
  markdown: Text,
  links: z.array(z.string()).nullish().catch(null),
  metadata: z
    .object({
      title: z
        .union([z.string(), z.array(z.string())])
        .nullish()
        .catch(null),
      description: z
        .union([z.string(), z.array(z.string())])
        .nullish()
        .catch(null),
      language: z
        .union([z.string(), z.array(z.string())])
        .nullish()
        .catch(null),
      url: Text,
      sourceURL: Text,
      statusCode: z.number().nullish().catch(null),
    })
    .nullish()
    .catch(null),
  branding: z
    .object({
      brandName: Text,
      logo: Text,
      images: z.object({ logo: Text }).nullish().catch(null),
      colors: z.record(z.string(), z.unknown()).nullish().catch(null),
      fonts: z
        .array(z.object({ family: Text, role: Text }).catch({ family: null, role: null }))
        .nullish()
        .catch(null),
      typography: z
        .object({ fontFamilies: z.record(z.string(), z.unknown()).nullish().catch(null) })
        .nullish()
        .catch(null),
      personality: z.unknown().optional(),
    })
    .nullish()
    .catch(null),
})

/** Firecrawl's branding in an answer, read as it gave it. */
const RawBranding = z
  .object({ branding: z.record(z.string(), z.unknown()).nullish().catch(null) })
  .catch({ branding: null })

export const siteScrape: AiFunctionDef = {
  kind: 'scrape',
  presets: {
    // One credit a site: US$0.0038 with 18% GST at ₹96.31.
    'firecrawl-v2': {
      model: 'firecrawl-scrape-v2',
      settings: {
        formats: ['markdown', 'links', 'branding', { type: 'screenshot', fullPage: false }],
        onlyMainContent: false,
      },
      guess: { cost: 431_854n, seconds: 20 },
    },
  },
  fixedCharge: () => 0n,
}

/** The scrape of the website at `website`. */
export function siteCall(website: string): CallInput {
  return { kind: 'scrape', target: website }
}

/** What a site scrape's output read of the site; null for an output that is no scrape's answer. */
export function siteReadOf(output: CallOutput): SiteRead | null {
  if (output.kind !== 'text') return null
  const page = FirecrawlPage.safeParse(output.json)
  if (!page.success) return null
  const { markdown, links, metadata, branding } = page.data
  const first = (value: string | string[] | null | undefined) => (Array.isArray(value) ? value[0] : value) ?? null
  const fonts = (branding?.fonts ?? []).flatMap(({ family, role }) => (family ? [{ family, role: role ?? null }] : []))
  // A family the typography names for a role, when the fonts list doesn't name it.
  for (const [role, family] of Object.entries(branding?.typography?.fontFamilies ?? {})) {
    if (typeof family === 'string' && family && !fonts.some((font) => font.role === role)) fonts.push({ family, role })
  }
  const colors = Object.fromEntries(
    Object.entries(branding?.colors ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  )
  return {
    url: metadata?.url ?? metadata?.sourceURL ?? null,
    status: metadata?.statusCode ?? null,
    title: first(metadata?.title),
    description: first(metadata?.description),
    language: first(metadata?.language),
    markdown: markdown ?? '',
    links: links ?? [],
    brandName: branding?.brandName ?? null,
    logo: branding?.logo ?? branding?.images?.logo ?? null,
    colors,
    fonts,
    personality: branding?.personality ?? null,
    branding: rawBranding(output.json),
  }
}

/** Firecrawl's branding in the answer `json`: its colours, fonts, personality and logo as it gave them, or null. */
function rawBranding(json: unknown): SiteRead['branding'] {
  const given = RawBranding.parse(json).branding ?? {}
  const { colors = null, fonts = null, personality = null, logo = null } = given
  return { colors, fonts, personality, logo }
}
