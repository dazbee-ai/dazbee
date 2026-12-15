import { expect, it } from 'vitest'

import { parseVariantColor } from './variant-color.ts'

it('normalizes six-digit colors and preserves explicit opacity', () => {
  expect(parseVariantColor(' aa11cc ')).toBe('#AA11CCFF')
  expect(parseVariantColor('#abcDEF00')).toBe('#ABCDEF00')
})
it('rejects incomplete and non-hex cell values', () => {
  for (const raw of ['', '#12345', '#1234567', 'zzzzzz']) expect(parseVariantColor(raw)).toBeNull()
})
