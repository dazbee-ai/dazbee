import { describe, expect, it } from 'vitest'

import { en } from '@/lib/i18n/en.ts'

import { accountRows } from './account-menu.tsx'

describe('accountRows', () => {
  it('holds Settings and Sign out, and nothing else', () => {
    expect(accountRows(en, { workspaceId: 'workspace-1', signedIn: true }).map((row) => row.label)).toEqual([
      'Settings',
      'Sign out',
    ])
  })

  it('leaves Sign out out with no session to end', () => {
    expect(accountRows(en, { workspaceId: 'workspace-1', signedIn: false }).map((row) => row.key)).toEqual(['settings'])
  })

  it("opens the workspace's Settings", () => {
    expect(accountRows(en, { workspaceId: 'workspace-1', signedIn: true })[0]?.href).toBe('/w/workspace-1/settings')
  })

  it('keeps the Settings label plain and carries brand and return path in the query string', () => {
    const [settings] = accountRows(en, {
      workspaceId: 'workspace-1',
      brandId: 'brand 1',
      brandName: 'Snickers',
      from: '/w/workspace-1/brands/brand%201/assets',
      signedIn: true,
    })
    expect(settings).toEqual({
      key: 'settings',
      label: 'Settings',
      href: '/w/workspace-1/settings?brand=brand+1&from=%2Fw%2Fworkspace-1%2Fbrands%2Fbrand%25201%2Fassets',
    })
  })
})
