import { describe, expect, it } from 'vitest'

import { foldCookie, foldCookieValue, isFolded, SIDEBAR_FOLD_KEY } from './sidebar-fold.ts'

describe('sidebar-fold', () => {
  it('respects explicit pick, falls back to viewport width, and round-trips through the fold cookie', () => {
    expect([
      isFolded('1', false),
      isFolded('0', true),
      isFolded(null, true),
      isFolded(undefined, false),
      isFolded('yes', false),
    ]).toEqual([true, false, true, false, false])
    for (const folded of [true, false]) {
      const [pair] = foldCookie(folded).split(';')
      expect(isFolded(foldCookieValue(`theme=dark; ${pair}; lang=en`), !folded)).toBe(folded)
    }
    expect(foldCookie(true)).toBe(`${SIDEBAR_FOLD_KEY}=1; path=/; max-age=31536000; samesite=lax`)
    expect([foldCookieValue('theme=dark'), foldCookieValue('')]).toEqual([null, null])
  })
})
