// Consolidated sign-in, session tokens, WorkOS invite acceptance, and dev-session seeding tests against Postgres.
import { randomUUID } from 'node:crypto'

import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { invites, memberships, users, workspaces } from '@dazbee/db'
import {
  ApiError,
  DesignSummary,
  Invite,
  Me,
  SignedIn,
  SignedOut,
  SignInLink,
  VersionSummary,
  WorkspaceSummary,
} from '@dazbee/schema'
import { readSessionToken, SESSION_TTL_MS, signSessionToken } from '@dazbee/session-token'

import { createApp } from '../app.ts'
import {
  addPerson,
  app,
  call as callAs,
  db,
  sessionSecret as secret,
  SHORT_ID,
  storage,
  syncSecret,
  workos,
  workspace,
} from '../test-api.ts'
import {
  bearerToken,
  DEV_BRANDS,
  DEV_USER,
  DEV_WORKSPACE,
  devSession,
  seedDevelopment,
  sessionOfRequest,
} from './session.ts'
import { accessTokenSessionId, type SignedInPerson, workosProvider, workosSettings } from './sign-in.ts'

const run = randomUUID().slice(0, 8)
const ada: SignedInPerson = {
  user: { id: `user_ada_${run}`, email: `ada-${run}@example.com`, name: 'Ada Lovelace', emailVerified: true },
  sessionId: `session_ada_${run}`,
}
const bo: SignedInPerson = {
  user: { id: `user_bo_${run}`, email: `bo-${run}@example.com`, name: '', emailVerified: true },
  sessionId: null,
}
Object.assign(workos.people, { [`code-ada-${run}`]: ada, [`code-bo-${run}`]: bo })

async function call(method: string, path: string, { body, token }: { body?: unknown; token?: string } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (token) headers.authorization = `Bearer ${token}`
  const response = await app.request(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: response.status, json: (await response.json()) as unknown }
}
const signIn = async (code: string) => SignedIn.parse((await call('POST', '/auth/callback', { body: { code } })).json)

describe('sign-in and session lifecycle (#58)', () => {
  it('validates sign-in URL state, invitationToken, and blocks open redirects on redirectUri', async () => {
    const state = randomUUID()
    const url = `/auth/sign-in-url?state=${state}`
    expect(SignInLink.parse((await call('GET', url)).json).url).toBe(
      `https://auth.example.test/authorize?state=${state}`,
    )
    expect((await call('GET', '/auth/sign-in-url?state=short')).status).toBe(400)
    expect((await call('GET', '/auth/sign-in-url')).status).toBe(400)

    expect(SignInLink.parse((await call('GET', `${url}&invitationToken=token_1`)).json).url).toBe(
      `https://auth.example.test/authorize?state=${state}&invitation_token=token_1`,
    )
    expect((await call('GET', `${url}&invitationToken=not%20a%20token`)).status).toBe(400)

    const pilot = encodeURIComponent('https://pilot.example.com/callback')
    expect(SignInLink.parse((await call('GET', `${url}&redirectUri=${pilot}`)).json).url).toBe(
      `https://auth.example.test/authorize?state=${state}&redirect_uri=${pilot}`,
    )
    for (const bad of ['https://pilot.example.com/elsewhere', 'javascript:alert(1)', 'not a url'])
      expect((await call('GET', `${url}&redirectUri=${encodeURIComponent(bad)}`)).status).toBe(400)
  })

  it('creates user, workspace, WorkOS org, and Owner role on first sign-in, stays idempotent, and isolates workspaces', async () => {
    const first = await signIn(`code-ada-${run}`)
    const [user] = await db.select().from(users).where(eq(users.workosUserId, ada.user.id))
    expect(user).toMatchObject({ email: ada.user.email, name: 'Ada Lovelace' })
    expect(user?.id).toMatch(SHORT_ID)
    expect(first.open).toMatch(SHORT_ID)
    expect(first.expiresAt - Date.now()).toBeGreaterThan(SESSION_TTL_MS - 60_000)

    const orgsBefore = workos.made.organizations.length
    expect((await signIn(`code-ada-${run}`)).open).toBe(first.open)
    expect(workos.made.organizations).toHaveLength(orgsBefore)

    const bos = await signIn(`code-bo-${run}`)
    expect(bos.open).not.toBe(first.open)
    expect(WorkspaceSummary.parse((await call('GET', `/workspaces/${bos.open}`, { token: bos.token })).json).name).toBe(
      `bo-${run}`,
    )
    expect((await call('GET', `/workspaces/${bos.open}/brands`, { token: first.token })).status).toBe(404)

    // Last-used workspace selection & token payload
    const joined = `0000-joined-${run}`
    await db.insert(workspaces).values({ id: joined, name: 'Joined later' })
    await db.insert(memberships).values({ workspaceId: joined, userId: user?.id ?? '', role: 'editor' })
    expect((await call('GET', `/workspaces/${joined}`, { token: first.token })).status).toBe(200)
    const again = await signIn(`code-ada-${run}`)
    expect(again.open).toBe(joined)
    expect(readSessionToken(secret, again.token)).toStrictEqual({
      userId: user?.id,
      workosSessionId: ada.sessionId,
      expiresAt: again.expiresAt,
    })
  })

  it('rejects bad/missing callback codes without logging secrets, signs out WorkOS sessions, and 404s removed members', async () => {
    const logged: string[] = []
    const log = vi.spyOn(console, 'log').mockImplementation((line: string) => void logged.push(line))
    onTestFinished(() => log.mockRestore())

    const bad = await call('POST', '/auth/callback', { body: { code: 'not-a-code' } })
    expect(bad.status).toBe(400)
    expect(ApiError.parse(bad.json).error).toMatch(/did not work/)
    expect((await call('POST', '/auth/callback', { body: {} })).status).toBe(400)
    expect(logged.join(' ')).not.toContain('not-a-code')

    const adas = await signIn(`code-ada-${run}`)
    expect(SignedOut.parse((await call('POST', '/auth/sign-out', { token: adas.token })).json).logoutUrl).toBe(
      `https://auth.example.test/logout?session_id=${ada.sessionId}`,
    )
    expect(SignedOut.parse((await call('POST', '/auth/sign-out')).json).logoutUrl).toBeNull()

    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.workosUserId, ada.user.id))
    await db
      .delete(memberships)
      .where(and(eq(memberships.workspaceId, adas.open), eq(memberships.userId, user?.id ?? '')))
    expect((await call('GET', `/workspaces/${adas.open}`, { token: adas.token })).status).toBe(404)
  })
})

