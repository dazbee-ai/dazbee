// Server-side Projects/Boards API helpers and proxy error formatting.
import { redirect } from 'next/navigation'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiFailure } from './api.ts'
import {
  apiErrorResponse,
  boardSyncToken,
  cancelBrandAiJob,
  getNotificationPreferences,
  getProjects,
  listRecents,
  startBoardAiJob,
} from './projects.ts'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => ({ value: 'tok-test' }) })) }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))

let calls: string[]
beforeEach(() => {
  calls = []
  vi.mocked(redirect).mockClear()
})

function stubFetch(body: unknown, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL) => {
      const u = new URL(String(input))
      calls.push(u.pathname + u.search)
      return new Response(status === 204 ? null : JSON.stringify(body), { status })
    }),
  )
}

describe('projects & boards server helpers', () => {
  it('formats 4xx/503 ApiFailures as JSON, rethrows 500s, encodes query params, and parses AI refusals/cancellations', async () => {
    const r404 = apiErrorResponse(new ApiFailure(404, 'No such project'))
    expect([r404.status, await r404.json()]).toEqual([404, { error: 'No such project' }])
    expect(apiErrorResponse(new ApiFailure(401, 'Sign in first')).status).toBe(401)
    expect(apiErrorResponse(new ApiFailure(503, 'AI paused')).status).toBe(503)
    expect(() => apiErrorResponse(new ApiFailure(500, 'Boom'))).toThrow('Boom')

    stubFetch([])
    await getProjects('W1', 'b1', 'true')
    await listRecents('W1', 'b1', { kind: 'boards', drafts: true })
    expect(calls).toEqual([
      '/workspaces/w1/brands/b1/projects?archived=true',
      '/workspaces/w1/brands/b1/recents?kind=boards&drafts=true',
    ])

    stubFetch({ error: 'Used up', refusal: 'used-up' }, 409)
    expect(await startBoardAiJob('w1', 'b1', 'bd1', { kind: 'try-again', takeId: 't1' })).toEqual({
      ok: false,
      status: 409,
      error: 'Used up',
      refusal: 'used-up',
    })
    stubFetch({ cancelled: true }, 200)
    expect(await cancelBrandAiJob('w1', 'b1', 'j1')).toEqual({ cancelled: true })
  })

  it('throws ApiFailure(401) without redirecting to /login on proxy-only or signIn:false calls', async () => {
    stubFetch({ error: 'Sign in first' }, 401)
    await expect(boardSyncToken('w1', 'b1', 'bd1')).rejects.toMatchObject({ status: 401 })
    await expect(getNotificationPreferences({ signIn: false })).rejects.toMatchObject({ status: 401 })
    expect(redirect).not.toHaveBeenCalled()
  })
})
