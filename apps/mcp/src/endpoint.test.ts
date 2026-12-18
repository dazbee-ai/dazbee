import { afterEach, describe, expect, it } from 'vitest'

import { TOOLS } from './endpoint.ts'
import { limitSettings } from './limits.ts'
import { BASE_URL, type TestServer, testServer } from './test-client.ts'

/** The capacity limits when the environment sets none. */
const LIMITS = limitSettings({})
/** How long a session lives without a call, unless set otherwise. */
const IDLE_MS = LIMITS.mcpSessionIdleMinutes * 60_000

const POINTER = `Bearer resource_metadata="${BASE_URL}/.well-known/oauth-protected-resource/mcp"`

const INITIALIZE = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '1' } },
}

let server: TestServer

afterEach(async () => {
  await server.endpoint.close()
})

/** A `tools/call` of list_designs with the JSON-RPC id `id`. */
function listDesigns(id: number) {
  return {
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: { name: 'list_designs', arguments: { brand: 'brand-summer' } },
  }
}

/** Starts a session with `token` without the SDK's client, giving its id. */
async function initialize(token: string): Promise<string> {
  const response = await server.fetch(post(INITIALIZE, token))
  expect(response.status).toBe(200)
  return response.headers.get('mcp-session-id') ?? ''
}

