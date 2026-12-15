// The brand profile: what the AI knows about a brand in words, written from its website's text and branding. It is
// free to the workspace: the call log keeps what it really cost.
import { answerSchema, BrandProfileAnswer, type CallInput } from '@dazbee/schema'

import { BRAND_PROFILE_PROMPT } from '../prompts/brand/brand-profile.ts'
import type { SiteRead } from './site-scrape.ts'
import type { AiFunctionDef } from './types.ts'

/** The most characters of the site's page text the profile reads. */
const PAGE_TEXT = 7000

export const brandProfile: AiFunctionDef = {
  kind: 'text',
  prompt: BRAND_PROFILE_PROMPT,
  answer: BrandProfileAnswer,
  ceiling: 8000,
  // The profile is written after some reasoning, as long as the brand profile spike's took: 31 s.
  timeoutMs: 180_000,
  presets: {
    // The brand profile spike's: about 7,700 tokens in and 1,700 out, in 31 s.
    terra: {
      model: 'gpt-6.1-terra',
      settings: { effort: 'low', tier: 'standard' },
      guess: { cost: 1_840_000n, seconds: 35 },
    },
  },
  fixedCharge: () => 0n,
}

/** The profile call of the brand `name`, from what its site at `website` gave. */
export function profileCall(name: string, website: string, site: SiteRead, instructions: string): CallInput {
  const read = {
    brand_name: site.brandName,
    colors: site.colors,
    fonts: site.fonts,
    personality: site.personality,
    title: site.title,
    description: site.description,
    language: site.language,
    page_text: site.markdown.slice(0, PAGE_TEXT),
  }
  return {
    kind: 'text',
    instructions,
    prompt: [
      `Brand: ${name} (${website})`,
      `Website:\n${JSON.stringify(read)}`,
      'Ads running now: none read.',
      'Social posts: none read.',
    ].join('\n\n'),
    pictures: [],
    schema: answerSchema(BrandProfileAnswer),
  }
}
