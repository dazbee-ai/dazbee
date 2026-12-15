// The brand home's brief: the sizes it offers, the brief its form sends (a round of drafts, or a
// board chat message asking for ideas first), the name of the design it opens, and what it says of a
// round that didn't start.
import {
  type AiJobRefusal,
  type AiSize,
  type ChatContextItem,
  isAiSize,
  type KitPicks,
  type SeedBoardChatFromHome,
  type SendBoardChatMessage,
  SIZE_LIMITS,
  type StartBoardRound,
} from '@dazbee/schema'

import type { Messages } from '@/lib/i18n/index.ts'

import { type BrandFeedProduct, pickedProductOf, productChipOf } from './brand-products.ts'

/** What a brief starts: ideas to pick from first (`plan`), or four drafts straight away (`generate`). */
export type HomeStart = 'plan' | 'generate'

/** What the person put in the brand home's brief. */
export interface HomeBrief {
  words: string
  pictures: readonly string[]
  size: AiSize
  kit: KitPicks | null
  reference: { designId: string } | null
  product: BrandFeedProduct | null
}

/** The brief's starts, in the order its switch shows them; a brief starts with `generate` until switched. */
export const HOME_STARTS: readonly HomeStart[] = ['plan', 'generate']

/**
 * The 8 sizes a Home round can make (all within the AI's 1:3 to 3:1), each with the size of its slot
 * under the prompt box in mock px: its shape, at most 116 wide and 100 tall.
 */
export const STUDIO_FORMATS = [
  { id: 'social', width: 1080, height: 1350, previewW: 80, previewH: 100 },
  { id: 'ad', width: 1080, height: 1080, previewW: 100, previewH: 100 },
  { id: 'video', width: 1920, height: 1080, previewW: 116, previewH: 65 },
  { id: 'story', width: 1080, height: 1920, previewW: 56, previewH: 100 },
  { id: 'email', width: 600, height: 900, previewW: 67, previewH: 100 },
  { id: 'banner', width: 1200, height: 400, previewW: 116, previewH: 39 },
  { id: 'thumbnail', width: 1280, height: 720, previewW: 116, previewH: 65 },
  { id: 'print', width: 1240, height: 1754, previewW: 71, previewH: 100 },
] as const

export type StudioFormatId = (typeof STUDIO_FORMATS)[number]['id']

/** A size as the mocks write it: `1080×1350`. */
export const sizeText = (width: number, height: number) => `${width}×${height}`

/**
 * The custom size typed as `width` and `height`, or null when it isn't whole numbers of px a round
 * can make: each side within the size limits, and the shape within the AI's 1:3 to 3:1.
 */
export function customAiSize(width: string, height: string): { width: number; height: number } | null {
  const size = { width: Number(width.trim()), height: Number(height.trim()) }
  const side = (n: number) => Number.isInteger(n) && n >= SIZE_LIMITS.minSide && n <= SIZE_LIMITS.maxSide
  return side(size.width) && side(size.height) && isAiSize(size) ? size : null
}

/** The Home size a design of `width` × `height` is made in, or null when it is none of them. */
export function studioFormatOf(width: number, height: number): StudioFormatId | null {
  return STUDIO_FORMATS.find((item) => item.width === width && item.height === height)?.id ?? null
}

/** Maps a structured API refusal code to the key `refusedWords` translates. */
export function refusalKey(refusal: AiJobRefusal | null): string {
  switch (refusal) {
    case 'used-up':
      return 'usedUp'
    case 'stopped':
      return 'paused'
    case 'not-allowed':
      return 'notAllowed'
    case null:
      return 'notStarted'
  }
}

/** The longest name a brief gives its design, its first line cut short with "…". */
const NAME_LENGTH = 60

/** The name of a brief's design: its first line, cut to 60 characters with "…"; empty for no words. */
export function designName(words: string): string {
  const line = words.split('\n')[0]?.trim() ?? ''
  return line.length > NAME_LENGTH ? `${line.slice(0, NAME_LENGTH - 1).trimEnd()}…` : line
}

/** What the brand home says of a round that didn't start, by the key it was sent back with; null for none it knows. */
export function refusedWords(key: string | undefined, t: Messages): string | null {
  const said = ['usedUp', 'paused', 'notAllowed', 'notStarted', 'noWords'] as const
  const known = said.find((s) => s === key)
  return known ? t.editor.brief[known] : null
}

/** The round a `generate` brief starts on its board, its four drafts as `takeIds` in section `sectionId`. */
export function homeRoundJob(brief: HomeBrief, sectionId: string, takeIds: readonly string[]): StartBoardRound {
  return {
    kind: 'round',
    sectionId,
    takeIds: [...takeIds],
    words: brief.words,
    pictures: [...brief.pictures],
    size: brief.size,
    kit: brief.kit,
    ...(brief.reference ? { reference: brief.reference } : {}),
    ...(brief.product ? { product: pickedProductOf(brief.product) } : {}),
  }
}

/** The board chat's first messages for a `generate` brief: its words, pictures and product, then its round. */
export function homeChatSeed(
  brief: HomeBrief,
  jobId: string,
  sectionId: string,
  takeIds: readonly string[],
): SeedBoardChatFromHome {
  return {
    words: brief.words,
    jobId,
    sectionId,
    takeIds: [...takeIds],
    pictureAssetIds: [...brief.pictures],
    ...(brief.product ? { product: productChipOf(brief.product) } : {}),
  }
}

/**
 * The board chat message a `plan` brief sends: its words asking for ideas, as the chat's ideas button
 * does, with its pictures and product shown on it; the product goes with the ideas to the drafts made
 * from one of them.
 */
export function homeIdeasMessage(brief: HomeBrief): SendBoardChatMessage {
  const context: ChatContextItem[] = [
    ...brief.pictures.map((assetId, idx): ChatContextItem => ({ kind: 'asset', assetId, label: `Picture ${idx + 1}` })),
    ...(brief.product ? [productChipOf(brief.product)] : []),
  ]
  return {
    text: brief.words,
    size: brief.size,
    ...(brief.kit ? { kit: brief.kit } : {}),
    ...(context.length > 0 ? { context } : {}),
    ...(brief.pictures.length > 0 ? { pictures: [...brief.pictures] } : {}),
    ...(brief.product ? { product: pickedProductOf(brief.product) } : {}),
    directAction: { kind: 'write_ideas', words: brief.words },
  }
}
