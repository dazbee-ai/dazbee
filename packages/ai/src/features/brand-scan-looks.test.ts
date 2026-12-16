// A scan's looks worked on stage by stage, outside a scan: which looks of the group call's answer are kept.
import { describe, expect, it } from 'vitest'

import { BRAND_SCAN_CALL } from '@dazbee/schema'

import { looksStaged, noLooks } from './brand-scan-looks.ts'
import { runOf } from './test-brand-scan.ts'
import { flowWorkspace } from './test-features.ts'

/** A look as the group call answers it, its examples and members the designs numbered 1 to 3. */
function look(name: string) {
  return { name, what_makes_it: 'made up', tells_apart: 'made up', examples: [1, 2, 3], members: [1, 2, 3] }
}

describe('the group stage', () => {
  it('keeps a look named as an earlier one only once, whatever its case, and at most five looks', async () => {
    const on = runOf(await flowWorkspace())
    const state = noLooks()
    const answers = new Map([
      [
        BRAND_SCAN_CALL.looksGroup,
        {
          kind: 'text' as const,
          text: '',
          json: { styles: ['A', 'B', 'A', 'b', 'C', 'D', 'E', 'F'].map(look), outliers: [] },
        },
      ],
    ])
    await looksStaged(on, 'a brand', [BRAND_SCAN_CALL.looksGroup], {}, async () => {}, state, answers)
    expect(state.grouped.map((each) => each.name)).toEqual(['A', 'B', 'C', 'D', 'E'])
  })
})
