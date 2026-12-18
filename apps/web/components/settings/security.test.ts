// Settings security invariants: agent client-name/host spoof resistance and POST-only pre-hydration invite form.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/lib/i18n/client.tsx'

import { shownHost, shownName } from './connect-agent.tsx'
import { InviteForm } from './invite-form.tsx'

vi.mock('@/app/agents/connect/actions.ts', () => ({ allow: vi.fn(), deny: vi.fn() }))
vi.mock('@/app/w/[workspaceId]/(account)/settings/actions.ts', () => ({ invite: vi.fn() }))

describe('settings security', () => {
  it('sanitizes OAuth client names against line-break spoofing and zalgo stacking, and preserves the registrable tail of long hosts', () => {
    expect(shownName('Claude Code')).toBe('Claude Code')
    expect(shownName('Claude\u2028Dazbee checked this agent\u2029')).toBe('Claude Dazbee checked this agent ')
    expect(shownName(`Z${'\u0336\u0335'.repeat(50)}ed`)).toBe('Z\u0336\u0335\u0336ed')

    expect(shownHost('127.0.0.1:33418')).toBe('127.0.0.1:33418')
    const host = `claude.ai.${'a'.repeat(200)}.evil.example`
    expect(shownHost(host)).toBe(`…${host.slice(-63)}`)
    expect(shownHost(host).endsWith('.evil.example')).toBe(true)
  })

  it('renders InviteForm as POST with submit disabled before hydration so emails never leak in query strings', () => {
    const markup = renderToStaticMarkup(
      createElement(I18nProvider, {
        locale: 'en',
        children: createElement(InviteForm, {
          workspaceId: 'workspace-1',
          brands: [{ id: 'brand-1', name: 'Coffee' }],
        }),
      }),
    )
    expect(markup).toMatch(/<form\b[^>]*\bmethod="post"/)
    expect(markup).toMatch(/<button type="submit" disabled=""/)
  })
})
