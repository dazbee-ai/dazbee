// Consolidated early-access allow-list gate and development-invite acceptance tests against Postgres.
import { randomUUID } from 'node:crypto'

import { and, eq } from 'drizzle-orm'
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'

import { invites, memberships, users, workspaces } from '@dazbee/db'
import { DazbeeInvite, Invite, SignedIn, SignInRefused } from '@dazbee/schema'
import { readSessionToken, signSessionToken } from '@dazbee/session-token'

import { createApp } from '../app.ts'
import {
  addPerson,
  app as openApp,
  call,
  db,
  request as askTestApp,
  run,
  sessionSecret,
  storage,
  syncSecret,
  workos,
  workspace,
} from '../test-api.ts'
import { devInvites } from './dev-invites.ts'
import { allowList } from './early-access.ts'
import { tokenSession } from './session.ts'
import type { SignedInPerson } from './sign-in.ts'

const listed = `listed-${run}@example.com`
const allowed = allowList({ ALLOWED_EMAILS: ` ${listed.toUpperCase()} , other-${run}@example.com,` })
const earlyApp = createApp({
  db,
  storage,
  sessionOf: tokenSession(sessionSecret),
  syncSecret,
  build: 'test-build',
  signIn: { provider: workos.provider, secret: sessionSecret, allowed },
  invites: { workos: workos.invites, dev: null },
})

let people = 0
function newPerson(email = `early-${(people += 1)}-${run}@example.com`, emailVerified = true) {
  const person: SignedInPerson = {
    user: { id: `user_early_${randomUUID()}`, email, name: `Early ${email}`, emailVerified },
    sessionId: `session_early_${randomUUID()}`,
  }
  const code = `code-early-${randomUUID()}`
  workos.people[code] = person
  return { person, code }
}

