// The brand as AI functions other than the two planners read it: the brand kit's facts (name, colours, fonts and
// voice), then the kit's brand core in words, then each look switched on, the one most used in its paid ads first,
// with its rules and layouts; empty parts left out, the whole bounded in length. The voice the person wrote in their
// kit stands in for the core's voice.
import type { BrandFacts, KitSummary } from '@dazbee/schema'

/** The most characters of the brand's text, so a long kit never crowds out the rest of a prompt. */
export const BRAND_TEXT_MAX = 14000

/** A look of the kit summary. */
type SummaryLook = KitSummary['looks'][number]

/**
 * The brand's text for an AI function: its facts, then its kit's core and looks, at most `max` characters. Lines past
 * the bound are left out whole, from the end, so the facts are the last to go.
 */
export function brandText(facts: BrandFacts, kit: KitSummary | null, max = BRAND_TEXT_MAX): string {
  const factLines = [
    facts.name && `- Name: ${facts.name}`,
    facts.colors.length > 0 && `- Colours: ${facts.colors.join(', ')}`,
    facts.fonts.length > 0 && `- Fonts: ${facts.fonts.join(', ')}`,
    facts.voice && `- Voice: ${facts.voice}`,
  ].filter((line): line is string => Boolean(line))
  const coreLines = kit ? coreText(kit.core, Boolean(facts.voice.trim())) : []
  const looks = kit ? [...kit.looks].sort((a, b) => b.adShare - a.adShare) : []
  const parts = [
    factLines.length > 0 ? `The brand's facts:\n${factLines.join('\n')}` : '',
    coreLines.length > 0 ? `What the brand is like:\n${coreLines.join('\n')}` : '',
    looks.length > 0
      ? `The brand's looks, the one most used in its paid ads first:\n${looks.flatMap(lookText).join('\n')}`
      : '',
  ].filter(Boolean)
  return bounded(parts.join('\n\n'), max)
}

/** The brand core's non-empty parts as lines; its voice left out when the person wrote their own. */
function coreText(core: KitSummary['core'], ownVoice: boolean): string[] {
  const join = (items: readonly string[]) => items.filter(Boolean).join('; ')
  return line([
    ['In one line', core.one_line],
    ['Audience', core.audience],
    ['Positioning', core.positioning],
    ['Product lines', join(core.product_lines.map((each) => `${each.name} (${each.kind})`))],
    ['Offers seen in its ads', join(core.offers_seen)],
    ...(ownVoice
      ? []
      : ([
          ['How it sounds', join([join(core.voice.traits), core.voice.how_it_writes])],
          ['Words it uses', join(core.voice.uses)],
          ['Words it never uses', join(core.voice.never)],
          ['Its own lines', join(core.voice.own_lines)],
          ['How its ads sound', core.ad_voice],
        ] as const)),
    ['Logo', core.logo],
    ['Brand colours', join(core.brand_colours.map((colour) => `${colour.name} ${colour.hex}`))],
  ])
}

/** A look as lines: its name, where it is used and its share of paid ads, then its rules and layouts. */
function lookText(look: SummaryLook): string[] {
  const join = (items: readonly string[]) => items.filter(Boolean).join(' | ')
  const card = look.card
  const share = `${Math.round(look.adShare * 100)}% of its paid ads`
  return [
    `- ${look.name} (${look.whereUsed}, ${share}): ${card.look}`,
    ...line([
      ['Used for', card.used_for],
      ['Colours', card.colour_recipe.most_common],
      [
        'Colour sets',
        join(
          card.colour_sets.map(
            (set) =>
              `backdrop ${set.backdrop}, second tone ${set.second_tone}, headline ${set.headline}, body text ` +
              `${set.body_text}, accent ${set.accent}`,
          ),
        ),
      ],
      [
        'Lettering',
        join(
          card.lettering.map(
            (role) =>
              `${role.role}: ${role.looks}; ${role.colour}; ${role.size} (closest font ${role.closest_google_font})`,
          ),
        ),
      ],
      ['Devices', join(card.devices.map((device) => `${device.name}: ${device.looks}`))],
      ['Imagery', card.imagery],
      ['Copy', join([card.copy.headline, card.copy.other_texts, card.copy.call_to_action])],
      ['Logo', card.logo],
      ['Keep', card.keep.join('; ')],
      ['Avoid', card.avoid.join('; ')],
      ['Layouts', join(look.layouts.map((layout) => `${layout.name}: ${layout.for_what} ${layout.layout}`.trim()))],
    ]).map((each) => `  ${each}`),
  ]
}

/** Labelled texts as lines, each `- label: text`, the empty ones left out. */
function line(parts: readonly (readonly [string, string])[]): string[] {
  return parts.flatMap(([label, text]) => (text.trim() ? [`- ${label}: ${text.trim()}`] : []))
}

/** `text` cut at the last whole line within `max` characters, or clipped when even its first line is longer. */
function bounded(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.lastIndexOf('\n', max)
  return cut > 0 ? text.slice(0, cut) : text.slice(0, max)
}
