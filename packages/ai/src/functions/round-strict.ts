// The strict planner, as the brand kit lab planned a round's first two ads (`docs/spike/brand-kit-lab/plan.py`): each
// ad is built on one real design of the brand, its blueprint, keeping its layout and look and making its own scene.
// The idea call reads the brand core, a menu of the looks and their layouts with every design, the looks' design
// sheets and the brief, and picks two blueprints with each ad's words; then one picture call an ad writes the paragraph
// the image model draws it from, from its blueprint's picture and read, its look's card and a colours line that code
// writes. The calls' words name a look a style and a layout a kind, as the lab's did.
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
  StrictIdeaAnswer,
} from '@dazbee/schema'

import { shapeOf } from '../call-size.ts'
import { strictColours } from '../features/look-colours.ts'
import type { PlannerLook, PlannerLooks } from '../features/planner-looks.ts'
import { STRICT_IDEA_PROMPT, STRICT_PICTURE_PROMPT } from '../prompts/ads/round-strict.ts'
import type { AiFunctionDef } from './types.ts'

/** How the product photo and a blueprint are sent, and how a design sheet is. */
const PICTURE_VIEW = { side: 768, detail: 'high' } as const
const SHEET_VIEW = { side: 1536, detail: 'high' } as const

/** How many ads the strict planner plans. */
export const STRICT_ADS = 2

/** The parts of a blueprint's full read its picture call reads, in the lab's order. */
const BLUEPRINT_READ = [
  'picture_kind',
  'backdrop',
  'layout',
  'texts',
  'devices',
  'ad_parts',
  'product',
  'imagery',
  'mood',
] as const satisfies readonly (keyof FullRead)[]

/** The parts of a look's card a blueprint's picture call reads, after its name, in the lab's order. */
const STRICT_CARD = [
  'look',
  'picture_kind',
  'colour_source',
  'lettering',
  'imagery',
  'logo',
  'keep',
  'avoid',
] as const satisfies readonly (keyof PlannerLook['card'])[]

export const roundStrictIdea: AiFunctionDef = {
  kind: 'text',
  prompt: STRICT_IDEA_PROMPT,
  answer: StrictIdeaAnswer,
  ceiling: 12_000,
  // It looks at every look's sheet with some reasoning before it picks: about a minute.
  timeoutMs: 240_000,
  presets: {
    // The brand core, the menu and up to five sheets at 1536 px: about 15,000 tokens in and 3,000 out with reasoning.
    terra: {
      model: 'gpt-6.1-terra',
      settings: { effort: 'medium', tier: 'standard' },
      guess: { cost: 2_600_000n, seconds: 60 },
    },
  },
}

export const roundStrictPicture: AiFunctionDef = {
  kind: 'text',
  prompt: STRICT_PICTURE_PROMPT,
  answer: AdParagraphAnswer,
  ceiling: 6000,
  timeoutMs: 120_000,
  presets: {
    // The blueprint and the product photo at 768 px, with its read and card: about 5,000 tokens in and 1,000 out.
    terra: {
      model: 'gpt-6.1-terra',
      settings: { effort: 'low', tier: 'standard' },
      guess: { cost: 900_000n, seconds: 20 },
    },
  },
}

/**
 * What a planner plans for: the brand's name, the brief's words, the picked product's facts and its photo's stored
 * key, when it has one, and the canvas.
 */
export interface PlannerBrief {
  brand: string
  words: string
  facts: readonly string[]
  photo: string | null
  size: AiSize
}

/** A strict ad as the idea call planned it. */
export type StrictAd = StrictIdeaAnswer['ads'][number]

/** Where a blueprint sits in the looks: its look, its layout and its past ad's id. */
export interface Blueprint {
  look: PlannerLook
  layout: PlannerLook['layouts'][number]
  id: string
}

/**
 * The strict idea call for `brief` from the looks `kit`: the brand core, the menu of looks and layouts with every
 * design, what the sheets are, the picked product, whether its photo is attached, and the brief; the product photo,
 * then each look's sheet.
 */
export function strictIdeaCall(kit: PlannerLooks, brief: PlannerBrief, instructions: string): CallInput {
  const parts = [
    `Brand core:\n${JSON.stringify(kit.core, null, 1)}`,
    `The brand's styles and kinds:\n${menu(kit)}`,
    'Every design is also shown on the attached sheets, small, by its label (D1, D2, …): look at them to see how each ' +
      'kind and design looks while you pick. Give each blueprint by its id, not its label.',
    ...tail(brief),
  ]
  const shown = [
    ...(brief.photo ? [{ key: brief.photo, label: "The product's real photo.", view: PICTURE_VIEW }] : []),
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
  ].slice(0, MAX_TEXT_PICTURES)
  return labelled(instructions, parts.join('\n\n'), shown, StrictIdeaAnswer)
}

/**
 * The picture call of the strict ad `ad`: its blueprint's read, its look's card, its colours line, the brand, the
 * canvas, what is advertised, its texts and whether it shows the product; the blueprint's picture, then the product
 * photo when the ad shows it.
 */
