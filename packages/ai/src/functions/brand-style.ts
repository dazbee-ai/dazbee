// The brand style: how a brand's own ads look, read from the pictures of its past ads, each beside its ad read, with
// counts of what the reads found. It is free to the workspace: the call log keeps what it really cost.
import { type AdRead, answerSchema, BrandStyleAnswer, type CallInput, STYLE_MAX_ADS } from '@dazbee/schema'

import { BRAND_STYLE_PROMPT } from '../prompts/brand/brand-style.ts'
import type { AiFunctionDef } from './types.ts'

/** One past ad the style reads: its picture's stored key and its ad read. */
export interface StyleAd {
  pictureKey: string
  read: AdRead
}

/** What the style is told of the brand beside its ads: the colours and fonts its kit or site holds. */
export interface StyleBrand {
  colors: string[]
  fonts: string[]
}

export const brandStyle: AiFunctionDef = {
  kind: 'text',
  prompt: BRAND_STYLE_PROMPT,
  answer: BrandStyleAnswer,
  ceiling: 12_000,
  // It reads every picture with some reasoning: about a minute.
  timeoutMs: 240_000,
  presets: {
    // About 22,000 tokens in and 3,700 out for 25 ads, in about a minute.
    terra: {
      model: 'gpt-6.1-terra',
      settings: { effort: 'medium', tier: 'standard' },
      guess: { cost: 6_000_000n, seconds: 90 },
    },
  },
  fixedCharge: () => 0n,
}

/** The style call of the brand's past ads `ads`, numbered from 1 in their order, at most STYLE_MAX_ADS. */
export function styleCall(ads: readonly StyleAd[], brand: StyleBrand, instructions: string): CallInput {
  const read = ads.slice(0, STYLE_MAX_ADS)
  const lines = [
    `The brand: colours ${brand.colors.join(', ') || 'none found'}; fonts ${brand.fonts.join(', ') || 'none found'}.`,
    '',
    'Counts across its ads:',
    ...counts(read.map((ad) => ad.read)),
    '',
    'Its ads, each a picture with notes:',
  ]
  return {
    kind: 'text',
    instructions,
    prompt: lines.join('\n'),
    pictures: read.map((ad) => ad.pictureKey),
    labels: read.map((ad, i) => `Ad ${i + 1}: ${JSON.stringify(notes(ad.read))}`),
    schema: answerSchema(BrandStyleAnswer),
  }
}

/** What the style is told of one ad beside its picture: the read's design fields that hold something. */
function notes(read: AdRead): Record<string, unknown> {
  const fields = {
    adKind: read.adKind,
    layout: read.layout,
    typeStyle: read.typeStyle,
    colours: read.colours,
    devices: read.devices,
    textAmount: read.textAmount,
    cta: read.cta,
    headline: read.headline,
    productView: read.productView,
    look: read.look,
    people: read.people,
  }
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => (Array.isArray(value) ? value.length > 0 : Boolean(value))),
  )
}

/** The counts the style is given, so it never guesses how often a thing appears. */
function counts(reads: readonly AdRead[]): string[] {
  const n = reads.length
  const tally = (of: (read: AdRead) => string) => {
    const seen = new Map<string, number>()
    for (const read of reads) {
      const value = of(read) || 'none'
      seen.set(value, (seen.get(value) ?? 0) + 1)
    }
    return [...seen]
      .sort((a, b) => b[1] - a[1])
      .map(([value, count]) => `${value} ${count}`)
      .join(', ')
  }
  return [
    `- Ads: ${n}`,
    `- With a call to action: ${reads.filter((read) => read.cta.trim()).length} of ${n}`,
    `- Text amount: ${tally((read) => read.textAmount)}`,
    `- Look: ${tally((read) => read.look)}`,
    `- Product view: ${tally((read) => read.productView)}`,
  ]
}
