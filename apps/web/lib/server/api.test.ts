// Server API client security & routing: signInLink sanitization, early-access refusals, role/access fallback, and 401 redirects.
import { redirect } from 'next/navigation'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import {
  ApiFailure,
  call,
  completeSignIn,
  findMe,
  getAccess,
  getRole,
  getWorkspace,
  listDesigns,
  listFonts,
  signInLink,
} from './api.ts'

const ME = {
  id: 'user-1',
  name: 'Ada',
  email: 'ada@example.com',
  workspaces: [
    { id: 'workspace-1', name: 'Harbour', role: 'owner', limited: false },
    { id: 'workspace-2', name: 'Agency', role: 'editor', limited: true },
  ],
  open: 'workspace-1',
}

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))

let askedWithQuery: string[]

beforeEach(() => {
  askedWithQuery = []
  vi.mocked(redirect).mockClear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const { pathname: path, search } = new URL(url)
      askedWithQuery.push(path + search)
      const body =
        path === '/me'
          ? ME
          : path === '/auth/sign-in-url'
            ? { url: 'https://auth.example.com/authorize' }
            : path.endsWith('/designs') || path.endsWith('/fonts')
              ? []
              : { id: 'workspace-1', name: 'Harbour' }
      return new Response(JSON.stringify(body), { status: 200 })
    }),
  )
})

describe('server api client', () => {
  it('sanitizes invitation tokens on signInLink and handles completeSignIn success, early-access refusal, and errors', async () => {
    expect(await signInLink('a-state-of-sixteen-or-more')).toBe('https://auth.example.com/authorize')
    await signInLink('a-state-of-sixteen-or-more', 'invite_Token-1')
    await signInLink('a-state-of-sixteen-or-more', 'not a token&x=1')
    expect(askedWithQuery).toEqual([
      '/auth/sign-in-url?state=a-state-of-sixteen-or-more',
      '/auth/sign-in-url?state=a-state-of-sixteen-or-more&invitationToken=invite_Token-1',
      '/auth/sign-in-url?state=a-state-of-sixteen-or-more',
    ])

    const answer = (status: number, body: unknown) =>
      vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify(body), { status }))
    answer(200, { token: 'a-session-token', expiresAt: 1, open: 'workspace-1' })
    expect(await completeSignIn('a-code')).toEqual({ token: 'a-session-token', expiresAt: 1, open: 'workspace-1' })
    for (const reason of ['early-access', 'open-invite']) {
      answer(403, { error: 'Dazbee is in early access', reason })
      expect(await completeSignIn('a-code')).toEqual({ refused: reason })
    }
    answer(403, { error: 'Forbidden' })
    await expect(completeSignIn('a-code')).rejects.toBeInstanceOf(ApiFailure)
    answer(400, { error: 'That sign-in did not work', reason: 'early-access' })
    await expect(completeSignIn('a-code')).rejects.toBeInstanceOf(ApiFailure)
  })

  it('defaults unknown workspaces to limited reviewer and lowercases workspace IDs in paths', async () => {
    expect(await getAccess('WORKSPACE-2')).toEqual({ role: 'editor', limited: true })
    expect(await getAccess('workspace-3')).toEqual({ role: 'reviewer', limited: true })
    expect(await getRole('WORKSPACE-1')).toBe('owner')
    expect(await getRole('workspace-3')).toBe('reviewer')

    askedWithQuery = []
    await getWorkspace('Workspace-1')
    await listDesigns('WORKSPACE-1', 'brand-1')
    await listFonts('workspace-1', 'brand-1', ['DM Sans', 'Playfair Display'])
    expect(askedWithQuery).toEqual([
      '/workspaces/workspace-1',
      '/workspaces/workspace-1/brands/brand-1/designs',
      '/workspaces/workspace-1/brands/brand-1/fonts?family=DM+Sans&family=Playfair+Display',
    ])
  })

  it('redirects 401 calls and early-access revocations to /login, while findMe returns null on plain 401', async () => {
    const answer401 = (body: unknown) =>
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify(body), { status: 401 })),
      )

    answer401({ error: 'Dazbee is in early access', reason: 'early-access' })
    await call(z.null(), '/me').catch(() => {})
    expect(redirect).toHaveBeenCalledWith('/login?error=early-access')

    vi.mocked(redirect).mockClear()
    await findMe()
    expect(redirect).toHaveBeenCalledWith('/login?error=early-access')

    vi.mocked(redirect).mockClear()
    answer401({ error: 'Sign in first' })
    expect(await findMe()).toBeNull()
    expect(redirect).not.toHaveBeenCalled()

    await call(z.null(), '/me').catch(() => {})
    expect(redirect).toHaveBeenCalledWith('/login')
  })
})
