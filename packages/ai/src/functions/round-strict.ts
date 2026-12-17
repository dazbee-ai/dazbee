// The strict planner, as the brand kit lab planned a round's first two ads (`docs/spike/brand-kit-lab/plan.py`): each
// ad is built on one real design of the brand, its blueprint, keeping its layout and look and making its own scene.
// The idea call reads the brand core, a menu of the looks and their layouts with every design, the looks' design
// sheets and the brief, and picks two blueprints with each ad's words; then one picture call an ad writes the paragraph
// the image model draws it from, from its blueprint's picture and read, its look's card and a colours line that code
// writes. The calls' words name a look a style and a layout a kind, as the lab's did.
import {
  AdParagraphAnswer,
  type CallInput,
  type CallOutput,
  type FullRead,
  MAX_TEXT_PICTURES,
  StrictIdeaAnswer,
} from '@dazbee/schema'

import { shapeOf } from '../call-size.ts'
import { freeColours, strictColours } from '../features/look-colours.ts'
import type { PlannerLook, PlannerLooks } from '../features/planner-looks.ts'
import {
  STRICT_IDEA_PROMPT,
  STRICT_IDEA_REFERENCE,
  STRICT_PICTURE_PROMPT,
  STRICT_PICTURE_REFERENCE,
} from '../prompts/ads/round-strict.ts'
import {
  advertised,
  coreOf,
  labelled,
  lookNamed,
  percent,
  PHOTO_VIEW,
  photoAndSheets,
  picked,
  type PlannerBrief,
  type Shown,
  tail,
  textsOf,
} from './planner-calls.ts'
import type { AiFunctionDef } from './types.ts'

/** A strict ad as the idea call planned it. */
export type StrictAd = StrictIdeaAnswer['ads'][number]

/** Where a blueprint sits in the looks: its look, its layout and its past ad's id. */
export interface Blueprint {
  look: PlannerLook
  layout: PlannerLook['layouts'][number]
  id: string
}

/** How many ads the strict planner plans. */
export const STRICT_ADS = 2

/** The blueprint a strict ad built on the advertiser's reference ad names. */
export const REFERENCE_BLUEPRINT = 'reference'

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

/** How a blueprint is sent. */
const BLUEPRINT_VIEW = { side: 768, detail: 'high' } as const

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

/**
 * The strict idea call for `brief` from the looks `kit`: the brand core, the menu of looks and layouts with every
 * design, what the sheets are, the reference ad's reading when the brief has one, the picked product, whether its photo
 * is attached, and the brief; the product photo, the reference ad, then each look's sheet. With a reference ad, its
 * instructions build both ads on it.
 */
export function strictIdeaCall(kit: PlannerLooks, brief: PlannerBrief, instructions: string): CallInput {
  const { reference } = brief
  const parts = [
    `Brand core:\n${JSON.stringify(coreOf(kit, brief), null, 1)}`,
    `The brand's styles and kinds:\n${menu(kit)}`,
    'Every design is also shown on the attached sheets, small, by its label (D1, D2, …): look at them to see how each ' +
      'kind and design looks while you pick. Give each blueprint by its id, not its label.',
    ...(reference
      ? [`The reference ad's reading:\n${JSON.stringify(picked(reference.read, BLUEPRINT_READ), null, 1)}`]
      : []),
    ...tail(brief),
  ]
  const shown = photoAndSheets(kit, brief)
  if (reference) {
    const lead: Shown = { key: reference.key, label: 'The reference ad the advertiser attached.', view: BLUEPRINT_VIEW }
    shown.splice(brief.photo ? 1 : 0, 0, lead)
  }
  return labelled(
    instructions + (reference ? STRICT_IDEA_REFERENCE : ''),
    parts.join('\n\n'),
    shown.slice(0, MAX_TEXT_PICTURES),
    StrictIdeaAnswer,
  )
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
  if (brief.reference) return referencePictureCall(kit, brief, ad, instructions)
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
    { key: design.pictureKey, label: "The blueprint: the brand's own design to rebuild.", view: BLUEPRINT_VIEW },
    ...(shows && brief.photo ? [{ key: brief.photo, label: "The product's real photo.", view: PHOTO_VIEW }] : []),
  ]
  return labelled(instructions, text.join('\n\n'), shown, AdParagraphAnswer)
}

/**
 * The picture call of the strict ad `ad` built on the brief's reference ad: as `strictPictureCall`, with the
 * reference's read and picture as its blueprint, the card of the look the ad named, and that look's own colour rule,
 * since the reference may be another brand's.
 */
function referencePictureCall(
  kit: PlannerLooks,
  brief: PlannerBrief,
  ad: StrictAd,
  instructions: string,
): CallInput | null {
  const look = lookNamed(kit, ad.style)
  const reference = brief.reference
  if (!look || !reference) return null
  const shows = ad.shows_product && brief.photo !== null
  const text = [
    `The blueprint's reading:\n${JSON.stringify(picked(reference.read, BLUEPRINT_READ), null, 1)}`,
    STRICT_PICTURE_REFERENCE,
    `Style card:\n${JSON.stringify({ name: look.name, ...picked(look.card, STRICT_CARD) }, null, 1)}`,
    freeColours(look.card, shows),
    `The brand: ${brief.brand}.`,
    `The canvas: ${shapeOf(brief.size)}, ${brief.size.width} × ${brief.size.height} px.`,
    advertised(brief),
    `The ad's texts, in reading order:\n${textsOf(ad.texts)}`,
    shows ? "The product's real photo is attached and this ad shows it." : 'This ad does not show the product.',
  ]
  const shown = [
    {
      key: reference.key,
      label: 'The blueprint: the reference ad the advertiser attached, to rebuild.',
      view: BLUEPRINT_VIEW,
    },
    ...(shows && brief.photo ? [{ key: brief.photo, label: "The product's real photo.", view: PHOTO_VIEW }] : []),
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

/**
 * The menu of the looks, as JSON: each look's name, where it is used, its shares of paid ads and posts, what makes it,
 * and its layouts, each with what it is for, how it is laid out and its designs, each as its label, its past ad's id,
 * whether it ran as a paid ad and for how many days, its purpose and its headline.
 */
function menu(kit: PlannerLooks): string {
  const rows = kit.looks.map((look) => ({
    style: look.name,
    where_used: look.whereUsed,
    share_of_its_paid_ads: percent(look.adShare),
    share_of_its_posts: percent(look.postShare),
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