export function strictPictureCall(
  kit: PlannerLooks,
  brief: PlannerBrief,
  ad: StrictAd,
  instructions: string,
): CallInput | null {
  const blueprint = blueprintOf(kit, ad.blueprint)
  const design = blueprint && kit.designs.get(blueprint.id)
  if (!blueprint || !design) return null
  const shows = ad.shows_product && brief.photo !== null
  const text = [
    `The blueprint's reading:\n${JSON.stringify(picked(design.fullRead, BLUEPRINT_READ), null, 1)}`,
    `Style card:\n${JSON.stringify({ name: blueprint.look.name, ...picked(blueprint.look.card, STRICT_CARD) }, null, 1)}`,
    strictColours(blueprint.look.card, design.fullRead, shows),
    `The brand: ${brief.brand}.`,
    `The canvas: ${shapeOf(brief.size)}, ${brief.size.width} × ${brief.size.height} px.`,
    advertised(brief),
    `The ad's texts, in reading order:\n${textsOf(ad.texts)}`,
    shows ? "The product's real photo is attached and this ad shows it." : 'This ad does not show the product.',
  ]
  const shown = [
    { key: design.pictureKey, label: "The blueprint: the brand's own design to rebuild.", view: PICTURE_VIEW },
    ...(shows && brief.photo ? [{ key: brief.photo, label: "The product's real photo.", view: PICTURE_VIEW }] : []),
  ]
  return labelled(instructions, text.join('\n\n'), shown, AdParagraphAnswer)
}

/**
 * Where the design `id` sits in the looks, or, for an id the looks don't place, the first design of the first look,
 * as the lab took it; null for looks with no designs.
 */
export function blueprintOf(kit: PlannerLooks, id: string): Blueprint | null {
  const places = kit.looks.flatMap((look) =>
    look.layouts.flatMap((layout) => layout.pastAds.map((each) => ({ look, layout, id: each }))),
  )
  return places.find((place) => place.id === id) ?? places[0] ?? null
}

/** The strict idea call's answer, or null when it gave none that can be read. */
export function strictIdeaOf(output: CallOutput | undefined): StrictIdeaAnswer | null {
  if (output?.kind !== 'text') return null
  const answer = StrictIdeaAnswer.safeParse(output.json)
  return answer.success ? answer.data : null
}

/** The paragraph a picture call wrote, or null when it gave none. */
export function paragraphOf(output: CallOutput | undefined): string | null {
  if (output?.kind !== 'text') return null
  const answer = AdParagraphAnswer.safeParse(output.json)
  return answer.success && answer.data.prompt.trim() ? answer.data.prompt.trim() : null
}

/**
 * The menu of the looks, as JSON: each look's name, where it is used, its shares of paid ads and posts, what makes it,
 * and its layouts, each with what it is for, how it is laid out and its designs, each as its label, its past ad's id,
 * whether it ran as a paid ad and for how many days, its purpose and its headline.
 */
function menu(kit: PlannerLooks): string {
  const rows = kit.looks.map((look) => ({
    style: look.name,
    where_used: look.whereUsed,
    share_of_its_paid_ads: `${Math.round(look.adShare * 100)}%`,
    share_of_its_posts: `${Math.round(look.postShare * 100)}%`,
    looks: look.card.look,
    kinds: look.layouts.map((layout) => ({
      kind: layout.name,
      for: layout.for_what,
      layout: layout.layout,
      designs: layout.pastAds.flatMap((id) => {
        const design = kit.designs.get(id)
        if (!design) return []
        const ran = design.source === 'instagram' ? 'post' : `paid ad, ran ${design.daysRunning ?? 0} days`
        const label = kit.labels.get(id)
        return [
          `${label ? `${label} = ` : ''}${id} · ${ran} · ${design.fullRead.purpose} · "${headline(design.fullRead)}"`,
        ]
      }),
    })),
  }))
  return JSON.stringify(rows, null, 1)
}

/** A design's headline: its first text whose role is a headline, or else its first text, its spaces closed up. */
function headline(read: FullRead): string {
  const text = read.texts.find((each) => each.role.toLowerCase().startsWith('head')) ?? read.texts[0]
  return (text?.words ?? '').split(/\s+/).filter(Boolean).join(' ')
}

/** The end of an idea call's text: the picked product's facts, whether its photo is attached, and the brief. */
export function tail(brief: PlannerBrief): string[] {
  return [
    ...(brief.facts.length > 0 ? [`Picked product:\n${factsOf(brief)}`] : []),
    brief.photo ? 'A product photo is attached.' : 'No product photo is attached.',
    `The brief:\n${brief.words}`,
  ]
}

/** What is advertised, as a picture call reads it: the brief, and the picked product's facts. */
export function advertised(brief: PlannerBrief): string {
  return `What is advertised: ${brief.words}` + (brief.facts.length > 0 ? `\nProduct facts:\n${factsOf(brief)}` : '')
}

/** The picked product's facts, a line each. */
function factsOf(brief: PlannerBrief): string {
  return brief.facts.map((fact) => `- ${fact}`).join('\n')
}

/** An ad's texts, a line each: its role and its words in double quotes. */
export function textsOf(texts: readonly AdText[]): string {
  return texts.map((text) => `- ${text.role}: "${text.words}"`).join('\n')
}

/** The parts `keys` of `value` that it has, in the order of `keys`. */
function picked<T extends object, K extends keyof T>(value: T, keys: readonly K[]): Pick<T, K> {
  return Object.fromEntries(keys.filter((key) => key in value).map((key) => [key, value[key]])) as Pick<T, K>
}

/** A text call with `instructions` and `prompt`, sending `shown`, each with its label and view, for `answer`. */
function labelled(
  instructions: string,
  prompt: string,
  shown: readonly { key: string; label: string; view: PictureView }[],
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
