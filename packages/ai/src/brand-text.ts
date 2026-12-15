// The brand as AI functions read it: the brand kit's facts (name, colours, fonts and voice) and the brand profile's
// fields in words, each field as the person edited it or else as the scan found it, empty fields left out, the whole
// bounded in length. When the profile holds a brand style, its colour sets, lettering, text styles and kinds of ad
// stand in for the look, kinds of ad, devices, dos and don'ts the scan wrote, unless the person edited those.
import type { BrandFacts, BrandProfile, BrandStyleAnswer, ProfileFieldName } from '@dazbee/schema'

/** The most characters of the brand's text, so a long profile never crowds out the rest of a prompt. */
export const BRAND_TEXT_MAX = 14000

/** The profile fields a brand style stands in for, when the person left them as scanned. */
const STYLED_FIELDS: ReadonlySet<ProfileFieldName> = new Set(['look', 'adKinds', 'devices', 'dos', 'donts'])

/** The profile fields the brand's text holds, in order, with their labels; voice is the kit's, written with the facts. */
const PROFILE_LINES: readonly (readonly [Exclude<ProfileFieldName, 'voice'>, string])[] = [
  ['oneLine', 'In one line'],
  ['audience', 'Audience'],
  ['pains', 'Their pains'],
  ['positioning', 'Positioning'],
  ['productLines', 'Product lines'],
  ['offersSeen', 'Offers seen in its ads'],
  ['look', 'Look'],
  ['adKinds', 'Kinds of ad it runs'],
  ['dos', 'Do'],
  ['donts', "Don't"],
  ['loudness', 'How loud its ads are'],
  ['devices', 'Recurring devices'],
  ['finishWords', 'Words for its finish'],
]

/**
 * The brand's text for an AI function: its facts, then its profile, at most `max` characters. Lines past the bound
 * are left out whole, from the end, so the facts are the last to go.
 */
export function brandText(facts: BrandFacts, profile: BrandProfile | null, max = BRAND_TEXT_MAX): string {
  const factLines = [
    facts.name && `- Name: ${facts.name}`,
    facts.colors.length > 0 && `- Colours: ${facts.colors.join(', ')}`,
    facts.fonts.length > 0 && `- Fonts: ${facts.fonts.join(', ')}`,
    facts.voice && `- Voice: ${facts.voice}`,
  ].filter((line): line is string => Boolean(line))
  const profileLines = profile ? profileText(profile) : []
  const parts = [
    factLines.length > 0 ? `The brand's facts:\n${factLines.join('\n')}` : '',
    profileLines.length > 0 ? `What the brand is like:\n${profileLines.join('\n')}` : '',
  ].filter(Boolean)
  return bounded(parts.join('\n\n'), max)
}

/**
 * The profile's non-empty fields as lines, each as the person edited it or else as the scan found it; with a brand
 * style, its lines in place of the look, the fields it stands in for left out unless edited.
 */
function profileText(profile: BrandProfile): string[] {
  const style = profile.style?.answer
  const lines: string[] = []
  for (const [name, label] of PROFILE_LINES) {
    if (style && STYLED_FIELDS.has(name) && profile[name].edited === undefined) {
      if (name === 'look') lines.push(...styleLines(style))
      continue
    }
    const text = fieldText(name, profile)
    if (text) lines.push(`- ${label}: ${text}`)
  }
  return lines
}

/** The brand style in words: how its ads look, their colours, lettering, kinds and rules, each list as one line. */
function styleLines(style: BrandStyleAnswer): string[] {
  const join = (items: string[]) => items.filter(Boolean).join(' | ')
  const count = (ads: number[]) => `${ads.length} of its ads`
  return [
    ['Look', style.summary],
    ['Colours', style.colour_rule],
    ['Colours its ads keep', join(style.fixed_colours.map((c) => `${c.name} ${c.hex} (${c.role})`))],
    [
      'Colour sets its ads use',
      join(
        style.colour_sets.map(
          (set) =>
            `${set.name} (${count(set.ads)}): backdrop ${set.backdrop}, second tone ${set.second_tone}, headline ` +
            `${set.headline}, small text ${set.small_text}, accent ${set.accent}`,
        ),
      ),
    ],
    [
      'Lettering',
      join(
        style.type_roles.map(
          (role) =>
            `${role.role}: ${role.looks}; ${role.case}; ${role.alignment}; ${role.colour}; ${role.size} ` +
            `(closest font ${role.closest_font})`,
        ),
      ),
    ],
    [
      'Text styles',
      join(style.text_styles.map((text) => `${text.name} (${text.role}): ${text.use} Colour: ${text.colour}`)),
    ],
    [
      'Recurring devices',
      join(style.devices.map((device) => `${device.name} (${count(device.ads)}): ${device.looks}`)),
    ],
    ['Photography', style.photography],
    ['Copy', style.copy],
    [
      'Kinds of ad it runs',
      join(
        style.layouts.map(
          (layout) =>
            `${layout.name} (${count(layout.ads)}): ${layout.recipe} Product: ${layout.product}: ${layout.when}`,
        ),
      ),
    ],
    ['Always', style.always.join('; ')],
    ['Never', style.never.join('; ')],
  ].flatMap(([label, text]) => (text?.trim() ? [`- ${label}: ${text.trim()}`] : []))
}

/** One field's value in words; empty when the field holds nothing. */
function fieldText(name: Exclude<ProfileFieldName, 'voice'>, profile: BrandProfile): string {
  if (name === 'productLines') {
    const lines = profile.productLines.edited ?? profile.productLines.scanned
    return lines.map((line) => `${line.name} (${line.kind})`).join('; ')
  }
  if (name === 'adKinds') {
    const kinds = profile.adKinds.edited ?? profile.adKinds.scanned
    return kinds.map((kind) => [kind.name, kind.look, kind.when].filter(Boolean).join(': ')).join('; ')
  }
  const field = profile[name]
  const value = field.edited ?? field.scanned
  return (Array.isArray(value) ? value.filter(Boolean).join('; ') : value).trim()
}

/** `text` cut at the last whole line within `max` characters, or clipped when even its first line is longer. */
function bounded(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.lastIndexOf('\n', max)
  return cut > 0 ? text.slice(0, cut) : text.slice(0, max)
}
