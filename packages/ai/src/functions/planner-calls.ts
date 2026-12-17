// What the strict and the free planner's calls share, as the brand kit lab wrote it (`docs/spike/brand-kit-lab/plan.py`):
// the brief as both planners read it, the product photo and the looks' sheets their idea calls are sent, and how a
// call's text and its labelled pictures are put together. Past the lab, an idea call also reads the canvas, the
// project brief and an idea picked from Ideas, is sent the advertiser's own pictures, and reads the voice the person
// wrote in their kit in place of the brand core's.
import {
  AdParagraphAnswer,
  type AdText,
  type AiSize,
  answerSchema,
  type CallInput,
  type CallOutput,
  type FullRead,
  MAX_TEXT_PICTURES,
  type PictureView,
} from '@dazbee/schema'

import { shapeOf } from '../call-size.ts'
import type { PlannerLook, PlannerLooks } from '../features/planner-looks.ts'

/** How the product photo is sent, and how a look's design sheet is. */
export const PHOTO_VIEW = { side: 768, detail: 'high' } as const
const SHEET_VIEW = { side: 1536, detail: 'high' } as const

/** How the advertiser's own pictures are sent to an idea call. */
const OWN_VIEW = { side: 768, detail: 'high' } as const

/**
 * What a planner plans for: the brand's name, the person's words, the picked product's facts and its photo's stored
 * key, when it has one, the canvas, the project brief and the idea picked from Ideas when there are, the advertiser's
 * own pictures, the voice the person wrote in their kit, or '', and the reference ad they attached, with its full
 * read, when it is an ad and was read.
 */
export interface PlannerBrief {
  brand: string
  words: string
  facts: readonly string[]
  photo: string | null
  size: AiSize
  projectBrief: string | null
  idea: string | null
  pictures: readonly string[]
  voice: string
  reference: { key: string; read: FullRead } | null
}

/** A picture a planner's call is sent, with what it is and how it is sent. */
export interface Shown {
  key: string
  label: string
  view: PictureView
}

/** The paragraph a picture call wrote, or null when it gave none. */
export function paragraphOf(output: CallOutput | undefined): string | null {
  if (output?.kind !== 'text') return null
  const answer = AdParagraphAnswer.safeParse(output.json)
  return answer.success && answer.data.prompt.trim() ? answer.data.prompt.trim() : null
}

/** How many ads, in words, as an idea call is told: "one" to "four". */
export function countWord(count: number): string {
  return ['no', 'one', 'two', 'three', 'four'][count] ?? String(count)
}

/** An idea call's prompt for `count` ads: `{n}` and `{N}` become the count in words, `{s}` the plural ending. */
export function forAds(prompt: string, count: number): string {
  const word = countWord(count)
  return prompt
    .replaceAll('{n}', word)
    .replaceAll('{N}', word.charAt(0).toUpperCase() + word.slice(1))
    .replaceAll('{s}', count === 1 ? '' : 's')
}

/** The look named `name`, its case ignored, or the first look for a name the looks don't have; null for no looks. */
export function lookNamed(kit: PlannerLooks, name: string): PlannerLook | null {
  return kit.looks.find((look) => look.name.toLowerCase() === name.toLowerCase()) ?? kit.looks[0] ?? null
}

/** A share as a whole percent, a half rounded to the even percent as the lab's Python rounds it: 1/8 is "12%". */
export function percent(share: number): string {
  const hundredths = share * 100
  const rounded = Math.round(hundredths)
  const half = Math.abs(hundredths - Math.trunc(hundredths)) === 0.5
  return `${half && rounded % 2 !== 0 ? rounded - 1 : rounded}%`
}

/**
 * The brand core as an idea call reads it: with the voice the person wrote in their kit in place of the core's voice
 * and of how its ads sound, when they wrote one.
 */
export function coreOf(kit: PlannerLooks, brief: PlannerBrief): object {
  if (!brief.voice.trim()) return kit.core
  const core: Record<string, unknown> = { ...kit.core, voice: brief.voice.trim() }
  delete core.ad_voice
  return core
}

/**
 * The pictures an idea call is sent: the product photo, when the brief has one, each look's design sheet, then the
 * advertiser's own pictures.
 */
export function photoAndSheets(kit: PlannerLooks, brief: PlannerBrief): Shown[] {
  return [
    ...(brief.photo ? [{ key: brief.photo, label: "The product's real photo.", view: PHOTO_VIEW }] : []),
    ...kit.looks.flatMap((look) =>
      look.sheet
        ? [
            {
              key: look.sheet,
              label: `Sheet of the style "${look.name}": each row is one kind, each tile one design with its label.`,
              view: SHEET_VIEW,
            },
          ]
        : [],
    ),
    ...brief.pictures.map((key) => ({ key, label: "The advertiser's own picture.", view: OWN_VIEW })),
  ].slice(0, MAX_TEXT_PICTURES)
}

/**
 * The end of an idea call's text: the picked product's facts, whether its photo is attached, the canvas, the project
 * brief as background, the idea picked from Ideas, and the person's words last, which win where the project brief
 * differs.
 */
export function tail(brief: PlannerBrief): string[] {
  return [
    ...(brief.facts.length > 0 ? [`Picked product:\n${factsOf(brief)}`] : []),
    brief.photo ? 'A product photo is attached.' : 'No product photo is attached.',
    `The canvas: ${shapeOf(brief.size)}, ${brief.size.width} × ${brief.size.height} px. Lay every ad out for it.`,
    ...(brief.projectBrief
      ? [
          'The project brief, as background (who it is for, the campaign, the facts); where it differs from the ' +
            `person's brief below, the person's brief wins:\n${brief.projectBrief}`,
        ]
      : []),
    ...(brief.idea ? [`The idea for every ad of the round:\n${brief.idea}`] : []),
    `The brief:\n${brief.words}`,
  ]
}

/** What is advertised, as a picture call reads it: the brief, and the picked product's facts. */
export function advertised(brief: PlannerBrief): string {
  return `What is advertised: ${brief.words}` + (brief.facts.length > 0 ? `\nProduct facts:\n${factsOf(brief)}` : '')
}

/** An ad's texts, a line each: its role and its words in double quotes. */
export function textsOf(texts: readonly AdText[]): string {
  return texts.map((text) => `- ${text.role}: "${text.words}"`).join('\n')
}

/** The parts `keys` of `value` that it has, in the order of `keys`. */
export function picked<T extends object, K extends keyof T>(value: T, keys: readonly K[]): Pick<T, K> {
  return Object.fromEntries(keys.filter((key) => key in value).map((key) => [key, value[key]])) as Pick<T, K>
}

/** A text call with `instructions` and `prompt`, sending `shown`, each with its label and view, for `answer`. */
export function labelled(
  instructions: string,
  prompt: string,
  shown: readonly Shown[],
  answer: Parameters<typeof answerSchema>[0],
): CallInput {
  return {
    kind: 'text',
    instructions,
    prompt,
    pictures: shown.map((each) => each.key),
    labels: shown.map((each) => each.label),
    views: shown.map((each) => each.view),
    schema: answerSchema(answer),
  }
}

/** The picked product's facts, a line each. */
function factsOf(brief: PlannerBrief): string {
  return brief.facts.map((fact) => `- ${fact}`).join('\n')
}
