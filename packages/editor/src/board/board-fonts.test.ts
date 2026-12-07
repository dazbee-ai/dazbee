import { describe, expect, it } from 'vitest'

import { BOARD_USES } from './board-fonts.ts'
import { BOARD_WEIGHTS, FONT_STYLE_FAMILIES } from './board-text.ts'

describe('BOARD_USES', () => {
  it('asks for each font style family at each weight, upright and italic, so marks draw', () => {
    for (const family of Object.values(FONT_STYLE_FAMILIES))
      for (const weight of BOARD_WEIGHTS)
        for (const style of ['normal', 'italic']) expect(BOARD_USES).toContainEqual({ family, weight, style })
  })
})
