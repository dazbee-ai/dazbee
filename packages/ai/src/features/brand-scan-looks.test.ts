// A scan's looks worked on stage by stage, outside a scan: which looks of the group call's answer are kept, and what a
// look kept is stored as once its card call has answered.
import { describe, expect, it } from 'vitest'

import {
  BRAND_SCAN_CALL,
  type CallOutput,
  FullRead,
  LOOK_CARD_CALL_INDEXES,
  LOOKS_ASSIGN_CALL_INDEXES,
} from '@dazbee/schema'

import { pngOf } from '../test-ai.ts'
import { type LookPastAd, looksStaged, noLooks } from './brand-scan-looks.ts'
import { madeUpCard, readOf, runOf } from './test-brand-scan.ts'
import { flowWorkspace } from './test-features.ts'

/** A look as the group call answers it, its examples and members the designs numbered `members`. */
function look(name: string, members = [1, 2, 3]) {
  return { name, what_makes_it: 'made up', tells_apart: 'made up', examples: members.slice(0, 3), members }
}

/** A text call's answer of `json`. */
function answered(json: unknown): CallOutput {
  return { kind: 'text', text: '', json }
}

describe('the group stage', () => {
  it('keeps a look named as an earlier one only once, whatever its case, and at most five looks', async () => {
    const on = runOf(await flowWorkspace())
    const state = noLooks()
    const answers = new Map([
      [
        BRAND_SCAN_CALL.looksGroup,
        answered({ styles: ['A', 'B', 'A', 'b', 'C', 'D', 'E', 'F'].map((name) => look(name)), outliers: [] }),
      ],
    ])
    await looksStaged(on, 'a brand', [BRAND_SCAN_CALL.looksGroup], {}, async () => {}, state, answers)
    expect(state.grouped.map((each) => each.name)).toEqual(['A', 'B', 'C', 'D', 'E'])
  })
})

describe('the card stage', () => {
  it('stores each look its card call answered, its layouts by their designs’ leads, with its sheet; a look whose card failed is left out', async () => {
    const on = runOf(await flowWorkspace())
    const state = noLooks()
    const pictures = await Promise.all(
      [1, 2, 3, 4, 5, 6].map(async (n) => on.files.save(await pngOf(40, 40, [n * 30, 90, 90, 255]), 'image/png')),
    )
    const ad = (n: number): LookPastAd => {
      return {
        pastAdId: `ad${n}`,
        source: 'meta',
        daysRunning: 10,
        fullRead: FullRead.parse(readOf(n, `Headline ${n}`)),
        pictureKey: pictures[n - 1] ?? '',
        notes: 'none',
        slides: [],
      }
    }
    state.designs = [1, 2, 3, 4, 5, 6].map((n) => ({ lead: ad(n), repeats: [], varies: [] }))
    const answers = new Map<number, CallOutput>([
      [BRAND_SCAN_CALL.looksGroup, answered({ styles: [look('A', [1, 3, 5]), look('B', [2, 4, 6])], outliers: [] })],
      [
        LOOKS_ASSIGN_CALL_INDEXES[0] ?? -1,
        answered({ items: [1, 2, 3, 4, 5, 6].map((n) => ({ n, style: n % 2 === 1 ? 'A' : 'B', fit: 3 })) }),
      ],
      // Look A's card puts its designs 1 and 3 in one layout and 2 in the other, and names a design it wasn't shown.
      [LOOK_CARD_CALL_INDEXES[0] ?? -1, answered(madeUpCard([1, 2, 3, 9]))],
    ])
    const stage = (calls: readonly number[]) => looksStaged(on, 'a brand', calls, {}, async () => {}, state, answers)
    await stage([BRAND_SCAN_CALL.looksGroup])
    await stage(LOOKS_ASSIGN_CALL_INDEXES)
    expect(state.cards.map((designs) => designs.map((design) => design.picture))).toEqual([
      [pictures[0], pictures[2], pictures[4]],
      [pictures[1], pictures[3], pictures[5]],
    ])
    await stage(LOOK_CARD_CALL_INDEXES)

    expect(state.built).toBe(true)
    expect(state.kit).toHaveLength(1)
    const [stored] = state.kit
    expect(stored).toMatchObject({ name: 'A', designs: 3, leads: ['ad1', 'ad3', 'ad5'] })
    expect(stored?.layouts.map((layout) => [layout.name, layout.pastAds])).toEqual([
      ['Layout one', ['ad1', 'ad5']],
      ['Layout two', ['ad3']],
    ])
    expect(stored?.card).not.toHaveProperty('kinds')
    const sheet = await on.files.read(stored?.sheetKey ?? '')
    expect([...sheet.slice(0, 2)]).toEqual([0xff, 0xd8])
  })

  it('keeps nothing when every card call failed, so the past ads keep the looks an earlier scan gave them', async () => {
    const on = runOf(await flowWorkspace())
    const state = noLooks()
    const picture = await on.files.save(await pngOf(40, 40, [90, 90, 90, 255]), 'image/png')
    state.designs = [1, 2, 3].map((n) => ({
      lead: {
        pastAdId: `ad${n}`,
        source: 'instagram' as const,
        daysRunning: null,
        fullRead: FullRead.parse(readOf(n, 'Headline')),
        pictureKey: picture,
        notes: 'none',
        slides: [],
      },
      repeats: [],
      varies: [],
    }))
    const answers = new Map<number, CallOutput>([
      [BRAND_SCAN_CALL.looksGroup, answered({ styles: [look('A')], outliers: [] })],
      [LOOKS_ASSIGN_CALL_INDEXES[0] ?? -1, answered({ items: [1, 2, 3].map((n) => ({ n, style: 'A', fit: 2 })) })],
    ])
    const stage = (calls: readonly number[]) => looksStaged(on, 'a brand', calls, {}, async () => {}, state, answers)
    await stage([BRAND_SCAN_CALL.looksGroup])
    await stage(LOOKS_ASSIGN_CALL_INDEXES)
    await stage(LOOK_CARD_CALL_INDEXES)
    expect(state.built).toBe(false)
    expect(state.kit).toEqual([])
  })
})
