import { describe, expect, it } from 'vitest'

import { isNavCurrent } from './sidebar-nav.ts'

const home = { href: '/w/a/brands/b', exact: true, also: ['/w/a/brands/b/designs'] }

describe('isNavCurrent', () => {
  it('marks Home on its own address only, not on the pages under it', () => {
    expect(isNavCurrent('/w/a/brands/b', home)).toBe(true)
    expect(isNavCurrent('/w/a/brands/b/projects', home)).toBe(false)
  })

  it('marks Home on Designs, which it stands for', () => {
    expect(isNavCurrent('/w/a/brands/b/designs', home)).toBe(true)
  })

  it('marks a section on the pages under it', () => {
    expect(isNavCurrent('/w/a/brands/b/projects/p', { href: '/w/a/brands/b/projects', exact: false })).toBe(true)
  })
})
