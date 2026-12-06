import { describe, expect, it } from 'vitest'

import { shownPercent } from './usage-meter.tsx'

describe('shownPercent', () => {
  it('rounds to a whole percentage and keeps it between 0 and 100', () => {
    expect(shownPercent(61.6)).toBe(62)
    expect(shownPercent(-3)).toBe(0)
    expect(shownPercent(140)).toBe(100)
  })

  it('shows 0% rather than a broken meter when the usage is no number', () => {
    expect(shownPercent(Number.NaN)).toBe(0)
    expect(shownPercent(Number.POSITIVE_INFINITY)).toBe(0)
  })
})
