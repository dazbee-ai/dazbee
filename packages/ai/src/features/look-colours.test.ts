import { describe, expect, it } from 'vitest'

import { type ColourRule, freeColours, strictColours } from './look-colours.ts'

const SETS = [
  { backdrop: '#FFE14D', second_tone: '#F2C200', headline: '#1A1A1A', body_text: '#1A1A1A', accent: '#E8412C' },
]
const rule = (colour_source: ColourRule['colour_source']): ColourRule => ({
  colour_source,
  colour_recipe: { most_common: 'backdrop in the pack colour, a darker floor', items: 9, other_ways: [] },
  colour_sets: SETS,
})
const READ = { colours: [{ hex: '#7A1F3D', role: 'backdrop' }] }

describe('a strict ad’s colours line', () => {
  it('keeps the blueprint’s colour structure with the colour taken from this product when its look takes the product’s', () => {
    const line = strictColours(rule('the product'), READ, true)
    expect(line).toContain(
      'The blueprint\'s colours were taken from its own product: [{"hex": "#7A1F3D", "role": "backdrop"}]',
    )
    expect(line).toContain(
      "every part that took its colour from the blueprint's product takes this product's main colour",
    )
    expect(line).toMatch(/The style's recipe, for reference: backdrop in the pack colour, a darker floor$/)
  })

  it('takes the brand’s fixed colours as the blueprint uses them when the product isn’t shown', () => {
    expect(strictColours(rule('the product'), READ, false)).toBe(
      'Colours: the brand\'s fixed colours as the blueprint uses them: [{"hex": "#7A1F3D", "role": "backdrop"}].',
    )
  })

  it('offers the look’s own sets, used as the blueprint uses its colours, when the brand rotates them', () => {
    const line = strictColours(rule('a set the brand rotates'), READ, true)
    expect(line).toContain('"backdrop": "#FFE14D", "second_tone": "#F2C200"')
    expect(line).toMatch(
      /Use it the way the blueprint uses its colours: \[\{"hex": "#7A1F3D", "role": "backdrop"\}\]\.$/,
    )
  })

  it('takes the new scene’s colours in the blueprint’s light when the look’s colours come from the photo', () => {
    expect(strictColours(rule("the photo's scene"), READ, true)).toBe(
      'Colours: the new scene\'s own colours, in the blueprint\'s light and palette ([{"hex": "#7A1F3D", "role": "backdrop"}]); ' +
        "the lettering and devices keep the blueprint's colours.",
    )
  })
})

describe('a free ad’s colours line', () => {
  it('builds the colours from the product by the look’s recipe only when the product is shown', () => {
    expect(freeColours(rule('the product'), true)).toMatch(
      /by the style's recipe: backdrop in the pack colour, a darker floor$/,
    )
    expect(freeColours(rule('the product'), false)).toMatch(
      /^Colours: the brand's fixed colours, by the style's recipe: .*; its sets: \[/,
    )
  })

  it('names the look’s sets for a rotating set and for a photo’s scene', () => {
    expect(freeColours(rule('a set the brand rotates'), true)).toMatch(
      /^Colours: one of the style's own colour sets, .*"#FFE14D"/,
    )
    expect(freeColours(rule("the photo's scene"), true)).toContain("lettering and devices as the style's sets: [{")
  })
})
