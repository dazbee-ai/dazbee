// Settings server actions: invite/role/brand/member/account/agent-access validation, API payloads, error handling & session teardown.
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  changeBrands,
  changeRole,
  deleteMyAccount,
  endAgentAccess,
  handOver,
  invite,
  leave,
  remove,
  resend,
  revoke,
} from './actions.ts'

const picked = vi.hoisted(() => ({ locale: undefined as string | undefined, deleted: [] as string[] }))

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => (name === 'locale' && picked.locale ? { value: picked.locale } : undefined),
    has: (name: string) => name === 'dazbee_session',
    delete: (name: string) => picked.deleted.push(name),
  })),
}))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

const INVITE = {
  id: 'invite-1',
  email: 'ada@example.com',
  role: 'editor',
  brandIds: null,
  expiresAt: '2099-01-08T00:00:00.000Z',
  link: 'http://localhost:3000/dev/accept?invite=provider-1',
}
const MEMBER = { id: 'user-2', name: 'Ada', email: 'ada@example.com', role: 'reviewer', brandIds: null }

let asked: { method: string; path: string; body: unknown }[]
let answer: { status: number; body: unknown }
let answers: Record<string, { status: number; body: unknown }>

const form = (fields: Record<string, string | string[]>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) for (const each of [value].flat()) data.append(name, each)
  return data
}

beforeEach(() => {
  asked = []
  picked.locale = undefined
  picked.deleted = []
  answer = { status: 201, body: INVITE }
  answers = {}
  vi.mocked(revalidatePath).mockReset()
  vi.mocked(redirect).mockReset()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      asked.push({
        method: init?.method ?? 'GET',
        path: new URL(url).pathname,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      })
      const { status, body } = answers[new URL(url).pathname] ?? answer
      return status === 204 ? new Response(null, { status: 204 }) : new Response(JSON.stringify(body), { status })
    }),
  )
})

describe('invite, resend, and revoke', () => {
  it('lowercases email/workspace, scopes chosen brands only for non-admins, and revalidates', async () => {
    expect(await invite('WORKSPACE-1', null, form({ email: ' Ada@Example.com ', role: 'editor' }))).toEqual({
      sent: 'ada@example.com',
    })
    await invite('ws-1', null, form({ email: 'a@b.com', role: 'reviewer', brands: 'chosen', brand: ['b1', 'b2'] }))
    await invite('ws-1', null, form({ email: 'a@b.com', role: 'admin', brands: 'chosen', brand: ['b1'] }))
    expect(asked).toEqual([
      {
        method: 'POST',
        path: '/workspaces/workspace-1/invites',
        body: { email: 'ada@example.com', role: 'editor', brandIds: null },
      },
      {
        method: 'POST',
        path: '/workspaces/ws-1/invites',
        body: { email: 'a@b.com', role: 'reviewer', brandIds: ['b1', 'b2'] },
      },
      { method: 'POST', path: '/workspaces/ws-1/invites', body: { email: 'a@b.com', role: 'admin', brandIds: null } },
    ])
    expect(revalidatePath).toHaveBeenCalledWith('/w/WORKSPACE-1/settings')
  })

  it('rejects invalid email, owner role, and empty chosen brands client-side without calling API', async () => {
    expect(await invite('ws-1', null, form({ email: 'not an email', role: 'editor' }))).toHaveProperty('error')
    expect(await invite('ws-1', null, form({ email: 'ada@example.com', role: 'owner' }))).toHaveProperty('error')
    expect(
      await invite('ws-1', null, form({ email: 'ada@example.com', role: 'editor', brands: 'chosen' })),
    ).toMatchObject({ field: 'brands' })
    expect(asked).toEqual([])
  })

  it('maps known 4xx/409 invite/resend/revoke API errors and rethrows 500s', async () => {
    answer = { status: 400, body: { error: 'ada@example.com is already a member' } }
    expect(await invite('ws-1', null, form({ email: 'ada@example.com', role: 'admin' }))).toEqual({
      error: 'ada@example.com is already a member.',
    })
    answer = { status: 200, body: INVITE }
    expect(await resend('ws-1', 'inv-1')).toBeNull()
    answer = { status: 404, body: { error: 'No such invite' } }
    expect(await resend('ws-1', 'inv-1')).toBe('This invite was accepted, revoked or has expired.')
    answer = { status: 204, body: null }
    expect(await revoke('ws-1', 'inv-1')).toBeNull()
    expect(asked.at(-1)).toEqual({ method: 'DELETE', path: '/workspaces/ws-1/invites/inv-1', body: null })
    answer = { status: 500, body: { error: 'Something went wrong on our side' } }
    await expect(revoke('ws-1', 'inv-1')).rejects.toThrow('Something went wrong on our side')
  })
})

