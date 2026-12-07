import { describe, expect, it } from 'vitest'

import { needsWelcome, openingBrand, showsBrandList, showsWorkspaceList, sidebarSwitcherMode } from './home.ts'

const brand = (id: string) => ({ id, name: id })

describe('where the app opens (#84)', () => {
  it('opens a workspace with one brand on that brand', () => {
    expect(openingBrand([brand('a')])?.id).toBe('a')
    expect(showsBrandList([brand('a')])).toBe(false)
  })

  it('keeps the list for a second brand, or none', () => {
    expect(openingBrand([brand('a'), brand('b')])).toBeNull()
    expect(openingBrand([])).toBeNull()
    expect(showsBrandList([brand('a'), brand('b')])).toBe(true)
  })
})

describe("the crumb's workspace part", () => {
  const workspace = (id: string) => ({ id, name: id, role: 'owner' as const })

  it('is left out for a person in one workspace', () => {
    expect(showsWorkspaceList([workspace('a')])).toBe(false)
  })

  it('shows once a person is in two workspaces', () => {
    expect(showsWorkspaceList([workspace('a'), workspace('b')])).toBe(true)
  })

  it('hides the sidebar switcher on workspace screens with one workspace, shows workspaces-only for multiple, and full switcher inside a brand', () => {
    expect(sidebarSwitcherMode(undefined, [workspace('a')])).toBe('none')
    expect(sidebarSwitcherMode(undefined, [workspace('a'), workspace('b')])).toBe('workspace')
    expect(sidebarSwitcherMode(brand('x'), [workspace('a')])).toBe('brand')
    expect(sidebarSwitcherMode(brand('x'), [workspace('a'), workspace('b')])).toBe('brand')
  })
})

describe('onboarding (#109)', () => {
  it('opens on onboarding until there is a brand', () => {
    expect(needsWelcome([], false)).toBe(true)
    expect(needsWelcome([brand('a')], false)).toBe(false)
  })

  it('never opens on onboarding for a member limited to some brands, who has none to add', () => {
    expect(needsWelcome([], true)).toBe(false)
  })
})
