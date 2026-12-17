// What an AI function and a preset declare.
import type { answerSchema, CallInput, CallKind, PastAdSource } from '@dazbee/schema'

import type { AiSettings } from '../settings.ts'

/**
 * A preset: a model, its settings and the prompt tested with it, under one name, for one AI function. It is never
 * edited once merged; a change is a new preset.
 */
export interface Preset {
  model: string
  /** What the call passes its seller beside the model: reasoning effort, speed tier, a picture's quality. */
  settings: Record<string, unknown>
  /** The preset's own prompt, where the AI function's prompt differs by preset. */
  prompt?: string
  /** The preset's own ceiling, where it differs from the AI function's. */
  ceiling?: number
  /**
   * What one call is taken to cost, in millionths of a rupee of real cost, and how many seconds it takes, while the
   * preset has no done call of its own to measure.
   */
  guess: { cost: bigint; seconds: number }
}

/** An AI function: its kind of call, its prompt, the shape of its answer, and its presets, the first its default. */
export interface AiFunctionDef {
  kind: CallKind
  /** The words every preset is given, unless a preset brings its own. */
  prompt?: string
  /** The contract of a text function's answer. */
  answer?: Parameters<typeof answerSchema>[0]
  /** The most output one call of a text function may write, sent to the seller as a hard limit. */
  ceiling?: number
  /** How long one try may take, in place of the seller's or the kind's time. */
  timeoutMs?: number
  presets: Record<string, Preset>
  /** The real cost the workspace is charged in place of the priced usage. */
  fixedCharge?(settings: AiSettings, input: CallInput): bigint
}

/**
 * One of a brand's own ads or posts as a scrape found it: where it came from and its id there, the link to its
 * picture, its own link, when it started running, and its words, as the screen and full read are told them.
 */
export interface ScrapedAd {
  source: PastAdSource
  sourceId: string
  picture: string
  link: string | null
  startedAt: Date | null
  words: string
}

/** The most pictures of one ad or post a scan collects: a carousel's first slides. */
export const MAX_SLIDES = 4

/**
 * One of a brand's own ads or posts as a scan collects it for its looks: as a scrape found it, with the links to its
 * pictures (its picture first, then a carousel's next slides, at most `MAX_SLIDES`), how many slides a carousel has
 * (0 for one that isn't), how many days a paid ad had run,
 * what it was where it ran (such as IMAGE, CAROUSEL or DCO), its caption or ad text, and the notes found with it (its
 * title, its button, a paid partnership).
 */
export interface CollectedItem extends ScrapedAd {
  pictures: string[]
  slides: number
  daysRunning: number | null
  adType: string | null
  caption: string
  notes: string
}
