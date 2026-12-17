// Which looks a rebuild keeps switched off: matched by every version of the past ads a switched-off look held.
import { describe, expect, it } from 'vitest'

import { carriedOff } from './brand-kit-looks.ts'
import type { BuiltLook } from './brand-scan-looks.ts'

/** A built look of id `id` whose designs are `designs`, each its versions' past ad ids, the first its lead. */
function built(id: string, designs: string[][]): Pick<BuiltLook, 'look' | 'stored'> {
  const ad = (pastAdId: string) => ({ pastAdId })
  const members = designs.map(([lead = '', ...repeats]) => ({ lead: ad(lead), repeats: repeats.map(ad) }))
  return { look: { members }, stored: { id } } as unknown as Pick<BuiltLook, 'look' | 'stored'>
}

describe('carriedOff', () => {
  it('keeps a look off when the new look holds most of its past ads, though another version now leads', () => {
    const off = ['a', 'b', 'c'].map((id) => ({ id, lookId: 'old' }))
    const looks = [built('new', [['c', 'a'], ['b']]), built('other', [['z']])]
    expect(carriedOff(off, looks)).toEqual({ off: ['new'], backOn: [] })
  })

  it('counts only the past ads the build found again, and turns a look back on when it holds too few', () => {
    const off = [
      { id: 'a', lookId: 'old' },
      { id: 'gone-1', lookId: 'old' },
      { id: 'gone-2', lookId: 'old' },
    ]
    expect(carriedOff(off, [built('new', [['a']])])).toEqual({ off: ['new'], backOn: [] })
    const split = ['a', 'b', 'c', 'd'].map((id) => ({ id, lookId: 'old' }))
    expect(carriedOff(split, [built('one', [['a'], ['b']]), built('two', [['c'], ['d']])])).toEqual({
      off: [],
      backOn: ['old'],
    })
  })
})
