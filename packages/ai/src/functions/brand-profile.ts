// The brand profile: what the AI knows about a brand in words, written from its website's text and branding, the
// reads of its ads and posts, and its accounts. It is free to the workspace: the call log keeps what it really cost.
import {
  type AdRead,
  answerSchema,
  type BrandAccount,
  BrandProfileAnswer,
  type CallInput,
  type FoundAccounts,
  type PastAdSource,
} from '@dazbee/schema'

import { BRAND_PROFILE_PROMPT } from '../prompts/brand/brand-profile.ts'
import type { SiteRead } from './site-scrape.ts'
import type { AiFunctionDef } from './types.ts'

/** What the profile is written from beside the site: the reads of the past ads from each place, and the accounts. */
export interface ProfileSources {
  reads: Record<PastAdSource, AdRead[]>
  accounts: FoundAccounts
}

/** The most characters of the site's page text the profile reads. */
const PAGE_TEXT = 7000

/** Where each place's ads run, as the profile is told. */
const AD_PLACES = { meta: 'Meta', linkedin: 'LinkedIn' } as const

export const brandProfile: AiFunctionDef = {
  kind: 'text',
  prompt: BRAND_PROFILE_PROMPT,
  answer: BrandProfileAnswer,
  ceiling: 8000,
  // The profile is written after some reasoning: about half a minute.
  timeoutMs: 180_000,
  presets: {
    // About 7,700 tokens in and 1,700 out, in about 31 s.
    terra: {
      model: 'gpt-6.1-terra',
      settings: { effort: 'low', tier: 'standard' },
      guess: { cost: 1_840_000n, seconds: 35 },
    },
  },
  fixedCharge: () => 0n,
}

/**
 * The profile call of the brand `name`, from what its site at `website` gave, the reads of its past ads still running
 * and its posts, and its accounts.
 */
export function profileCall(
  name: string,
  website: string,
  site: SiteRead,
  { reads, accounts }: ProfileSources,
  instructions: string,
): CallInput {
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
  let counted = 0
  const ads = (['meta', 'linkedin'] as const).flatMap((place) => {
    if (reads[place].length === 0) return []
    const notes = reads[place].map((each) => ({ note: `ad ${++counted}`, ...each }))
    const order = place === 'meta' ? ', longest-running first' : ''
    return [`Ads running now on ${AD_PLACES[place]} (notes of ${notes.length}${order}):\n${JSON.stringify(notes)}`]
  })
  const posts = reads.instagram.map((each, i) => ({ note: `post ${i + 1}`, ...each }))
  return {
    kind: 'text',
    instructions,
    prompt: [
      `Brand: ${name} (${website})`,
      `Website:\n${JSON.stringify(read)}`,
      ...(ads.length > 0 ? ads : ['Ads running now: none read.']),
      posts.length > 0
        ? `Instagram posts (notes of ${posts.length}, those that sell with the product in the picture first):\n${JSON.stringify(posts)}`
        : 'Social posts: none read.',
      `Accounts: ${accountsLine(accounts)}`,
    ].join('\n\n'),
    pictures: [],
    schema: answerSchema(BrandProfileAnswer),
  }
}

/** The brand's accounts in a line, each by its name or link, or none. */
function accountsLine(accounts: FoundAccounts): string {
  const named = (label: string, account: BrandAccount | null) =>
    account ? [`${label} ${account.name ? `${account.name} (${account.link})` : account.link}`] : []
  const lines = [
    ...named('Instagram', accounts.instagram),
    ...named('Facebook page', accounts.facebook),
    ...named('LinkedIn', accounts.linkedin),
  ]
  return lines.length > 0 ? lines.join('; ') : 'none found.'
}
