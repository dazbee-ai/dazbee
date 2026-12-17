// The free planner, as the brand kit lab planned a round's last two ads (`docs/spike/brand-kit-lab/plan.py`): each ad
// is made fresh in one of the brand's looks, as different from the strict two as it can be while staying the brand's.
// The idea call reads the brand core, the looks with their shares and how they write, the looks' design sheets, the
// brief and the strict two; then one picture call an ad writes the paragraph the image model draws it from, from its
// look's whole card, three of the look's longest-running designs and a colours line that code writes. The calls' words
// name a look a style, as the lab's did.
import {
  AdParagraphAnswer,
  type CallInput,
  type CallOutput,
  FreeIdeaAnswer,
  type StrictIdeaAnswer,
} from '@dazbee/schema'

import { shapeOf } from '../call-size.ts'
import { freeColours } from '../features/look-colours.ts'
import type { PlannerLook, PlannerLooks } from '../features/planner-looks.ts'
import { FREE_IDEA_PROMPT, FREE_PICTURE_PROMPT } from '../prompts/ads/round-free.ts'
import {
  advertised,
  coreOf,
  countWord,
  forAds,
  labelled,
  lookNamed,
  percent,
  PHOTO_VIEW,
  photoAndSheets,
  picked,
  type PlannerBrief,
  tail,
  textsOf,
} from './planner-calls.ts'
import { blueprintOf } from './round-strict.ts'
import type { AiFunctionDef } from './types.ts'

/** A free ad as the idea call planned it. */
export type FreeAd = FreeIdeaAnswer['ads'][number]

export const roundFreeIdea: AiFunctionDef = {
  kind: 'text',
  prompt: FREE_IDEA_PROMPT,
  answer: FreeIdeaAnswer,
  ceiling: 12_000,
  // It looks at every look's sheet with some reasoning before it writes: about a minute.
  timeoutMs: 240_000,
  presets: {
    // The brand core, the looks and up to five sheets at 1536 px: about 12,000 tokens in and 3,000 out with reasoning.
    terra: {
      model: 'gpt-6.1-terra',
      settings: { effort: 'medium', tier: 'standard' },
      guess: { cost: 2_400_000n, seconds: 60 },
    },
  },
}

export const roundFreePicture: AiFunctionDef = {
  kind: 'text',
  prompt: FREE_PICTURE_PROMPT,
  answer: AdParagraphAnswer,
  ceiling: 6000,
  timeoutMs: 120_000,
  presets: {
    // The look's whole card, three designs at 512 px and the product photo: about 6,000 tokens in and 1,000 out.
    terra: {
      model: 'gpt-6.1-terra',
      settings: { effort: 'low', tier: 'standard' },
      guess: { cost: 1_000_000n, seconds: 20 },
    },
  },
}

/** How many of its look's designs a free picture call is shown, and how. */
const SHOWN_DESIGNS = 3
const DESIGN_VIEW = { side: 512, detail: 'high' } as const

/** The parts of a look's card a free picture call reads, after its name, in the lab's order. */
const FREE_CARD = [
  'look',
  'used_for',
  'picture_kind',
  'colour_source',
  'colour_recipe',
  'colour_sets',
  'lettering',
  'devices',
  'ad_parts',
  'product',
  'imagery',
  'copy',
  'logo',
  'keep',
  'avoid',
] as const satisfies readonly (keyof PlannerLook['card'])[]

/**
 * The free idea call for `brief` from the looks `kit`, for `count` ads, told the round's strict ads `strict` when the
 * round has some: the brand core, the looks, what the sheets are, the picked product, whether its photo is attached,
 * and the brief; the product photo, then each look's sheet.
 */
export function freeIdeaCall(
  kit: PlannerLooks,
  brief: PlannerBrief,
  strict: StrictIdeaAnswer | null,
  instructions: string,
  count: number,
): CallInput {
  const parts = [
    `Brand core:\n${JSON.stringify(coreOf(kit, brief), null, 1)}`,
    `The brand's styles:\n${looksText(kit)}`,
    'Every design of every style is shown on the attached sheets, one sheet per style.',
    ...tail(brief),
  ]
  return labelled(
    forAds(instructions, count) + (strict?.ads.length ? already(kit, strict, brief.reference !== null) : ''),
    parts.join('\n\n'),
    photoAndSheets(kit, brief),
    FreeIdeaAnswer,
  )
}