describe('member management and agent accesses', () => {
  it('dispatches role, brand, remove, handOver, and endAgentAccess mutations and surfaces API refusals', async () => {
    answer = { status: 200, body: MEMBER }
    expect(await changeRole('ws-1', 'u-2', 'reviewer')).toBeNull()
    expect(await changeBrands('ws-1', 'u-2', ['b-1'])).toBeNull()
    expect(await changeBrands('ws-1', 'u-2', null)).toBeNull()
    answer = { status: 204, body: null }
    expect(await remove('ws-1', 'u-2')).toBeNull()
    expect(await handOver('ws-1', 'u-2')).toBeNull()
    expect(await endAgentAccess('ws-1', 'acc-1')).toBeNull()
    expect(asked).toEqual([
      { method: 'PATCH', path: '/workspaces/ws-1/members/u-2', body: { role: 'reviewer' } },
      { method: 'PATCH', path: '/workspaces/ws-1/members/u-2', body: { brandIds: ['b-1'] } },
      { method: 'PATCH', path: '/workspaces/ws-1/members/u-2', body: { brandIds: null } },
      { method: 'DELETE', path: '/workspaces/ws-1/members/u-2', body: null },
      { method: 'POST', path: '/workspaces/ws-1/members/u-2/owner', body: null },
      { method: 'DELETE', path: '/workspaces/ws-1/agent-accesses/acc-1', body: null },
    ])

    answer = { status: 403, body: { error: 'Only the Owner can hand over Owner' } }
    expect(await handOver('ws-1', 'u-2')).toContain('Only the Owner can hand over Owner')
    answer = { status: 404, body: { error: 'No such agent access' } }
    expect(await endAgentAccess('ws-1', 'acc-1')).toBe('This agent’s access has already ended.')
  })
})

describe('leave and deleteMyAccount', () => {
  const meOpening = (open: string | null) => ({
    status: 200,
    body: { id: 'user-1', name: 'Ada', email: 'ada@example.com', workspaces: [], open },
  })

  it('redirects to next workspace on leave, signs out when leaving last workspace, and blocks owner leaving', async () => {
    answer = { status: 204, body: null }
    answers = { '/me': meOpening('ws-2') }
    await leave('ws-1')
    expect(redirect).toHaveBeenCalledWith('/w/ws-2')
    expect(picked.deleted).toEqual([])

    answers = {
      '/me': meOpening(null),
      '/auth/sign-out': { status: 200, body: { logoutUrl: 'https://auth.example.test/logout?session_id=s1' } },
    }
    await leave('ws-1')
    expect(picked.deleted).toEqual(['dazbee_session'])
    expect(redirect).toHaveBeenCalledWith('https://auth.example.test/logout?session_id=s1')

    vi.mocked(redirect).mockReset()
    answer = { status: 400, body: { error: 'Hand over Owner first' } }
    expect(await leave('ws-1')).toBe('Hand over Owner to an Admin before you leave.')
    expect(redirect).not.toHaveBeenCalled()
  })

  it('deletes account & session cookie, handles idempotent 404, and preserves session on 409 conflict', async () => {
    answer = { status: 204, body: null }
    expect(await deleteMyAccount('ws-1', { email: 'Ada@Example.com', deletes: ['w-1'] })).toBeUndefined()
    expect(asked).toEqual([{ method: 'DELETE', path: '/me', body: { email: 'Ada@Example.com', deletes: ['w-1'] } }])
    expect(picked.deleted).toEqual(['dazbee_session'])
    expect(redirect).toHaveBeenCalledWith('/login?deleted=1')

    picked.deleted = []
    vi.mocked(redirect).mockReset()
    answer = { status: 409, body: { error: 'Hand over Owner first', handOver: [{ id: 'w-2', name: 'Team' }] } }
    expect(await deleteMyAccount('ws-1', { email: 'ada@example.com', deletes: [] })).toContain('changed')
    expect(revalidatePath).toHaveBeenCalledWith('/w/ws-1/settings')
    expect(redirect).not.toHaveBeenCalled()
    expect(picked.deleted).toEqual([])

    answer = { status: 404, body: { error: 'There is no such account', handOver: [] } }
    expect(await deleteMyAccount('ws-1', { email: 'ada@example.com', deletes: [] })).toBeUndefined()
    expect(picked.deleted).toEqual(['dazbee_session'])
    expect(redirect).toHaveBeenCalledWith('/login?deleted=1')
  })
})