async function signIn(code: string, app = earlyApp) {
  const response = await app.request('/auth/callback', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  return { status: response.status, json: (await response.json()) as unknown }
}

async function recordsOf(person: SignedInPerson) {
  return {
    users: await db.select({ id: users.id }).from(users).where(eq(users.workosUserId, person.user.id)),
    memberships: await db
      .select({ workspaceId: memberships.workspaceId, role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(users.workosUserId, person.user.id)),
  }
}

async function expectRefused(code: string, person: SignedInPerson, reason: SignInRefused['reason']) {
  const logged: string[] = []
  const log = vi.spyOn(console, 'log').mockImplementation((line: string) => void logged.push(line))
  onTestFinished(() => log.mockRestore())
  const answer = await signIn(code)
  expect(answer.status).toBe(403)
  expect(SignInRefused.parse(answer.json).reason).toBe(reason)
  expect(logged.join(' ')).not.toContain(person.user.email)
  expect(await recordsOf(person)).toEqual({ users: [], memberships: [] })
  expect(workos.made.endedSessions).toContain(person.sessionId)
}

async function invite(email: string) {
  const sent = await call('a', 'POST', '/invites', { email, role: 'editor' })
  expect(sent.status).toBe(201)
  const invitation = workos.made.invitations.at(-1)
  if (!invitation) throw new Error('no invitation sent')
  return { invite: Invite.parse(sent.json), invitationId: invitation.id }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('early access gate', () => {
  it('admits allow-listed verified emails, existing members, and accepted invites; allows all when list is empty', async () => {
    const ok = newPerson(listed)
    const okRes = await signIn(ok.code)
    expect(okRes.status).toBe(200)
    expect((await recordsOf(ok.person)).memberships[0]?.role).toBe('owner')

    // Existing member admitted even if unverified/unlisted
    const member = await addPerson([[workspace.id, 'editor']])
    const memCode = `code-member-${randomUUID()}`
    workos.people[memCode] = {
      user: { id: member.workosUserId, email: member.email, name: member.name, emailVerified: false },
      sessionId: null,
    }
    expect(SignedIn.parse((await signIn(memCode)).json).open).toBe(workspace.id)

    // Accepted invite admitted into workspace without creating own workspace
    const inv = newPerson()
    const { invitationId } = await invite(inv.person.user.email)
    workos.accept(invitationId, inv.person.user.id)
    expect(SignedIn.parse((await signIn(inv.code)).json).open).toBe(workspace.id)

    // Open app & allowList parser
    const stranger = newPerson(`stranger-${run}@example.com`, false)
    expect((await signIn(stranger.code, openApp)).status).toBe(200)
    expect(allowList({ ALLOWED_EMAILS: ' Ann@Example.com,bo@example.com ,' })).toEqual(
      new Set(['ann@example.com', 'bo@example.com']),
    )
    expect(allowList({ ALLOWED_EMAILS: ' , ' })).toBeNull()
  })

  it('refuses unverified, unlisted, revoked-invite, and pending-invite sign-ins without creating rows or leaking emails', async () => {
    const unverified = newPerson(`other-${run}@example.com`, false)
    await expectRefused(unverified.code, unverified.person, 'early-access')

    const outsider = newPerson()
    await expectRefused(outsider.code, outsider.person, 'early-access')

    const pending = newPerson()
    await invite(pending.person.user.email)
    await expectRefused(pending.code, pending.person, 'open-invite')

    const revoked = newPerson()
    const { invitationId } = await invite(revoked.person.user.email)
    await workos.invites.revoke(invitationId)
    await expectRefused(revoked.code, revoked.person, 'early-access')
  })

  it('handles race conditions on revoked invites and WorkOS outages (503) without leaving partial rows', async () => {
    const raced = newPerson()
    const { invite: sent, invitationId } = await invite(raced.person.user.email)
    workos.accept(invitationId, raced.person.user.id)
    const read = workos.invites.read.bind(workos.invites)
    vi.spyOn(workos.invites, 'read').mockImplementationOnce(async (id) => {
      const held = await read(id)
      await db.update(invites).set({ revokedAt: new Date() }).where(eq(invites.id, sent.id))
      return held
    })
    await expectRefused(raced.code, raced.person, 'early-access')

    const outage = newPerson()
    await invite(outage.person.user.email)
    vi.spyOn(workos.invites, 'read').mockRejectedValueOnce(new Error('WorkOS is down'))
    vi.spyOn(console, 'log').mockImplementation(() => {})
    expect((await signIn(outage.code)).status).toBe(503)
    expect(await recordsOf(outage.person)).toEqual({ users: [], memberships: [] })
  })
})

describe('development invites', () => {
  const WEB_URL = 'http://localhost:3100'
  const devWorkspace = { id: `dev-invites-${run}`, name: 'Development invites' }
  const owner = { id: `dev-owner-${run}`, workosUserId: `dev-owner-${run}`, email: `dev-owner-${run}@example.com` }
  const ownerToken = signSessionToken(sessionSecret, { userId: owner.id, workosSessionId: null }).token
  const dev = devInvites(db, WEB_URL)
  const devApp = createApp({
    db,
    storage,
    sessionOf: tokenSession(sessionSecret),
    syncSecret,
    build: 'test-build',
    invites: { workos: null, dev: { provider: dev, secret: sessionSecret } },
    admins: new Set([owner.email]),
  })

  async function ask(method: string, path: string, { body, token }: { body?: unknown; token?: string } = {}) {
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (token) headers.authorization = `Bearer ${token}`
    const response = await devApp.request(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, json: response.status === 204 ? null : ((await response.json()) as unknown) }
  }

  let emails = 0
  async function sendDevInvite(role: string) {
    const email = `dev-invitee-${(emails += 1)}-${run}@example.com`
    const sent = await ask('POST', `/workspaces/${devWorkspace.id}/invites`, {
      body: { email, role },
      token: ownerToken,
    })
    expect(sent.status).toBe(201)
    const inv = Invite.parse(sent.json)
    return { email, invite: inv, linkId: new URL(inv.link).searchParams.get('invite') ?? '' }
  }

  beforeAll(async () => {
    await db.insert(workspaces).values(devWorkspace)
    await db.insert(users).values(owner)
    await db.insert(memberships).values({ workspaceId: devWorkspace.id, userId: owner.id, role: 'owner' })
  })

  it('accepts a dev invite once, rejects reuse/revoked/WorkOS/disabled invites, and never hijacks a WorkOS account', async () => {
    const { linkId } = await sendDevInvite('editor')
    const accepted = await ask('POST', '/auth/dev/accept', { body: { invite: linkId } })
    expect(accepted.status).toBe(200)
    expect(SignedIn.parse(accepted.json).open).toBe(devWorkspace.id)
    expect((await ask('POST', '/auth/dev/accept', { body: { invite: linkId } })).status).toBe(400)
    expect((await askTestApp(null, 'POST', '/auth/dev/accept', { invite: linkId })).status).toBe(404)

    // Revoked & unknown rejected
    const rev = await sendDevInvite('reviewer')
    await ask('DELETE', `/workspaces/${devWorkspace.id}/invites/${rev.invite.id}`, { token: ownerToken })
    expect((await ask('POST', '/auth/dev/accept', { body: { invite: rev.linkId } })).status).toBe(400)
    expect((await ask('POST', '/auth/dev/accept', { body: { invite: 'nothing-sent' } })).status).toBe(404)

    // Never signs into an existing WorkOS user with the same email
    const clash = await sendDevInvite('editor')
    const workosAccount = { id: `account-${run}`, workosUserId: `user_account_${run}`, email: clash.email }
    await db.insert(users).values(workosAccount)
    const clashIn = SignedIn.parse((await ask('POST', '/auth/dev/accept', { body: { invite: clash.linkId } })).json)
    expect(readSessionToken(sessionSecret, clashIn.token)?.userId).not.toBe(workosAccount.id)
    expect(
      await db
        .select()
        .from(memberships)
        .where(and(eq(memberships.userId, workosAccount.id), eq(memberships.workspaceId, devWorkspace.id))),
    ).toEqual([])
  })

  it('signs up a user into their own workspace via a dev Dazbee invite link once', async () => {
    const email = `dev-dazbee-${run}@example.com`
    const sent = await ask('POST', '/admin/invites', { body: { email }, token: ownerToken })
    expect(sent.status).toBe(201)
    const linkId = new URL(DazbeeInvite.parse(sent.json).link).searchParams.get('invite') ?? ''
    const accepted = await ask('POST', '/auth/dev/accept', { body: { invite: linkId } })
    expect(accepted.status).toBe(200)
    const { open } = SignedIn.parse(accepted.json)
    const [person] = await db.select({ id: users.id }).from(users).where(eq(users.email, email))
    expect(
      await db
        .select({ role: memberships.role, workspaceId: memberships.workspaceId })
        .from(memberships)
        .where(eq(memberships.userId, person?.id ?? '')),
    ).toEqual([{ role: 'owner', workspaceId: open }])
    expect((await ask('POST', '/auth/dev/accept', { body: { invite: linkId } })).status).toBe(400)
  })
})
