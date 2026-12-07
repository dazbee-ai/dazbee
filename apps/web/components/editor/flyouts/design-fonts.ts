// The font families a design's text is drawn in, for the Brand panel's In this design tab.
import { type Design, fontUses, type Variables } from '@dazbee/schema'

/** Each family the design's texts and their runs set, once, sorted by name; brand-bound ones as `variables` give them. */
export function designFonts(design: Design, variables?: Variables): string[] {
  return [...new Set(fontUses(design, variables).map((use) => use.family))].sort((a, b) => a.localeCompare(b))
}
