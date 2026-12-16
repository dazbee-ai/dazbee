// The screen: which of a brand's collected posts and ads are its own creatives, told from each one's first picture,
// its notes and the start of its caption, up to 24 items a call, each picture at 512 px in low detail, as the brand
// kit lab screened them. A brand scan keeps only those it keeps as past ads. It is free to the workspace: the call log
// keeps what it really cost.
import { answerSchema, type CallInput, type CallOutput, type PastAdScreen, ScreenAnswer } from '@dazbee/schema'

import { SCREEN_PROMPT } from '../prompts/brand/screen.ts'
import type { AiFunctionDef, CollectedItem } from './types.ts'

/** How many items one screen call looks at. */
export const ITEMS_A_SCREEN = 24

/** The side and detail each screened picture is sent at. */
const SCREEN_VIEW = { side: 512, detail: 'low' } as const

/** The most characters of an item's caption the screen is told. */
const CAPTION = 240

/** What the lab tells of a Meta ad's format. */
const META_FORMATS: Readonly<Record<string, string>> = {
  DCO: "dynamic ad (Meta mixes the brand's pictures and texts)",
  CAROUSEL: 'carousel ad',
  IMAGE: 'single image ad',
}

export const screen: AiFunctionDef = {
  kind: 'text',
  prompt: SCREEN_PROMPT,
  answer: ScreenAnswer,
  ceiling: 6000,
  presets: {
    // About 24 pictures at 512 px in low detail and 1,000 tokens out a call, as the lab measured.
    luna: {
      model: 'gpt-6-luna',
      settings: { effort: 'low', tier: 'standard' },
      guess: { cost: 300_000n, seconds: 30 },
    },
  },
  fixedCharge: () => 0n,
}

/** The screen of `items` of the brand `brand`, numbered from 1 in their order, each's first picture stored under its key in `pictures`. */
export function screenCall(
  brand: string,
  items: readonly CollectedItem[],
  pictures: readonly string[],
  instructions: string,
): CallInput {
  return {
    kind: 'text',
    instructions,
    prompt: `Brand: ${brand}. ${items.length} items.`,
    pictures: [...pictures],
    labels: items.map(
      (item, i) =>
        `Item ${i + 1} (${item.source}). Notes: ${notesOf(item)}. Caption: ${JSON.stringify(item.caption.slice(0, CAPTION))}`,
    ),
    views: pictures.map(() => SCREEN_VIEW),
    schema: answerSchema(ScreenAnswer),
  }
}

/** What the screen's answer tells of each of `items`, by its place in them; none for an output that isn't such an answer. */
export function screensOf<T extends CollectedItem>(
  output: CallOutput | undefined,
  items: readonly T[],
): Map<T, PastAdScreen> {
  if (output?.kind !== 'text') return new Map()
  const answer = ScreenAnswer.safeParse(output.json)
  if (!answer.success) return new Map()
  return new Map(
    answer.data.items.flatMap(({ n, ...screened }) => {
      const item = items[n - 1]
      return item ? [[item, screened] as const] : []
    }),
  )
}

/**
 * What an item's notes tell the screen and the full read, as the lab worded them: a paid ad's place, format and days
 * running, a carousel's slides, then the notes collected with it; `none` when there are none.
 */
export function notesOf(
  item: Pick<CollectedItem, 'source' | 'adType' | 'daysRunning' | 'pictures' | 'slides' | 'notes'>,
): string {
  const notes: string[] = []
  if (item.source === 'meta') {
    const format = META_FORMATS[item.adType ?? ''] ?? 'ad'
    notes.push(`paid Meta ${format}, running ${item.daysRunning ?? 'an unknown number of'} days`)
  }
  if (item.source === 'linkedin') notes.push('paid LinkedIn ad')
  if (isCarousel(item)) notes.push(`carousel of ${Math.max(item.slides, item.pictures.length)}`)
  notes.push(...item.notes.split('\n').filter(Boolean))
  return notes.join('; ') || 'none'
}

/** Whether an item is a carousel whose slides were collected. */
export function isCarousel(item: Pick<CollectedItem, 'adType' | 'pictures'>): boolean {
  return item.adType === 'CAROUSEL' && item.pictures.length > 1
}
