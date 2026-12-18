// Agent OAuth and consent routes against Postgres from Docker Compose: dynamic registration, redirect URI
// safety, PKCE S256, authorization/consent scope enforcement, code exchange & replay detection, token rotation
// & reuse detection, revocation, rate limits, and zero plaintext secret storage/logging.
import { randomInt } from 'node:crypto'

import { and, eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'

import { agentAccesses, agentAuthorizations, agentClients, agentTokens, memberships } from '@dazbee/db'
import { AGENT_CLIENT_IP_HEADER, AGENT_RESOURCE_HEADER } from '@dazbee/schema'

import { db } from '../test-api.ts'
import { agentOAuthRoutes, oauthLimitSettings } from './oauth-routes.ts'
import {
  address,
  asAgent,
  ask,
  asPerson,
  authorize,
  client,
  member,
  MINUTE,
  paramsOf,
  pkce,
  REDIRECT,
  register,
  RESOURCE,
  SECOND,
  signIn,
  start,
  token,
} from './test-oauth.ts'

describe('agentOAuthRoutes', () => {
  it('completes OAuth PKCE sign-in, rotates/revokes tokens with reuse detection, and stores/logs no plaintext secrets', async () => {
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    )
    const { workspace, brandIds, person } = await member()
    const registered = await register({
      client_name: 'Claude Code',
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'none',
    })
    expect(registered).toMatchObject({
      status: 201,
      json: {
        client_name: 'Claude Code',
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      },
    })
    const clientId = registered.json.client_id as string
    const { verifier, challenge } = pkce()

    const started = await authorize(clientId, challenge)
    expect(started.status).toBe(201)
    const request = started.json.request as string

    expect(await asPerson(person.as, 'GET', `/agent/authorizations/${request}`)).toMatchObject({
      status: 200,
      json: {
        clientName: 'Claude Code',
        redirectHost: '127.0.0.1:43123',
        workspaces: [{ id: workspace.id, name: workspace.name, role: 'editor', limited: false }],
      },
    })

    const consent = await asPerson(person.as, 'POST', `/workspaces/${workspace.id}/agent-accesses`, {
      request,
      brandIds: [brandIds[0]],
      writes: true,
    })
    expect(consent.status).toBe(201)
    const redirect = new URL(String(consent.json.redirect))
    expect(`${redirect.origin}${redirect.pathname}`).toBe(REDIRECT)
    const code = paramsOf(redirect).code ?? ''
    expect(paramsOf(redirect)).toEqual({ code: expect.any(String), state: 'state-1' })

    const swapped = await token({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
      client_id: clientId,
      resource: RESOURCE,
    })
    expect(swapped).toMatchObject({
      status: 200,
      json: {
        access_token: expect.stringMatching(/^dazbee_at_/),
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: expect.stringMatching(/^dazbee_rt_/),
      },
    })
    expect(swapped.headers.get('cache-control')).toBe('no-store')
    const first = { access: swapped.json.access_token as string, refresh: swapped.json.refresh_token as string }

    expect(await asAgent(first.access, 'GET', '/agent/me')).toMatchObject({
      status: 200,
      json: { workspaceId: workspace.id, brandIds: [brandIds[0]], writes: true, clientName: 'Claude Code' },
    })

    // Refresh rotates tokens; reuse within 30s fails without revoking; reuse after 30s kills the access.
    const refresh = (refreshToken: string) =>
      token({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId, resource: RESOURCE })
    const refreshed = await refresh(first.refresh)
    expect(refreshed.status).toBe(200)
    expect(refreshed.headers.get('cache-control')).toBe('no-store')
    const second = { access: refreshed.json.access_token as string, refresh: refreshed.json.refresh_token as string }
    expect((await asAgent(second.access, 'GET', '/agent/me')).status).toBe(200)

    vi.setSystemTime(Date.now() + 10 * SECOND)
    expect(await refresh(first.refresh)).toMatchObject({ status: 400, json: { error: 'invalid_grant' } })
    expect((await asAgent(second.access, 'GET', '/agent/me')).status).toBe(200)

    vi.setSystemTime(Date.now() + 30 * SECOND)
    expect(await refresh(first.refresh)).toMatchObject({ status: 400, json: { error: 'invalid_grant' } })
    expect((await asAgent(second.access, 'GET', '/agent/me')).status).toBe(401)
    expect(await refresh(second.refresh)).toMatchObject({ status: 400, json: { error: 'invalid_grant' } })

    // Revocation ignores wrong client_id and revokes for the owning client.
    const again = await signIn({ workspace, brandIds, person })
    expect((await asAgent(again.accessToken, 'GET', '/agent/me')).status).toBe(200)
    const revoke = (id: string) => ask('POST', '/agent/tokens/revoke', { token: again.refreshToken, client_id: id })
    expect((await revoke(clientId)).status).toBe(200)
    expect((await asAgent(again.accessToken, 'GET', '/agent/me')).status).toBe(200)
    expect((await revoke(again.clientId)).status).toBe(200)
    expect((await asAgent(again.accessToken, 'GET', '/agent/me')).status).toBe(401)
    expect(
      await token({ grant_type: 'refresh_token', refresh_token: again.refreshToken, client_id: again.clientId }),
    ).toMatchObject({ status: 400, json: { error: 'invalid_grant' } })

    // Neither DB rows nor console logs ever contain raw requests, codes, or tokens.
    const secrets = [request, code, first.access, first.refresh, second.access, second.refresh, again.accessToken]
    const kept = JSON.stringify(
      await Promise.all([
        db.select().from(agentAuthorizations),
        db.select().from(agentTokens),
        db.select().from(agentAccesses),
        db.select().from(agentClients),
      ]),
    )
    const lines = JSON.stringify(logged.map((spy) => spy.mock.calls))
    for (const spy of logged) spy.mockRestore()
    for (const secret of secrets) {
      expect(secret.length).toBeGreaterThan(20)
      expect(kept).not.toContain(secret)
      expect(lines).not.toContain(secret)
    }
  })

  it('validates registration redirect URIs, sanitizes client names, and forces public clients', async () => {
    const ok = ['https://example.com/cb?x=1', 'http://localhost/cb', 'http://127.0.0.1:9/cb', 'http://[::1]:5/cb']
    expect((await register({ redirect_uris: ok })).status).toBe(201)
    for (const redirect_uris of [
      ['http://example.com/cb'],
      ['http://127.0.0.2/cb'],
      ['https://example.com/cb#here'],
      ['https://user:pass@example.com/cb'],
      ['myapp://cb'],
      ['not an address'],
      [],
      Array.from({ length: 11 }, (_, i) => `https://example.com/${i}`),
    ])
      expect(await register({ redirect_uris })).toMatchObject({ status: 400, json: { error: 'invalid_redirect_uri' } })
    expect(await register({})).toMatchObject({ status: 400, json: { error: 'invalid_redirect_uri' } })
    expect(await register({ redirect_uris: ok, client_name: 7 })).toMatchObject({
      status: 400,
      json: { error: 'invalid_client_metadata' },
    })

    const named = async (client_name?: string) =>
      (await register({ redirect_uris: [REDIRECT], ...(client_name === undefined ? {} : { client_name }) })).json
        .client_name
    expect(await named(' Claude\u0007 ‮Code ')).toBe('Claude Code')
    expect(await named('é'.repeat(150))).toBe('é'.repeat(100))
    expect(await named()).toBe('AI agent')
    expect(await named('\u0000\t ')).toBe('AI agent')

    const forcedPublic = await register({
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'client_secret_post',
      grant_types: ['client_credentials'],
    })
    expect(forcedPublic.status).toBe(201)
    expect(forcedPublic.json).toMatchObject({
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
    })
    expect(forcedPublic.json).not.toHaveProperty('client_secret')
  })

  it('enforces registration/sign-in rate limits (IPv4, IPv6 /64, global) and parses limit env settings', async () => {
    const from = address()
    for (let i = 0; i < 20; i++) expect((await register({ redirect_uris: [REDIRECT] }, from)).status).toBe(201)
    expect(await register({ redirect_uris: [REDIRECT] }, from)).toMatchObject({ status: 429 })
    expect((await register({ redirect_uris: [REDIRECT] })).status).toBe(201)
    vi.setSystemTime(Date.now() + 61 * MINUTE)
    expect((await register({ redirect_uris: [REDIRECT] }, from)).status).toBe(201)

    const group = () => randomInt(0xffff).toString(16)
    const [prefix, other] = [`2001:db8:${group()}:${group()}`, `2001:db8:${group()}:${group()}`]
    for (let i = 0; i < 20; i++)
      expect((await register({ redirect_uris: [REDIRECT] }, `${prefix}::${i.toString(16)}`)).status).toBe(201)
    expect(await register({ redirect_uris: [REDIRECT] }, `${prefix}:0:0:0:ffff`)).toMatchObject({ status: 429 })
    expect((await register({ redirect_uris: [REDIRECT] }, `${other}::1`)).status).toBe(201)

    const routes = agentOAuthRoutes({ db, limits: { signInsPerHour: 2, registrationsPerHour: 3 } })
    const post = (path: string, body: unknown, headers: Record<string, string>) =>
      routes.request(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      })
    const registerFrom = (ip: string) =>
      post('/agent/clients', { redirect_uris: [REDIRECT] }, { [AGENT_CLIENT_IP_HEADER]: ip })
    const firstReg = await registerFrom(address())
    expect(firstReg.status).toBe(201)
    for (let i = 0; i < 2; i++) expect((await registerFrom(address())).status).toBe(201)
    expect((await registerFrom(address())).status).toBe(429)

    const { client_id: clientId } = (await firstReg.json()) as { client_id: string }
    const usual = {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_challenge: pkce().challenge,
      code_challenge_method: 'S256',
    }
    const startFrom = (ip: string) =>
      post('/agent/authorizations', usual, { [AGENT_RESOURCE_HEADER]: RESOURCE, [AGENT_CLIENT_IP_HEADER]: ip })
    const ip = address()
    for (let i = 0; i < 2; i++) expect((await startFrom(ip)).status).toBe(201)
    expect((await startFrom(ip)).status).toBe(429)
    expect((await startFrom(address())).status).toBe(201)

    expect(oauthLimitSettings({})).toEqual({ signInsPerHour: 60, registrationsPerHour: 500 })
    expect(oauthLimitSettings({ AGENT_SIGN_INS_PER_HOUR: ' ' })).toEqual(oauthLimitSettings({}))
    expect(oauthLimitSettings({ AGENT_SIGN_INS_PER_HOUR: '10', AGENT_REGISTRATIONS_PER_HOUR: '2000' })).toEqual({
      signInsPerHour: 10,
      registrationsPerHour: 2000,
    })
    expect(() => oauthLimitSettings({ AGENT_SIGN_INS_PER_HOUR: '0' })).toThrow(
      'AGENT_SIGN_INS_PER_HOUR must be a whole number from 1 to 100000, not “0”',
    )
    expect(() => oauthLimitSettings({ AGENT_REGISTRATIONS_PER_HOUR: 'many' })).toThrow(
      'AGENT_REGISTRATIONS_PER_HOUR must be a whole number from 1 to 100000, not “many”',
    )
  })

  it('validates authorization requests, loopback error/port rules, and https error non-redirect', async () => {
    const clientId = await client()
    const { verifier, challenge } = pkce()
    const without = (...names: string[]) => {
      const usual = {
        response_type: 'code',
        client_id: clientId,
        redirect_uri: REDIRECT,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: 'state-1',
      }
      return start(Object.fromEntries(Object.entries(usual).filter(([name]) => !names.includes(name))))
    }

    // Unknown client, unregistered/missing redirect URI -> 400 without redirect.
    for (const params of [
      { client_id: 'nobody' },
      { redirect_uri: 'http://127.0.0.1:43123/elsewhere' },
      { redirect_uri: `${REDIRECT}/` },
    ]) {
      const refused = await authorize(clientId, challenge, params)
      expect(refused.status).toBe(400)
      expect(refused.json).not.toHaveProperty('redirect')
    }
    const missingRedirect = await without('redirect_uri')
    expect(missingRedirect.status).toBe(400)
    expect(missingRedirect.json).not.toHaveProperty('redirect')

    // Plain/missing PKCE, wrong resource, wrong response_type -> OAuth error redirected to loopback only.
    for (const [params, error] of [
      [{ code_challenge_method: 'plain', code_challenge: verifier }, 'invalid_request'],
      [{ code_challenge: '' }, 'invalid_request'],
      [{ resource: 'https://elsewhere.test/mcp' }, 'invalid_target'],
      [{ response_type: 'token' }, 'unsupported_response_type'],
    ] as [Record<string, string>, string][]) {
      const refused = await authorize(clientId, challenge, params)
      expect(refused).toMatchObject({ status: 400, json: { error } })
      expect(paramsOf(refused.json.redirect)).toMatchObject({ error, state: 'state-1' })
      expect(String(refused.json.redirect).startsWith(`${REDIRECT}?`)).toBe(true)
    }
    expect(await without('code_challenge_method')).toMatchObject({ status: 400, json: { error: 'invalid_request' } })
    expect((await without()).status).toBe(201)

    // Never redirect OAuth errors to https:// URIs.
    const elsewhere = 'https://agent.example/callback'
    const httpsClient = (await register({ redirect_uris: [elsewhere] })).json.client_id as string
    const httpsRefused = await authorize(httpsClient, challenge, { redirect_uri: elsewhere, response_type: 'token' })
    expect(httpsRefused).toMatchObject({ status: 400, json: { error: 'unsupported_response_type' } })
    expect(httpsRefused.json).not.toHaveProperty('redirect')
    expect((await authorize(httpsClient, challenge, { redirect_uri: elsewhere })).status).toBe(201)

    // Loopback port flexibility (same host & path), must match exactly on token exchange.
    const moved = 'http://127.0.0.1:50000/callback'
    expect((await authorize(clientId, challenge, { redirect_uri: 'http://127.0.0.1:50000/elsewhere' })).status).toBe(
      400,
    )
    expect((await authorize(clientId, challenge, { redirect_uri: 'http://localhost:43123/callback' })).status).toBe(400)
    const started = await authorize(clientId, challenge, { redirect_uri: moved })
    expect(started.status).toBe(201)
    const { workspace, person } = await member()
    const consent = await asPerson(person.as, 'POST', `/workspaces/${workspace.id}/agent-accesses`, {
      request: started.json.request,
      brandIds: null,
      writes: false,
    })
    expect(String(consent.json.redirect).startsWith(`${moved}?`)).toBe(true)
    const swap = {
      grant_type: 'authorization_code',
      code: paramsOf(consent.json.redirect).code ?? '',
      code_verifier: verifier,
      client_id: clientId,
    }
    expect((await token({ ...swap, redirect_uri: REDIRECT })).status).toBe(400)
    expect((await token({ ...swap, redirect_uri: moved })).status).toBe(200)
  })

  it('enforces authorization code binding, single-use replay revocation, expiry, membership, and grant rules', async () => {
    async function allowed() {
      const { workspace, person } = await member()
      const clientId = await client()
      const { verifier, challenge } = pkce()
      const request = (await authorize(clientId, challenge)).json.request as string
      const consent = await asPerson(person.as, 'POST', `/workspaces/${workspace.id}/agent-accesses`, {
        request,
        brandIds: null,
        writes: true,
      })
      return {
        workspace,
        person,
        params: {
          grant_type: 'authorization_code',
          code: paramsOf(consent.json.redirect).code ?? '',
          redirect_uri: REDIRECT,
          code_verifier: verifier,
          client_id: clientId,
        },
      }
    }

    // Binding checks + single-use replay detection + unsupported grant_type + cross-client refresh.
    const a = await allowed()
    const otherClient = await client()
    for (const wrong of [
      { redirect_uri: `${REDIRECT}/other` },
      { client_id: otherClient },
      { code_verifier: pkce().verifier },
      { code_verifier: 'short' },
      { code: `${a.params.code}x` },
      { resource: 'https://elsewhere.test/mcp' },
    ])
      expect((await token({ ...a.params, ...wrong })).status).toBe(400)
    expect(await token({ ...a.params, client_id: 'nobody' })).toMatchObject({
      status: 401,
      json: { error: 'invalid_client' },
    })

    const swapped = await token(a.params)
    expect(swapped.status).toBe(200)
    const me = async () => (await asAgent(swapped.json.access_token as string, 'GET', '/agent/me')).status
    expect(await token({ grant_type: 'password' })).toMatchObject({
      status: 400,
      json: { error: 'unsupported_grant_type' },
    })
    expect(
      await token({
        grant_type: 'refresh_token',
        refresh_token: swapped.json.refresh_token as string,
        client_id: otherClient,
      }),
    ).toMatchObject({ status: 400, json: { error: 'invalid_grant' } })
    // Wrong verifier on already-used code does not revoke; valid code replay revokes the access.
    expect((await token({ ...a.params, code_verifier: pkce().verifier })).status).toBe(400)
    expect(await me()).toBe(200)
    expect(await token(a.params)).toMatchObject({ status: 400, json: { error: 'invalid_grant' } })
    expect(await me()).toBe(401)

    // Expired code (>60s) fails.
    const expiring = await allowed()
    vi.setSystemTime(Date.now() + 61 * SECOND)
    expect(await token(expiring.params)).toMatchObject({ status: 400, json: { error: 'invalid_grant' } })

    // Code fails once member leaves the workspace.
    vi.setSystemTime(new Date())
    const leaving = await allowed()
    await db
      .delete(memberships)
      .where(and(eq(memberships.workspaceId, leaving.workspace.id), eq(memberships.userId, leaving.person.id)))
    expect(await token(leaving.params)).toMatchObject({ status: 400, json: { error: 'invalid_grant' } })
  })
})

