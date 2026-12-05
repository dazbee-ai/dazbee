// Server-side Projects/Boards API helpers and proxy error formatting.
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiFailure } from './api.ts'
import { apiErrorResponse, cancelBrandAiJob, getProjects, listRecents, startBoardAiJob } from './projects.ts'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: () => ({ value: 'tok-test' }) })),
}))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))

let calls: { url: string; method: string }[]

beforeEach(() => {
  calls = []
})

function stubFetch(body: unknown, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      calls.push({ url: String(input), method: init?.method ?? 'GET' })
      return new Response(status === 204 ? null : JSON.stringify(body), { status })
    }),
  )
}

describe('apiErrorResponse', () => {
  it('turns 4xx and 503 ApiFailures into JSON responses and rethrows 500s', async () => {
    const r404 = apiErrorResponse(new ApiFailure(404, 'No such project'))
    expect(r404.status).toBe(404)
    expect(await r404.json()).toEqual({ error: 'No such project' })

    const r503 = apiErrorResponse(new ApiFailure(503, 'AI paused'))
    expect(r503.status).toBe(503)

    expect(() => apiErrorResponse(new ApiFailure(500, 'Boom'))).toThrow('Boom')
  })
})

describe('projects & boards server helpers', () => {
  it('queries archived projects and filtered recents with proper query params', async () => {
    stubFetch([])
    await getProjects('W1', 'b1', 'true')
    await listRecents('W1', 'b1', { kind: 'boards', drafts: true })
    expect(calls.map((c) => new URL(c.url).pathname + new URL(c.url).search)).toEqual([
      '/workspaces/w1/brands/b1/projects?archived=true',
      '/workspaces/w1/brands/b1/recents?kind=boards&drafts=true',
    ])
  })

  it('returns structured refusal from startBoardAiJob and parses cancelBrandAiJob', async () => {
    stubFetch({ error: 'Used up', refusal: 'used-up' }, 409)
    const refused = await startBoardAiJob('w1', 'b1', 'bd1', {
      kind: 'try-again',
      takeId: 't1',
    })
    expect(refused).toEqual({ ok: false, status: 409, error: 'Used up', refusal: 'used-up' })

    stubFetch({ cancelled: true }, 200)
    expect(await cancelBrandAiJob('w1', 'b1', 'j1')).toEqual({ cancelled: true })
  })
})