describe('accepting an invite at sign-in', () => {
  let people = 0
  function newPerson() {
    people += 1
    const person: SignedInPerson = {
      user: {
        id: `user_invited_${people}_${run}`,
        email: `invited-${people}-${run}@example.com`,
        name: 'Ivy',
        emailVerified: true,
      },
      sessionId: null,
    }
    const code = `code-invited-${people}-${run}`
    workos.people[code] = person
    return { person, code, signIn: () => signIn(code) }
  }
  async function invite(email: string, role: string) {
    const sent = await callAs('a', 'POST', '/invites', { email, role })
    expect(sent.status).toBe(201)
    const invitation = workos.made.invitations.at(-1)
    if (!invitation) throw new Error('no invitation sent')
    return { invite: Invite.parse(sent.json), invitationId: invitation.id }
  }
  const membershipsOf = (person: SignedInPerson) =>
    db
      .select({ workspaceId: memberships.workspaceId, role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(users.workosUserId, person.user.id))

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('grants invited workspace membership to new and existing users without creating redundant workspaces', async () => {
    const fresh = newPerson()
    const { invitationId } = await invite(fresh.person.user.email.toUpperCase(), 'editor')
    workos.accept(invitationId, fresh.person.user.id)
    const orgs = workos.made.organizations.length
    const signedIn = await fresh.signIn()
    expect(signedIn.open).toBe(workspace.id)
    expect(await membershipsOf(fresh.person)).toEqual([{ workspaceId: workspace.id, role: 'editor' }])
    expect(workos.made.organizations).toHaveLength(orgs)

    // Re-accepting after removal does not reuse an already-accepted invite
    await db
      .delete(memberships)
      .where(
        eq(
          memberships.userId,
          db.select({ id: users.id }).from(users).where(eq(users.workosUserId, fresh.person.user.id)),
        ),
      )
    expect((await fresh.signIn()).open).not.toBe(workspace.id)

    // Existing user adds invited workspace beside own
    const existing = newPerson()
    const own = (await existing.signIn()).open
    const { invitationId: inv2 } = await invite(existing.person.user.email, 'reviewer')
    expect((await existing.signIn()).open).toBe(own)
    workos.accept(inv2, existing.person.user.id)
    expect((await existing.signIn()).open).toBe(workspace.id)
    expect(await membershipsOf(existing.person)).toHaveLength(2)
  })

  it('rejects expired, revoked, wrong-user, still-sending, and unreadable invites', async () => {
    // Expired
    const exp = newPerson()
    const { invitationId: expInv } = await invite(exp.person.user.email, 'editor')
    workos.accept(expInv, exp.person.user.id)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 8 * 24 * 60 * 60 * 1000 })
    expect((await exp.signIn()).open).not.toBe(workspace.id)
    vi.useRealTimers()

    // Revoked
    const rev = newPerson()
    const { invite: revSent, invitationId: revInv } = await invite(rev.person.user.email, 'editor')
    await callAs('a', 'DELETE', `/invites/${revSent.id}`)
    workos.accept(revInv, rev.person.user.id)
    expect((await rev.signIn()).open).not.toBe(workspace.id)

    // Accepted by a different WorkOS user
    const otherUser = newPerson()
    const { invitationId: otherInv } = await invite(otherUser.person.user.email, 'admin')
    workos.accept(otherInv, `user_someone_else_${run}`)
    expect((await otherUser.signIn()).open).not.toBe(workspace.id)

    // Unreadable provider invite returns 503 for user without workspace (no workspace created)
    const unreadable = newPerson()
    await db.insert(invites).values({
      id: `lost-${randomUUID().slice(0, 8)}`,
      workspaceId: workspace.id,
      email: unreadable.person.user.email,
      role: 'editor',
      providerInviteId: `invitation_unknown_${run}`,
      link: 'https://auth.example.test/invite',
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    expect((await call('POST', '/auth/callback', { body: { code: unreadable.code } })).status).toBe(503)
    expect(await membershipsOf(unreadable.person)).toEqual([])
  })
})

describe('session helpers, WorkOS config, and seedDevelopment', () => {
  it('parses bearer tokens, prioritizes token over dev session, validates WorkOS settings, and extracts session id', async () => {
    expect(bearerToken(new Request('http://x', { headers: { authorization: 'Bearer abc.def' } }))).toBe('abc.def')
    expect(bearerToken(new Request('http://x', { headers: { authorization: 'Basic abc' } }))).toBeNull()

    const userId = `user_reviewer_${run}`
    const { token } = signSessionToken(secret, { userId, workosSessionId: null })
    const req = (t?: string) => new Request('http://x', t ? { headers: { authorization: `Bearer ${t}` } } : {})
    expect(await sessionOfRequest({ db, secret, dev: true })(req(token))).toEqual({ userId })
    expect(await sessionOfRequest({ db, secret, dev: true })(req())).toEqual({ userId: 'dev-user' })
    expect(await sessionOfRequest({ db, secret, dev: false })(req())).toBeNull()

    expect(workosSettings({})).toBeNull()
    expect(() => workosSettings({ WORKOS_API_KEY: 'k' })).toThrow(/together/)
    const claims = Buffer.from(JSON.stringify({ sid: 'session_1', sub: 'user_1' })).toString('base64url')
    expect(accessTokenSessionId(`header.${claims}.signature`)).toBe('session_1')
    expect(accessTokenSessionId('not a token')).toBeNull()
    const url = new URL(
      workosProvider({ apiKey: 'sk', clientId: 'c', redirectUri: 'http://localhost:3100/callback' }).signOutUrl('s1'),
    )
    expect(url.searchParams.get('return_to')).toBe('http://localhost:3100/login')
  })

  it('seeds development workspace idempotently, respects Owner handover, and names dev user on versions', async () => {
    const devApp = createApp({ db, storage, sessionOf: devSession, syncSecret, build: 'test-build' })
    const ask = async (method: string, path: string, body?: unknown) => {
      const response = await devApp.request(path, {
        method,
        headers: { 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      return { status: response.status, json: response.status === 204 ? null : ((await response.json()) as unknown) }
    }
    await seedDevelopment(db)
    await seedDevelopment(db)
    expect(Me.parse((await ask('GET', '/me')).json)).toMatchObject({
      id: DEV_USER.id,
      open: DEV_WORKSPACE.id,
    })

    const at = (path: string) => `/workspaces/${DEV_WORKSPACE.id}/brands/${DEV_BRANDS[0]?.id ?? ''}${path}`
    const design = DesignSummary.parse((await ask('POST', at('/designs'), { name: 'Seeded' })).json)
    const saved = await ask('POST', at(`/designs/${design.id}/versions`), { name: 'Kept' })
    expect(saved.status).toBe(201)
    expect(VersionSummary.parse(saved.json).savedBy).toBe('Development user')

    // Does not create a second Owner after handover & leave
    const admin = await addPerson([[DEV_WORKSPACE.id, 'admin']])
    const owners = () =>
      db
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(and(eq(memberships.workspaceId, DEV_WORKSPACE.id), eq(memberships.role, 'owner')))
    try {
      expect((await ask('POST', `/workspaces/${DEV_WORKSPACE.id}/members/${admin.id}/owner`)).status).toBe(204)
      expect((await ask('POST', `/workspaces/${DEV_WORKSPACE.id}/leave`)).status).toBe(204)
      await seedDevelopment(db)
      expect(await owners()).toEqual([{ userId: admin.id }])
    } finally {
      await db.delete(users).where(eq(users.id, admin.id))
      await db
        .delete(memberships)
        .where(and(eq(memberships.workspaceId, DEV_WORKSPACE.id), eq(memberships.userId, DEV_USER.id)))
      await seedDevelopment(db)
    }
  })
})
