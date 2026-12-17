// A planned ad's colours line, written by code from its look's colour rule, as the brand kit lab wrote it
// (`docs/spike/brand-kit-lab/plan.py`, strict_colours and free_colours): from the product, from a set the brand rotates,
// from the photo's scene, or the brand's fixed colours. No call writes it.
import type { FullRead, LookCardAnswer } from '@dazbee/schema'

import { spacedJson } from '../functions/look-card.ts'

/** What a colours line reads of a look's card. */
export type ColourRule = Pick<LookCardAnswer, 'colour_source' | 'colour_recipe' | 'colour_sets'>

/**
 * The colours line of an ad built on the blueprint read as `read`, in a look with the colour rule `card`, showing the
 * product's photo or not. From the product: the blueprint's colour structure, with the colour taken from this
 * product. A rotating set: any of the look's sets, used as the blueprint uses its colours. A photo: the new scene's own
 * colours, in the blueprint's light and palette. Otherwise the brand's fixed colours as the blueprint uses them. A look
 * whose colours come from the product, for an ad that doesn't show it, takes the brand's fixed colours.
 */
export function strictColours(card: ColourRule, read: Pick<FullRead, 'colours'>, productShown: boolean): string {
  const theirs = spacedJson(read.colours)
  const source = card.colour_source
  if (source === 'the product' && productShown)
    return (
      "Colours: from the product, as the brand does in this style. The blueprint's colours were taken from its own " +
      `product: ${theirs}. Keep that structure: every part that took its colour from the blueprint's product takes this product's main ` +
      'colour, read from the attached photo; every part that was a darker or lighter shade of it takes the same shade of ' +
      "the product's colour; white or cream lettering stays as it was. " +
      `The style's recipe, for reference: ${card.colour_recipe.most_common}`
    )
  if (source === 'a set the brand rotates')
    return (
      `Colours: one of the style's own colour sets, the one that suits this ad and its product best: ${spacedJson(card.colour_sets)}. ` +
      `Use it the way the blueprint uses its colours: ${theirs}.`
    )
  if (source === "the photo's scene")
    return (
      `Colours: the new scene's own colours, in the blueprint's light and palette (${theirs}); the lettering and devices ` +
      "keep the blueprint's colours."
    )
  return `Colours: the brand's fixed colours as the blueprint uses them: ${theirs}.`
}

/**
 * The colours line of an ad made fresh in a look with the colour rule `card`, showing the product's photo or not: from
 * the source, the recipe and the sets, as `strictColours` but with no blueprint to follow.
 */
export function freeColours(card: ColourRule, productShown: boolean): string {
  const source = card.colour_source
  const recipe = card.colour_recipe.most_common
  if (source === 'the product' && productShown)
    return (
      "Colours: from the product, as the brand does in this style: read the product's main colour from the attached photo and " +
      `build the ad's colours from it by the style's recipe: ${recipe}`
    )
  const sets = spacedJson(card.colour_sets)
  if (source === 'a set the brand rotates')
    return `Colours: one of the style's own colour sets, the one that suits this ad best: ${sets}, used by the style's recipe: ${recipe}`
  if (source === "the photo's scene")
    return `Colours: the scene's own colours, in the style's light and palette: ${recipe}; lettering and devices as the style's sets: ${sets}`
  return `Colours: the brand's fixed colours, by the style's recipe: ${recipe}; its sets: ${sets}`
}
