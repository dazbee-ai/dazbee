import { parseHexColor } from '@dazbee/schema'

/** Accept pasted RGB and RGBA hex values and keep partial edits out of the design. */
export function parseVariantColor(input: string): string | null {
  return parseHexColor(input)
}
