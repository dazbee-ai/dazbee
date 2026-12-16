// The card call: one look's rules and the kinds of design inside it, written from every design of the look, as the
// brand kit lab wrote them: the clearest and most proven designs first at 1024 px in high detail with their notes and
// full reads, each repeated one with two more of its versions and the first two carousels with their next slides, then
// the rest small. It is free to the workspace: the call log keeps what it really cost.
import {
  answerSchema,
  type CallInput,
  type CallOutput,
  type FullRead,
  LookCardAnswer,
  MAX_TEXT_PICTURES,
  type PastAdSource,
  type PictureView,
} from '@dazbee/schema'

import { LOOK_CARD_PROMPT } from '../prompts/brand/look-card.ts'
import type { AiFunctionDef } from './types.ts'

/** How many of a look's designs the card call shows in full detail with their notes read; the rest are shown small. */
export const CARD_PICTURES = 12

/** How many more versions of a repeated design the card call is shown. */
export const MORE_VERSIONS = 2

/** How many carousels the card call is shown the next slides of, and how many of each. */
export const CARD_CAROUSELS = 2
export const MORE_SLIDES = 2

/** The side and detail of the pictures shown in full, and of those shown small. */
const FULL_VIEW = { side: 1024, detail: 'high' } as const
const SMALL_VIEW = { side: 384, detail: 'low' } as const

/**
 * A design the card call is shown: where its lead ran, its lead's notes and full read, how many versions it has and what
 * varies between them, its lead's stored picture, up to `MORE_VERSIONS` of its other versions' stored pictures, and its
 * lead's next slides when it is one of the carousels shown so.
 */
export interface CardDesign {
  source: PastAdSource
  notes: string
  fullRead: FullRead
  versions: number
  varies: readonly string[]
  picture: string
  others: readonly string[]
  slides: readonly string[]
}

/** The look a card is written of: its name, what makes it, and how many of its designs have each strength of backdrop. */
export interface CardLook {
  name: string
  whatMakesIt: string
  backdrops: Readonly<Record<string, number>>
}

export const lookCard: AiFunctionDef = {
  kind: 'text',
  prompt: LOOK_CARD_PROMPT,
  answer: LookCardAnswer,
  ceiling: 16_000,
  // It looks at every design of the look with some reasoning: a couple of minutes for a big look.
  timeoutMs: 300_000,
  presets: {
    // Up to about 40 pictures at 1024 px in high detail and the rest small, about 30,000 tokens in and 5,000 out with
    // reasoning.
    terra: {
      model: 'gpt-6.1-terra',
      settings: { effort: 'medium', tier: 'standard' },
      guess: { cost: 9_000_000n, seconds: 120 },
    },
  },
  fixedCharge: () => 0n,
}

/** The card call of the look `look` of the brand `brand`, from `designs`, its designs numbered from 1 in their order. */
export function cardCall(
  brand: string,
  look: CardLook,
  designs: readonly CardDesign[],
  instructions: string,
): CallInput {
  const ads = designs.filter((design) => design.source !== 'instagram').length
  const measured = Object.entries(look.backdrops)
    .map(([strength, count]) => `${count} ${strength}`)
    .join(', ')
  const shown = designs.flatMap((design, i): { key: string; label: string; view: PictureView }[] => {
    const item = `Item ${i + 1}`
    const made = design.versions > 1 ? `; made ${design.versions} times (${design.varies.join(', ')})` : ''
    if (i >= CARD_PICTURES)
      return [{ key: design.picture, label: `${item} (${design.notes}${made})`, view: SMALL_VIEW }]
    return [
      {
        key: design.picture,
        label: `${item} (${design.notes}${made}). Notes read from it: ${spacedJson(design.fullRead)}`,
        view: FULL_VIEW,
      },
      ...design.others.slice(0, MORE_VERSIONS).map((key) => ({
        key,
        label: `${item}, the same design again (${design.varies.join(', ')})`,
        view: FULL_VIEW,
      })),
      ...design.slides
        .slice(0, MORE_SLIDES)
        .map((key, j) => ({ key, label: `${item}, slide ${j + 2}`, view: FULL_VIEW })),
    ]
  })
  // A look of nearly every design of a big brand would pass the most pictures a call reads: its last are left out.
  const sent = shown.slice(0, MAX_TEXT_PICTURES)
  return {
    kind: 'text',
    instructions,
    prompt:
      `Brand: ${brand}. Style: ${look.name} — ${look.whatMakesIt}. ${designs.length} of the brand's designs use it ` +
      `(${ads} paid ads, ${designs.length - ads} posts; a design made several times counts once); all are shown, the ` +
      `clearest and most proven first in full detail. Their backdrops, measured across all ${designs.length}: ` +
      `${measured}.`,
    pictures: sent.map((each) => each.key),
    labels: sent.map((each) => each.label),
    views: sent.map((each) => each.view),
    schema: answerSchema(LookCardAnswer),
  }
}

/**
 * `value` as JSON with a space after each comma and colon, as the lab wrote the notes read from a design (Python's
 * `json.dumps`), so the call reads them as the lab's did.
 */
export function spacedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(spacedJson).join(', ')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, each]) => each !== undefined)
    return `{${entries.map(([key, each]) => `${JSON.stringify(key)}: ${spacedJson(each)}`).join(', ')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** The card the answer gives, its kinds' designs by their numbers in the call; none for one that isn't a card. */
export function cardOf(output: CallOutput | undefined): LookCardAnswer | null {
  if (output?.kind !== 'text') return null
  const answer = LookCardAnswer.safeParse(output.json)
  return answer.success ? answer.data : null
}
