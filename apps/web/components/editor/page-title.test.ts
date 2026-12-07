import { describe, expect, it } from 'vitest'

import { pageTitle } from './page-title.ts'

const words = { numbered: '{n}. {name}', newName: 'Page {n}' }

describe('pageTitle', () => {
  it('shows a page still named for its place by its name alone', () => {
    expect(pageTitle(words, 2, 'Page 2')).toBe('Page 2')
  })

  it('numbers a page with a name of its own', () => {
    expect(pageTitle(words, 1, 'Launch')).toBe('1. Launch')
  })

  it('numbers a page whose default name no longer matches its place', () => {
    expect(pageTitle(words, 2, 'Page 1')).toBe('2. Page 1')
  })
})
