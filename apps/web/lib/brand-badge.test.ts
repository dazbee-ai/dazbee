import { describe, expect, it } from 'vitest'

import { BRAND_BADGES, brandBadge } from './brand-badge.ts'

describe('brandBadge', () => {
  it('gives a brand the same colours every time', () => {
    expect(brandBadge('dev-brand-coffee')).toBe(brandBadge('dev-brand-coffee'))
  })

  it('spreads brands over all the fills', () => {
    const seen = new Set(Array.from({ length: 200 }, (_, n) => brandBadge(`brand-${n}`)))
    expect(seen.size).toBe(BRAND_BADGES.length)
  })
})