describe('agentConsentRoutes', () => {
  const allow = (as: string, workspaceId: string, body: unknown) =>
    asPerson(as, 'POST', `/workspaces/${workspaceId}/agent-accesses`, body)

  async function waiting() {
    const clientId = await client()
    const { challenge } = pkce()
    return (await authorize(clientId, challenge)).json.request as string
  }

  it('enforces session/workspace auth, expiry/replay, brand scope, Reviewer read-only, deny, and unswapped visibility', async () => {
    // Requires person session in their own workspace.
    const { workspace, person } = await member()
    const request = await waiting()
    const choice = { request, brandIds: null, writes: true }
    expect((await ask('GET', `/agent/authorizations/${request}`)).status).toBe(401)
    expect((await ask('POST', `/workspaces/${workspace.id}/agent-accesses`, choice)).status).toBe(401)
    const stranger = await member()
    expect((await allow(stranger.person.as, workspace.id, choice)).status).toBe(404)

    // Tampered & expired requests -> 404.
    expect((await allow(person.as, workspace.id, { ...choice, request: `${request}x` })).status).toBe(404)
    expect((await asPerson(person.as, 'GET', `/agent/authorizations/${request.slice(1)}`)).status).toBe(404)
    vi.setSystemTime(Date.now() + 10 * MINUTE + SECOND)
    expect((await asPerson(person.as, 'GET', `/agent/authorizations/${request}`)).status).toBe(404)
    expect((await allow(person.as, workspace.id, choice)).status).toBe(404)

    // Answering once works, leaves no access in Settings until code swap, and second answer -> 404.
    vi.setSystemTime(new Date())
    const answered = await waiting()
    expect((await allow(person.as, workspace.id, { request: answered, brandIds: null, writes: true })).status).toBe(201)
    expect((await allow(person.as, workspace.id, { request: answered, brandIds: null, writes: true })).status).toBe(404)
    expect(await asPerson(person.as, 'GET', `/workspaces/${workspace.id}/agent-accesses`)).toMatchObject({
      status: 200,
      json: [],
    })

    // Deny redirects with access_denied & state and consumes the request.
    const toDeny = await waiting()
    const denied = await asPerson(person.as, 'POST', `/agent/authorizations/${toDeny}/deny`)
    expect(denied.status).toBe(200)
    expect(paramsOf(denied.json.redirect)).toMatchObject({ error: 'access_denied', state: 'state-1' })
    expect((await allow(person.as, workspace.id, { request: toDeny, brandIds: null, writes: true })).status).toBe(404)

    // Brand scope enforcement for limited members & write prohibition for Reviewers.
    const limited = await member('editor', true)
    const brandReq = await waiting()
    for (const brandIds of [[limited.brandIds[1] ?? ''], [stranger.brandIds[0] ?? ''], ['no-such-brand']])
      expect(
        (await allow(limited.person.as, limited.workspace.id, { request: brandReq, brandIds, writes: true })).status,
      ).toBe(404)
    expect(
      (
        await allow(limited.person.as, limited.workspace.id, {
          request: brandReq,
          brandIds: [limited.brandIds[0]],
          writes: true,
        })
      ).status,
    ).toBe(201)

    const reviewer = await member('reviewer')
    const revReq = await waiting()
    expect(
      (await allow(reviewer.person.as, reviewer.workspace.id, { request: revReq, brandIds: null, writes: true }))
        .status,
    ).toBe(403)
    expect(
      (await allow(reviewer.person.as, reviewer.workspace.id, { request: revReq, brandIds: null, writes: false }))
        .status,
    ).toBe(201)
  })
})
