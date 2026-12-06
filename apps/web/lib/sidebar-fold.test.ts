import { describe, expect, it } from 'vitest'

import { foldCookie, foldCookieValue, isFolded, SIDEBAR_FOLD_KEY } from './sidebar-fold.ts'

describe('isFolded', () => {
  it('follows the pick where there is one, on any screen', () => {
    expect(isFolded('1', false)).toBe(true)
    expect(isFolded('0', true)).toBe(false)
  })

  it('folds on a narrow screen and opens on a wide one where there is no pick', () => {
    expect(isFolded(null, true)).toBe(true)
    expect(isFolded(undefined, false)).toBe(false)
    expect(isFolded('yes', false)).toBe(false)
  })
})

describe('the fold cookie', () => {
  it('is read back as the pick it keeps, among other cookies', () => {
    for (const folded of [true, false]) {
      const [pair] = foldCookie(folded).split(';')
      expect(isFolded(foldCookieValue(`theme=dark; ${pair}; lang=en`), !folded)).toBe(folded)
    }
  })

  it('keeps the pick a year, for every page', () => {
    expect(foldCookie(true)).toBe(`${SIDEBAR_FOLD_KEY}=1; path=/; max-age=31536000; samesite=lax`)
  })

  it('is no pick where the cookie is not there', () => {
    expect(foldCookieValue('theme=dark')).toBeNull()
    expect(foldCookieValue('')).toBeNull()
  })
})
