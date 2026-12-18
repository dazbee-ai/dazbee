// Security and routing boundaries: secret-free request error logs, MCP host header validation, pilot host gating, and URL/JSON helpers.
import { afterEach, describe, expect, it, vi } from 'vitest'

import { boardPath, brandPath, projectPath, readJson, RouteError, workspacePath } from './brand-routes.ts'
import { mcpAddress } from './mcp-address.ts'
import { isPilotHost, PILOT_ACCESS_PATH, PILOT_AI_PATH, PILOT_PATH, pilotPath } from './pilot-host.ts'
import { onRequestError } from './request-errors.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('onRequestError', () => {
  it('logs route, query-stripped path, error name, and digest without leaking query params or error message', async () => {
    const lines: string[] = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => void lines.push(line))
    const error = Object.assign(new TypeError('no reply for ada@example.com'), { digest: '12345' })

    await onRequestError(
      error,
      { path: '/callback?code=a-code&state=a-state', method: 'GET', headers: {} },
      { routerKind: 'App Router', routePath: '/callback', routeType: 'route', revalidateReason: undefined },
    )

    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
      {
        event: 'request-error',
        method: 'GET',
        path: '/callback',
        route: '/callback',
        kind: 'route',
        error: 'TypeError',
        digest: '12345',
      },
    ])
    expect(lines.join(' ')).not.toMatch(/example\.com|a-code|a-state/)
  })
})

describe('mcpAddress', () => {
  const asked = (fields: Record<string, string>) => new Headers(fields)

  it('prefers PUBLIC_URL, respects first forwarded host/proto, and rejects malformed or injected hosts', () => {
    expect(mcpAddress(asked({ host: 'pilot.example.com' }), ' https://app.example.com/ ')).toBe(
      'https://app.example.com/mcp',
    )
    expect(
      mcpAddress(
        asked({
          host: 'router:3000',
          'x-forwarded-host': 'app.example.com, router:3000',
          'x-forwarded-proto': 'https, http',
        }),
      ),
    ).toBe('https://app.example.com/mcp')
    expect(mcpAddress(asked({ host: 'localhost:3153' }))).toBe('http://localhost:3153/mcp')
    expect(mcpAddress(asked({ host: 'evil.example/path?x=' }))).toBeNull()
    expect(mcpAddress(asked({ host: 'user@evil.example' }))).toBeNull()
    expect(mcpAddress(asked({}))).toBeNull()
  })
})

describe('pilotHost', () => {
  it('matches PILOT_HOST case-insensitively with port and routes only exact pilot paths on that host', () => {
    expect(isPilotHost('Pilot.Example.com', ' pilot.example.com ')).toBe(true)
    expect(isPilotHost('pilot.localhost:3000', 'pilot.localhost:3117')).toBe(false)
    expect(isPilotHost('pilot.example.com', undefined)).toBe(false)

    expect(pilotPath('/', 'pilot.example.com', 'pilot.example.com')).toBe(PILOT_PATH)
    expect(pilotPath('/ai', 'pilot.example.com', 'pilot.example.com')).toBe(PILOT_AI_PATH)
    expect(pilotPath('/access', 'pilot.example.com', 'pilot.example.com')).toBe(PILOT_ACCESS_PATH)
    expect(pilotPath('/ai/x', 'pilot.example.com', 'pilot.example.com')).toBe('/ai/x')
    expect(pilotPath('/', 'app.example.com', 'pilot.example.com')).toBe('/')
    expect(pilotPath('/ai', 'app.example.com', 'pilot.example.com')).toBe('/ai')
  })
})

describe('brand-routes and readJson', () => {
  it('encodes URL segments safely and parses JSON or throws RouteError on error responses', async () => {
    expect(workspacePath('a b/c', 'x?y#z')).toBe('/w/a%20b%2Fc/x%3Fy%23z')
    expect(brandPath('w 1', 'a b/c', 'fonts', 'x?y#z')).toBe('/w/w%201/brands/a%20b%2Fc/fonts/x%3Fy%23z')
    expect(projectPath('w1', 'b1', 'p 1', 'data')).toBe('/w/w1/brands/b1/projects/p%201/data')
    expect(boardPath('w1', 'b1', 'bd1', 'ai', 'jobs')).toBe('/w/w1/brands/b1/boards/bd1/ai/jobs')

    expect(await readJson(new Response(JSON.stringify({ id: 'a1' }), { status: 200 }))).toEqual({ id: 'a1' })
    expect(await readJson(new Response('not json', { status: 200 }))).toBeNull()
    await expect(readJson(new Response(JSON.stringify({ error: 'Too large' }), { status: 400 }))).rejects.toMatchObject(
      { status: 400, message: 'Too large' },
    )
    await expect(readJson(new Response('<html>', { status: 502 }))).rejects.toBeInstanceOf(RouteError)
  })
})
