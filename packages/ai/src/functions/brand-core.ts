// The brand core call: what the brand is, sells and sounds like, written from its website and the words of its own ads
// and posts, with its logo, as the brand kit lab wrote it (`docs/spike/brand-kit-lab/kit.py`, step 7): the site's
// branding and page, then the words of its paid ads, longest running first, then of its posts, each item's caption and
// the words on its picture. It is free to the workspace: the call log keeps what it really cost.
import { answerSchema, BrandCore, type CallInput, type CallOutput, type PastAdSource } from '@dazbee/schema'

import { weightOf } from '../features/brand-looks.ts'
import { BRAND_CORE_PROMPT } from '../prompts/brand/brand-core.ts'
import { spacedJson } from './look-card.ts'
import type { SiteRead } from './site-scrape.ts'
import type { AiFunctionDef } from './types.ts'

/** The most characters of the site's page, of an item's caption and of the words on its picture the call reads. */
const PAGE_TEXT = 12_000
const ITEM_TEXT = 300

/** The most paid ads and posts the call reads the words of. */
const MAX_ADS = 40
const MAX_POSTS = 50

/** The logo's side and detail. */
const LOGO_VIEW = { side: 768, detail: 'high' } as const

/** The characters Python's `repr` escapes: controls, format characters, surrogates, private use, unassigned, spaces. */
const NOT_PRINTED = /^[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]$/u

/** A kept past ad the core reads the words of: where it ran, its days running, its caption and the words on it. */
export interface CoreItem {
  source: PastAdSource
  daysRunning: number | null
  caption: string
  texts: readonly string[]
}

export const brandCore: AiFunctionDef = {
  kind: 'text',
  prompt: BRAND_CORE_PROMPT,
  answer: BrandCore,
  ceiling: 8000,
  // The core is written after a little reasoning: under a minute.
  timeoutMs: 180_000,
  presets: {
    // About 20,000 tokens in with the logo and 2,000 out.
    terra: {
      model: 'gpt-6.1-terra',
      settings: { effort: 'low', tier: 'standard' },
      guess: { cost: 3_400_000n, seconds: 45 },
    },
  },
  fixedCharge: () => 0n,
}

/**
 * The core call of the brand `name` at `website`, from what its site gave, `items`, its kept past ads with a full read
 * in the order they were collected, and `logo`, its logo's stored PNG, when it has one.
 */
export function coreCall(
  { name, website }: { name: string; website: string },
  site: SiteRead,
  items: readonly CoreItem[],
  logo: string | null,
  instructions: string,
): CallInput {
  const words = (item: CoreItem) => {
    const texts = item.texts.join(' / ')
    const head = item.source === 'instagram' ? 'post' : 'ad'
    return (
      `- ${head}: caption ${pythonRepr(codePoints(item.caption, ITEM_TEXT))}` +
      (texts ? ` | on the picture: ${pythonRepr(codePoints(texts, ITEM_TEXT))}` : '')
    )
  }
  // Sorted by weight alone, keeping the order collected between equals.
  const ads = items
    .filter((item) => item.source !== 'instagram')
    .map((item, at) => ({ item, at }))
    .sort((a, b) => weightOf(b.item) - weightOf(a.item) || a.at - b.at)
    .map(({ item }) => item)
  const posts = items.filter((item) => item.source === 'instagram')
  const text = [
    `Brand: ${name}, ${website}`,
    `Site branding: ${spacedJson(site.branding)}`,
    `Site page:\n${codePoints(site.markdown, PAGE_TEXT)}`,
    `Words of its paid ads, longest running first (${ads.length}):\n${ads.slice(0, MAX_ADS).map(words).join('\n')}`,
    `Words of its posts (${posts.length}):\n${posts.slice(0, MAX_POSTS).map(words).join('\n')}`,
  ].join('\n\n')
  return {
    kind: 'text',
    instructions,
    prompt: logo ? `${text}\n\nThe logo image from the site is attached.` : text,
    pictures: logo ? [logo] : [],
    ...(logo ? { views: [LOGO_VIEW] } : {}),
    schema: answerSchema(BrandCore),
  }
}

/** The core the answer gives; none for one that isn't a core. */
export function coreOf(output: CallOutput | undefined): BrandCore | null {
  if (output?.kind !== 'text') return null
  const answer = BrandCore.safeParse(output.json)
  return answer.success ? answer.data : null
}

/** The first `count` characters of `text`, counted as Python counts them, by code point. */
function codePoints(text: string, count: number): string {
  return Array.from(text).slice(0, count).join('')
}

/**
 * `text` as Python's `repr` writes a string, as the lab put each caption into the call: in single quotes, or double
 * quotes when it holds a single quote and no double one, with a backslash, the quote, a tab, a line end and each
 * character Python doesn't print escaped.
 */
export function pythonRepr(text: string): string {
  const quote = text.includes("'") && !text.includes('"') ? '"' : "'"
  const named: Record<string, string> = { '\\': '\\\\', '\t': '\\t', '\n': '\\n', '\r': '\\r', [quote]: `\\${quote}` }
  let out = ''
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (named[char]) out += named[char]
    else if (char !== ' ' && NOT_PRINTED.test(char)) {
      const hex = code.toString(16)
      out +=
        code < 0x100
          ? `\\x${hex.padStart(2, '0')}`
          : code < 0x10000
            ? `\\u${hex.padStart(4, '0')}`
            : `\\U${hex.padStart(8, '0')}`
    } else out += char
  }
  return `${quote}${out}${quote}`
}
