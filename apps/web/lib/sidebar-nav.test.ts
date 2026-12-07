import { describe, expect, it } from 'vitest'

import { isNavCurrent } from './sidebar-nav.ts'

describe('isNavCurrent', () => {
  it('matches exact hrefs, aliases, and nested section prefixes', () => {
    const home = { href: '/w/a/brands/b', exact: true, also: ['/w/a/brands/b/designs'] }
    expect(isNavCurrent('/w/a/brands/b', home)).toBe(true)
    expect(isNavCurrent('/w/a/brands/b/projects', home)).toBe(false)
    expect(isNavCurrent('/w/a/brands/b/designs', home)).toBe(true)
    expect(isNavCurrent('/w/a/brands/b/projects/p', { href: '/w/a/brands/b/projects', exact: false })).toBe(true)
  })
})
