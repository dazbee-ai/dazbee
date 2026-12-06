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

  it('names the brand it was opened on, and opens Settings there, so an invite starts at that brand', () => {
    const [settings] = accountRows(en, {
      workspaceId: 'workspace-1',
      brandId: 'brand 1',
      brandName: 'Snickers',
      signedIn: true,
    })
    expect(settings).toEqual({
      key: 'settings',
      label: 'Settings · Snickers',
      href: '/w/workspace-1/settings?brand=brand%201',
    })
  })
})
