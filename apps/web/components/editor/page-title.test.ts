import { describe, expect, it } from 'vitest'

import { pageTitle } from './page-title.ts'

describe('pageTitle', () => {
  it('keeps matching default page names unnumbered and numbers custom or shifted page names', () => {
    const words = { numbered: '{n}. {name}', newName: 'Page {n}' }
    expect(pageTitle(words, 2, 'Page 2')).toBe('Page 2')
    expect(pageTitle(words, 1, 'Launch')).toBe('1. Launch')
    expect(pageTitle(words, 2, 'Page 1')).toBe('2. Page 1')
  })
})
