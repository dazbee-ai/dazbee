// The brand style: how a brand's own ads look, in words a designer or an image model can follow, read from the
// pictures of its past ads. It is kept with the brand profile, written by the brand scan and by a rebuild of the kit,
// and read by the planner; the kit page shows its colour sets, lettering and kinds of ad.
import { z } from 'zod'

/** The most items of each of the style's lists. */
export const STYLE_LIST_LIMITS = {
  fixedColours: 8,
  colourSets: 8,
  typeRoles: 6,
  textStyles: 6,
  layouts: 8,
  devices: 8,
  rules: 6,
} as const

/** The most past ads one style call reads, a picture each. */
export const STYLE_MAX_ADS = 48

/** Ads by their number in the style call, from 1. */
const AdNumbers = z.array(z.number().int()).describe('the numbers of the ads that show it')

/** The style call's answer: the brand's ad design, as its own ads show it. */
export const BrandStyleAnswer = z.object({
  summary: z.string().describe('two sentences: what makes an ad look like this brand at a glance'),
  fixed_colours: z
    .array(z.object({ hex: z.string(), name: z.string(), role: z.string() }))
    .max(STYLE_LIST_LIMITS.fixedColours)
    .describe('the colours every ad keeps: logo, text, recurring accents'),
  colour_sets: z
    .array(
      z.object({
        name: z.string(),
        backdrop: z.string(),
        second_tone: z.string(),
        headline: z.string(),
        small_text: z.string(),
        accent: z.string(),
        ads: AdNumbers,
      }),
    )
    .max(STYLE_LIST_LIMITS.colourSets)
    .describe('the colour sets ads use, most used first, each with hex values'),
  colour_rule: z.string().describe('how an ad picks and uses its colours: background, text, accents'),
  type_roles: z
    .array(
      z.object({
        role: z.string(),
        looks: z
          .string()
          .describe('typeset or hand-lettered, weight, width, stroke ends, contrast, x-height, letter spacing'),
        case: z.string(),
        alignment: z.string(),
        colour: z.string(),
        size: z.string().describe('its share of the ad’s height, and how many lines'),
        closest_font: z.string().describe('the closest free Google Fonts family'),
      }),
    )
    .max(STYLE_LIST_LIMITS.typeRoles),
  text_styles: z
    .array(z.object({ name: z.string(), role: z.string(), use: z.string(), colour: z.string() }))
    .max(STYLE_LIST_LIMITS.textStyles),
  layouts: z
    .array(
      z.object({
        name: z.string(),
        ads: AdNumbers,
        recipe: z.string(),
        product: z.string().describe('how the product appears'),
        when: z.string(),
      }),
    )
    .max(STYLE_LIST_LIMITS.layouts),
  devices: z.array(z.object({ name: z.string(), looks: z.string(), ads: AdNumbers })).max(STYLE_LIST_LIMITS.devices),
  photography: z.string(),
  copy: z.string().describe('how much text an ad carries and in what order, and whether it has a call to action'),
  always: z.array(z.string()).max(STYLE_LIST_LIMITS.rules),
  never: z.array(z.string()).max(STYLE_LIST_LIMITS.rules),
})
export type BrandStyleAnswer = z.infer<typeof BrandStyleAnswer>

/**
 * The brand style as the brand kit keeps it: the style call's answer, the past ads it read in the order it numbered
 * them (so an ad number `n` is `pastAds[n - 1]`), and when it was read.
 */
export const BrandStyle = z.object({
  answer: BrandStyleAnswer,
  pastAds: z.array(z.string()).max(STYLE_MAX_ADS),
  readAt: z.iso.datetime(),
})
export type BrandStyle = z.infer<typeof BrandStyle>

/** The answer `json` as a style, when it is one. */
export function styleAnswerOf(json: unknown): BrandStyleAnswer | null {
  const answer = BrandStyleAnswer.safeParse(json)
  return answer.success ? answer.data : null
}