/**
 * The picture call of the free ad `ad`: its look's whole card, its colours line, the brand, the canvas, what is
 * advertised, its direction, its texts and whether it shows the product; three of the look's longest-running designs,
 * then the product photo when the ad shows it.
 */
export function freePictureCall(
  kit: PlannerLooks,
  brief: PlannerBrief,
  ad: FreeAd,
  instructions: string,
): CallInput | null {
  const look = lookNamed(kit, ad.style)
  if (!look) return null
  const shows = ad.shows_product && brief.photo !== null
  const text = [
    `Style card:\n${JSON.stringify({ name: look.name, ...picked(look.card, FREE_CARD) }, null, 1)}`,
    freeColours(look.card, shows),
    `The brand: ${brief.brand}.`,
    `The canvas: ${shapeOf(brief.size)}, ${brief.size.width} × ${brief.size.height} px.`,
    advertised(brief),
    `This ad's direction: ${ad.direction}`,
    `The ad's texts, in reading order:\n${textsOf(ad.texts)}`,
    shows ? "The product's real photo is attached and this ad shows it." : 'This ad does not show the product.',
  ]
  const shown = [
    ...shownDesigns(kit, look).flatMap((id) => {
      const design = kit.designs.get(id)
      return design ? [{ key: design.pictureKey, label: 'A real design in this style.', view: DESIGN_VIEW }] : []
    }),
    ...(shows && brief.photo ? [{ key: brief.photo, label: "The product's real photo.", view: PHOTO_VIEW }] : []),
  ]
  return labelled(instructions, text.join('\n\n'), shown, AdParagraphAnswer)
}

/**
 * The designs of `look` a free picture call is shown, by their past ad ids: its paid ads that ran longest first, then
 * its posts, `SHOWN_DESIGNS` of them.
 */
export function shownDesigns(kit: PlannerLooks, look: PlannerLook): string[] {
  const weight = (id: string) => {
    const design = kit.designs.get(id)
    return design ? [design.source === 'instagram' ? 0 : 1, design.daysRunning ?? 0] : [-1, 0]
  }
  return look.leads
    .filter((id) => kit.designs.has(id))
    .sort((a, b) => {
      const [adA = 0, daysA = 0] = weight(a)
      const [adB = 0, daysB = 0] = weight(b)
      return adB - adA || daysB - daysA
    })
    .slice(0, SHOWN_DESIGNS)
}

/** The free idea call's answer, or null when it gave none that can be read. */
export function freeIdeaOf(output: CallOutput | undefined): FreeIdeaAnswer | null {
  if (output?.kind !== 'text') return null
  const answer = FreeIdeaAnswer.safeParse(output.json)
  return answer.success ? answer.data : null
}

/**
 * The looks as the free idea call reads them, as JSON: each look's name, what makes it, what the brand uses it for,
 * where it is used, its shares of paid ads and posts, and how its designs write.
 */
function looksText(kit: PlannerLooks): string {
  return JSON.stringify(
    kit.looks.map((look) => ({
      style: look.name,
      looks: look.card.look,
      used_for: look.card.used_for,
      where_used: look.whereUsed,
      share_of_its_paid_ads: percent(look.adShare),
      share_of_its_posts: percent(look.postShare),
      copy: look.card.copy,
    })),
    null,
    1,
  )
}

/**
 * What the free idea call is told of the round's strict ads, so that its own differ from them: each by the look and
 * the layout of the design it is built on, as the strict picture calls take it, or by the look it named when they
 * are built on the advertiser's reference ad.
 */
function already(kit: PlannerLooks, strict: StrictIdeaAnswer, onReference: boolean): string {
  const ads = strict.ads
    .map((ad) => {
      const blueprint = onReference ? null : blueprintOf(kit, ad.blueprint)
      const look = onReference ? lookNamed(kit, ad.style) : null
      const named = blueprint
        ? `${blueprint.look.name} / ${blueprint.layout.name}`
        : `${look?.name ?? ad.style} / ${ad.kind}`
      return `- ${named}: "${ad.texts[0]?.words ?? ''}", ${ad.angle}`
    })
    .join('\n')
  return (
    `\n\nThis round already has ${countWord(strict.ads.length)} ad${strict.ads.length === 1 ? '' : 's'}, built on ${onReference ? "the advertiser's reference ad" : "the brand's own designs"}, for this idea: ` +
    `${strict.idea}\n${ads}\nUse the same idea. Make your ads differ from these: in style, or in what the picture shows ` +
    'and how the canvas is laid out; no headline of yours shares a key word with theirs.'
  )
}