/** A POST to `/mcp` with `token`, and the session id when given. */
function post(body: unknown, token?: string, sessionId?: string): Request {
  return new Request(`${BASE_URL}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(sessionId ? { 'mcp-session-id': sessionId, 'mcp-protocol-version': '2025-06-18' } : {}),
    },
    body: JSON.stringify(body),
  })
}

describe('mcpEndpoint', () => {
  it('answers 401 with the resource metadata pointer for missing, non-agent, and API-refused tokens', async () => {
    server = testServer()
    for (const token of [undefined, 'not-a-token', 'dazbee_rt_refresh', 'session.jwt.token']) {
      const response = await server.fetch(post(INITIALIZE, token))
      expect(response.status).toBe(401)
      expect(response.headers.get('www-authenticate')).toBe(POINTER)
    }
    // Missing and non-agent tokens are refused before hitting the API.
    expect(server.api.requests()).toBe(0)
    const token = server.api.addAccess().token()
    server.api.refuse(token)
    const refused = await server.fetch(post(INITIALIZE, token))
    expect(refused.status).toBe(401)
    expect(refused.headers.get('www-authenticate')).toBe(POINTER)
  })

  it('serves health, rejects GET (405), answers JSON with a session id, and exposes fixed capabilities and instructions', async () => {
    server = testServer()
    expect(await (await server.fetch(new Request(`${BASE_URL}/health`))).json()).toEqual({ build: 'test' })
    const token = server.api.addAccess().token()
    const get = await server.fetch(
      new Request(`${BASE_URL}/mcp`, { headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream' } }),
    )
    expect(get.status).toBe(405)
    const init = await server.fetch(post(INITIALIZE, token))
    expect(init.status).toBe(200)
    expect(init.headers.get('content-type')).toContain('application/json')
    expect(init.headers.get('mcp-session-id')).toBeTruthy()

    const { client } = await server.connect(server.api.addAccess().token())
    expect(client.getServerCapabilities()).toEqual({
      tools: { listChanged: false },
      resources: { subscribe: false, listChanged: false },
      prompts: { listChanged: false },
    })
    expect(client.getServerVersion()).toMatchObject({ name: 'dazbee', version: 'test' })
    const instructions = client.getInstructions() ?? ''
    for (const words of ['y DOWN', 'top-left corner', 'list_commands', 'one undo step', 'render_frame', 'check_frame'])
      expect(instructions).toContain(words)
  })

  it('lists exactly this server’s tools, each with an object schema, a description and annotations', async () => {
    server = testServer()
    const { client } = await server.connect(server.api.addAccess().token())
    const { tools } = await client.listTools()
    expect(tools.map(({ name }) => name)).toEqual([
      'list_brands',
      'list_designs',
      'list_assets',
      'create_design',
      'add_image',
      'upload_image',
      'search_stock',
      'add_stock',
      'brand_from_website',
      'list_fonts',
      'ad_rules',
      'open_design',
      'close_design',
      'read_design',
      'read_frame',
      'read_layer',
      'check_frame',
      'render_frame',
      'list_commands',
      'describe_command',
      'run_command',
      'batch',
      'undo',
      'redo',
      'place_asset',
      'search_graphics',
      'place_graphic',
      'list_patterns',
      'apply_pattern',
    ])
    expect(tools.map(({ name }) => name)).toEqual(TOOLS.map(({ name }) => name))
    for (const tool of tools) {
      expect(tool.inputSchema.type, tool.name).toBe('object')
      expect(tool.description?.length, tool.name).toBeGreaterThan(40)
      expect(typeof tool.annotations?.readOnlyHint, tool.name).toBe('boolean')
      expect(tool.annotations, tool.name).toMatchObject({
        destructiveHint: false,
        openWorldHint: ['add_image', 'search_stock', 'add_stock', 'brand_from_website'].includes(tool.name),
      })
      expect(tool.title, tool.name).toBeTruthy()
    }
    const readOnly = Object.fromEntries(tools.map(({ name, annotations }) => [name, annotations?.readOnlyHint]))
    expect(readOnly).toMatchObject({
      list_brands: true,
      create_design: false,
      add_image: false,
      search_stock: true,
      add_stock: false,
      open_design: true,
      close_design: true,
      describe_command: true,
      run_command: false,
      batch: false,
      undo: false,
      redo: false,
      search_graphics: true,
      place_graphic: false,
      list_patterns: true,
      apply_pattern: false,
    })
  })

  it('expires idle sessions past their configured idle time, refreshing on activity', async () => {
    server = testServer({ limits: { mcpSessionIdleMinutes: 5 } })
    const agent = await server.connect(server.api.addAccess().token())
    const idleMs = 5 * 60_000
    server.wait(idleMs - 1000)
    expect((await agent.call('list_brands')).isError).toBeFalsy()
    server.wait(idleMs - 1000)
    expect((await agent.call('list_brands')).isError).toBeFalsy()
    server.wait(idleMs + 1)
    await expect(agent.call('list_brands')).rejects.toMatchObject({ code: 404 })
  })

  it('enforces per-access and global session caps without disturbing other accesses', async () => {
    server = testServer({ limits: { mcpSessions: 4, mcpSessionsPerAccess: 2 } })
    const access = server.api.addAccess()
    const other = await server.connect(server.api.addAccess().token())
    const first = await server.connect(access.token())
    server.wait(1000)
    const second = await server.connect(access.token())
    server.wait(1000)
    // Third session for same access evicts its oldest (first), leaving second and other alive.
    await server.connect(access.token())
    await expect(first.call('list_brands')).rejects.toMatchObject({ code: 404 })
    expect((await second.call('list_brands')).isError).toBeFalsy()
    expect((await other.call('list_brands')).isError).toBeFalsy()
    // Fill global cap (4 sessions total): a new access is refused 503, while an existing access can still replace its oldest.
    await initialize(server.api.addAccess().token())
    expect((await server.fetch(post(INITIALIZE, server.api.addAccess().token()))).status).toBe(503)
    expect((await server.fetch(post(INITIALIZE, access.token()))).status).toBe(200)
  })

  it('isolates sessions across accesses (404), rejects unknown session ids, and honours client DELETE', async () => {
    server = testServer()
    const token = server.api.addAccess().token()
    const list = { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }
    expect((await server.fetch(post(list, token, 'no-such-session'))).status).toBe(404)

    const agent = await server.connect(token)
    const otherToken = server.api.addAccess().token()
    agent.token = otherToken
    await expect(agent.call('list_brands')).rejects.toMatchObject({ code: 404 })

    agent.token = token
    const transport = agent.client.transport as unknown as { sessionId: string; terminateSession(): Promise<void> }
    const { sessionId } = transport
    await transport.terminateSession()
    expect((await server.fetch(post(list, token, sessionId))).status).toBe(404)
  })

  it('continues a session on a refreshed token and preserves the session after a mid-call 401', async () => {
    server = testServer()
    const access = server.api.addAccess()
    const agent = await server.connect(access.token())
    const sessionId = (agent.client.transport as { sessionId?: string }).sessionId ?? ''
    server.api.refuse(agent.token)
    agent.token = access.token()
    expect(await agent.json('list_brands')).toHaveLength(2)
    expect((agent.client.transport as { sessionId?: string }).sessionId).toBe(sessionId)

    server.api.refuseAfterMe(agent.token)
    const call = { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'list_brands', arguments: {} } }
    const refused = await server.fetch(post(call, agent.token, sessionId))
    expect(refused.status).toBe(401)
    expect(refused.headers.get('www-authenticate')).toBe(POINTER)
    const answered = await server.fetch(post(call, access.token(), sessionId))
    expect(answered.status).toBe(200)
  })

  it('answers 503 with a JSON-RPC error when the API can’t be reached', async () => {
    server = testServer()
    const token = server.api.addAccess().token()
    server.api.goDown()
    const response = await server.fetch(post(INITIALIZE, token))
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ jsonrpc: '2.0', error: { code: -32000 } })
  })

  it('refuses a JSON-RPC batch (400) without running any of it', async () => {
    server = testServer()
    const token = server.api.addAccess().token()
    const sessionId = await initialize(token)
    const before = server.api.requests()
    const batch = [listDesigns(2), listDesigns(3), listDesigns(4)]
    expect((await server.fetch(post(batch, token, sessionId))).status).toBe(400)
    // Only the token's check reached the API.
    expect(server.api.requests()).toBe(before + 1)
  })

  it('answers 404 to a call still running when its session ends, rather than never', async () => {
    server = testServer()
    const access = server.api.addAccess()
    const token = access.token()
    const sessionId = await initialize(token)
    const release = server.api.hold()
    const running = server.fetch(post(listDesigns(2), token, sessionId))
    for (let i = 0; i < LIMITS.mcpSessionsPerAccess; i++) await initialize(access.token())
    expect((await running).status).toBe(404)
    release()
  })

  it('refuses a request whose id the session is still answering (409)', async () => {
    server = testServer()
    const token = server.api.addAccess().token()
    const sessionId = await initialize(token)
    const release = server.api.hold()
    const first = server.fetch(post(listDesigns(7), token, sessionId))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect((await server.fetch(post(listDesigns(7), token, sessionId))).status).toBe(409)
    release()
    expect((await first).status).toBe(200)
    expect((await server.fetch(post(listDesigns(7), token, sessionId))).status).toBe(200)
  })

  it('answers 503 to a request that takes past its time', async () => {
    server = testServer({ callTimeoutMs: 50 })
    const token = server.api.addAccess().token()
    const sessionId = await initialize(token)
    const release = server.api.hold()
    const response = await server.fetch(post(listDesigns(2), token, sessionId))
    expect(response.status).toBe(503)
    release()
  })

  it('logs tool calls with redacted refusals and rate-limit refusals without leaking inputs', async () => {
    server = testServer({ limits: { callsBurst: 2 } })
    const agent = await server.connect(server.api.addAccess().token())
    await agent.call('list_brands')
    await agent.call('open_design', { brand: 'brand-summer', design: 'anna-secret-launch' })
    await agent.call('list_brands')
    const calls = server.logged.filter((line) => line.event === 'tool call')
    expect(calls).toEqual([
      { event: 'tool call', tool: 'list_brands', ms: expect.any(Number), refused: false },
      {
        event: 'tool call',
        tool: 'open_design',
        ms: expect.any(Number),
        refused: true,
        refusal: 'There is no design “…” in this brand; list_designs names them.',
      },
      {
        event: 'tool call',
        tool: 'list_brands',
        ms: expect.any(Number),
        refused: true,
        refusal: expect.stringMatching(/^This agent is calling faster than Dazbee takes/),
      },
    ])
    expect(JSON.stringify(server.logged)).not.toContain('anna')
  })

  it('logs MCP session open/end lifecycle reasons without raw session ids', async () => {
    server = testServer({ limits: { mcpSessionsPerAccess: 2 } })
    const access = server.api.addAccess()
    const agent = await server.connect(access.token())
    const transport = agent.client.transport as unknown as { sessionId: string; terminateSession(): Promise<void> }
    const { sessionId } = transport
    await transport.terminateSession()
    const idle = await server.connect(access.token())
    server.wait(IDLE_MS + 1)
    await expect(idle.call('list_brands')).rejects.toMatchObject({ code: 404 })
    await server.connect(access.token())
    server.wait(1000)
    await server.connect(access.token())
    server.wait(1000)
    await server.connect(access.token())
    await server.endpoint.close()
    const sessions = server.logged.filter((line) => line.event !== 'tool call')
    const whys = sessions.filter((line) => line.event === 'mcp session ended').map((line) => line.why)
    expect(whys).toEqual(['client', 'idle', 'replaced', 'stopped', 'stopped'])
    expect(JSON.stringify(server.logged)).not.toContain(sessionId)
  })
})
