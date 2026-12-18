// Consolidated workspace members, role transitions, ownership handover, leaving, and invite routes tests.
import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { invites, memberships } from '@dazbee/db'
import {
  ApiError,
  BrandSummary,
  DesignSummary,
  Invite,
  Me,
  type MemberRole,
  SyncToken,
  WorkspaceMember,
} from '@dazbee/schema'
import { verifySyncToken } from '@dazbee/sync-token'

import {
  addPerson,
  addWorkspace,
  call,
  db,
  organizationOf,
  other,
  personA,
  personBoth,
  request,
  run,
  syncSecret,
  workos,
  workspace,
} from '../test-api.ts'

const DAY_MS = 24 * 60 * 60 * 1000
let emails = 0
const fresh = () => `invitee-${(emails += 1)}-${run}@example.com`

async function team() {
  const { id } = await addWorkspace()
  const add = (role: MemberRole) => addPerson([[id, role]])
  return {
    id,
    owner: await add('owner'),
    admin: await add('admin'),
    admin2: await add('admin'),
    editor: await add('editor'),
    reviewer: await add('reviewer'),
  }
}

async function owners(workspaceId: string) {
  const rows = await db
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.role, 'owner')))
  return rows.length
}

const membersOf = async (as: string) => WorkspaceMember.array().parse((await call(as, 'GET', '/members')).json)
const pendingInvites = async (as = 'a') => Invite.array().parse((await call(as, 'GET', '/invites')).json)

async function invite(email: string, role: string, as = 'a') {
  const sent = await call(as, 'POST', '/invites', { email, role })
  expect(sent.status).toBe(201)
  return Invite.parse(sent.json)
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('members and role authorization', () => {
  it('lists members ordered Owner-first and enforces role-change authorization and immediate demotion', async () => {
    const listed = WorkspaceMember.array().parse((await call('r', 'GET', '/members')).json)
    expect(listed.map((m) => m.role)).toEqual(['owner', 'admin', 'editor', 'editor', 'reviewer'])
    expect(listed[0]).toMatchObject({ id: personA.id, role: 'owner', brandIds: null })

    const t = await team()
    // Non-managers and self/Owner targets are refused (403); role=owner is 400; cross-workspace is 404
    expect((await call(t.editor.as, 'PATCH', `/members/${t.reviewer.id}`, { role: 'editor' })).status).toBe(403)
    expect((await call(t.reviewer.as, 'PATCH', `/members/${t.editor.id}`, { role: 'reviewer' })).status).toBe(403)
    expect((await call(t.owner.as, 'PATCH', `/members/${t.owner.id}`, { role: 'admin' })).status).toBe(403)
    expect((await call(t.admin.as, 'PATCH', `/members/${t.owner.id}`, { role: 'editor' })).status).toBe(403)
    expect((await call(t.admin.as, 'PATCH', `/members/${t.admin.id}`, { role: 'editor' })).status).toBe(403)
    expect((await call(t.owner.as, 'PATCH', `/members/${t.admin.id}`, { role: 'owner' })).status).toBe(400)
    expect((await call('a', 'PATCH', `/members/${t.editor.id}`, { role: 'reviewer' })).status).toBe(404)

    // Admin can demote another Admin; Owner demoting Editor immediately revokes write access & signs reviewer sync token
    expect((await call(t.admin.as, 'PATCH', `/members/${t.admin2.id}`, { role: 'editor' })).status).toBe(200)
    const b = BrandSummary.parse((await call(t.owner.as, 'POST', '/brands', { name: 'Kept' })).json)
    const d = DesignSummary.parse((await call(t.editor.as, 'POST', `/brands/${b.id}/designs`, { name: 'Draft' })).json)
    expect((await call(t.owner.as, 'PATCH', `/members/${t.editor.id}`, { role: 'reviewer' })).status).toBe(200)
    expect((await call(t.editor.as, 'PATCH', `/brands/${b.id}/designs/${d.id}`, { name: 'No' })).status).toBe(403)
    const { token } = SyncToken.parse(
      (await call(t.editor.as, 'POST', `/brands/${b.id}/designs/${d.id}/sync-token`)).json,
    )
    expect(verifySyncToken(syncSecret, token, d.id)).toMatchObject({ ok: true, payload: { role: 'reviewer' } })
    expect(await owners(t.id)).toBe(1)
  })

  it('enforces member removal authorization, WorkOS sync/rollback, immediate 404, and concurrent removal', async () => {
    const t = await team()
    expect((await call(t.editor.as, 'DELETE', `/members/${t.reviewer.id}`)).status).toBe(403)
    expect((await call(t.admin.as, 'DELETE', `/members/${t.owner.id}`)).status).toBe(403)
    expect((await call(t.admin.as, 'DELETE', `/members/${t.admin.id}`)).status).toBe(403)

    // WorkOS error rolls back removal so retry succeeds
    vi.spyOn(workos.invites, 'removeMember').mockRejectedValueOnce(new Error('WorkOS is down'))
    vi.spyOn(console, 'log').mockImplementation(() => {})
    expect((await call(t.owner.as, 'DELETE', `/members/${t.reviewer.id}`)).status).toBe(500)
    expect((await membersOf(t.owner.as)).map((m) => m.id)).toContain(t.reviewer.id)
    expect((await call(t.owner.as, 'DELETE', `/members/${t.reviewer.id}`)).status).toBe(204)
    expect((await call(t.reviewer.as, 'GET', '/members')).status).toBe(404)
    expect(workos.made.removed).toContainEqual({
      organizationId: organizationOf(t.id),
      userId: t.reviewer.workosUserId,
    })

    // Concurrent removal removes once (204 + 404)
    const removing = workos.invites.removeMember.bind(workos.invites)
    vi.spyOn(workos.invites, 'removeMember').mockImplementation(async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 40))
      return removing(...args)
    })
    const both = await Promise.all([
      call(t.owner.as, 'DELETE', `/members/${t.editor.id}`),
      call(t.admin.as, 'DELETE', `/members/${t.editor.id}`),
    ])
    expect(both.map((a) => a.status).sort()).toEqual([204, 404])
  })

  it('enforces Owner handover rules, DB single-owner constraint, and concurrent handover safety', async () => {
    const t = await team()
    expect((await call(t.admin.as, 'POST', `/members/${t.admin2.id}/owner`)).status).toBe(403)
    expect((await call(t.owner.as, 'POST', `/members/${t.editor.id}/owner`)).status).toBe(400)
    expect((await call(t.owner.as, 'POST', `/members/${t.owner.id}/owner`)).status).toBe(400)

    // DB constraint rejects a second Owner
    await expect(
      db
        .update(memberships)
        .set({ role: 'owner' })
        .where(and(eq(memberships.workspaceId, t.id), eq(memberships.userId, t.admin.id))),
    ).rejects.toThrow()
    expect(await owners(t.id)).toBe(1)

    // Concurrent handover to two Admins succeeds for exactly one
    const both = await Promise.all([
      call(t.owner.as, 'POST', `/members/${t.admin.id}/owner`),
      call(t.owner.as, 'POST', `/members/${t.admin2.id}/owner`),
    ])
    expect(both.map((a) => a.status).sort()).toEqual([204, 403])
    expect(await owners(t.id)).toBe(1)
    // Former owner is now Admin and cannot hand over Owner again
    expect((await call(t.owner.as, 'POST', `/members/${t.admin.id}/owner`)).status).toBe(403)
  })

  it('prevents Owner from leaving while letting other roles leave and updating last-used open workspace', async () => {
    const [a, b] = [await team(), await team()]
    expect(await call(a.owner.as, 'POST', '/leave')).toEqual({ status: 400, json: { error: 'Hand over Owner first' } })

    const person = await addPerson([
      [a.id, 'editor'],
      [b.id, 'reviewer'],
    ])
    const open = async () => Me.parse((await request(person.as, 'GET', '/me')).json).open
    await call({ as: person.as, workspace: b.id }, 'GET', '')
    await call({ as: person.as, workspace: a.id }, 'GET', '')
    expect(await open()).toBe(a.id)
    expect((await call({ as: person.as, workspace: a.id }, 'POST', '/leave')).status).toBe(204)
    expect((await call({ as: person.as, workspace: a.id }, 'GET', '/members')).status).toBe(404)
    expect(workos.made.removed).toContainEqual({ organizationId: organizationOf(a.id), userId: person.workosUserId })
    expect(await open()).toBe(b.id)
    expect((await call({ as: person.as, workspace: b.id }, 'POST', '/leave')).status).toBe(204)
    expect(await open()).toBeNull()
  })
})

describe('invites', () => {
  it('sends invites as Owner/Admin with lower-cased email, isolates workspaces, and blocks Editor/Reviewer and invalid inputs', async () => {
    const email = fresh()
    const sent = await invite(`  ${email.toUpperCase()} `, 'editor')
    expect(sent).toMatchObject({ email, role: 'editor' })
    expect(workos.made.invitations.at(-1)).toMatchObject({
      email,
      organizationId: organizationOf(workspace.id),
      inviterUserId: personA.workosUserId,
    })
    expect((await pendingInvites('b')).map((i) => i.email)).not.toContain(email)
    expect(await pendingInvites('admin')).toContainEqual(sent)

    // Editor & Reviewer refused all 4 invite routes
    for (const as of ['editor', 'r']) {
      for (const res of [
        await call(as, 'GET', '/invites'),
        await call(as, 'POST', '/invites', { email: fresh(), role: 'reviewer' }),
        await call(as, 'POST', `/invites/${sent.id}/resend`),
        await call(as, 'DELETE', `/invites/${sent.id}`),
      ]) {
        expect(res.status).toBe(403)
      }
    }

    // Invalid inputs refused
    expect((await call('a', 'POST', '/invites', { email: fresh(), role: 'owner' })).status).toBe(400)
    expect(
      ApiError.parse((await call('a', 'POST', '/invites', { email: personBoth.email, role: 'admin' })).json).error,
    ).toContain('already a member')
    expect((await call('a', 'POST', '/invites', { email: 'not an email', role: 'editor' })).status).toBe(400)
  })

  it('updates role on resend, prevents duplicate concurrent invites (409), and cleans up on DB/WorkOS failure', async () => {
    const email = fresh()
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - DAY_MS })
    const first = await invite(email, 'editor')
    vi.useRealTimers()
    const again = await invite(email, 'admin')
    expect(again).toMatchObject({ id: first.id, email, role: 'admin', link: first.link })
    expect(Date.parse(again.expiresAt)).toBeGreaterThan(Date.parse(first.expiresAt))

    // Concurrent invite to same email -> one 201, one 409
    const raceEmail = fresh()
    const send = workos.invites.invite.bind(workos.invites)
    let release = () => {}
    const wait = new Promise<void>((resolve) => (release = resolve))
    let asked = 0
    vi.spyOn(workos.invites, 'invite').mockImplementation(async (...args) => {
      if (++asked === 2) release()
      await wait
      return send(...args)
    })
    const reqs = [
      call('a', 'POST', '/invites', { email: raceEmail, role: 'editor' }),
      call('admin', 'POST', '/invites', { email: raceEmail, role: 'reviewer' }),
    ]
    void Promise.race(reqs).then(release, release)
    expect((await Promise.all(reqs)).map((a) => a.status).sort()).toEqual([201, 409])

    // DB update failure revokes WorkOS invitation and leaves no row
    vi.restoreAllMocks()
    const failEmail = fresh()
    vi.spyOn(db, 'update').mockImplementationOnce(() => {
      throw new Error('connection lost')
    })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    expect((await call('a', 'POST', '/invites', { email: failEmail, role: 'editor' })).status).toBe(500)
    const sentWorkos = workos.made.invitations.find((i) => i.email === failEmail)
    expect((await workos.invites.read(sentWorkos?.id ?? '')).state).toBe('revoked')
    expect(await db.select().from(invites).where(eq(invites.email, failEmail))).toEqual([])
  })

  it('revokes pending invites, blocks revoking accepted invites (409), and isolates across workspaces (404)', async () => {
    const sent = await invite(fresh(), 'editor')
    const there = { as: 'b', workspace: other.id }
    expect((await call(there, 'DELETE', `/invites/${sent.id}`)).status).toBe(404)
    expect((await call(there, 'POST', `/invites/${sent.id}/resend`)).status).toBe(404)

    expect(await call('a', 'DELETE', `/invites/${sent.id}`)).toEqual({ status: 204, json: null })
    expect((await call('a', 'DELETE', `/invites/${sent.id}`)).status).toBe(404)
    expect((await call('a', 'POST', `/invites/${sent.id}/resend`)).status).toBe(404)

    const accepted = await invite(fresh(), 'editor')
    workos.accept(workos.made.invitations.at(-1)?.id ?? '', `user_accepted_${run}`)
    expect((await call('a', 'DELETE', `/invites/${accepted.id}`)).status).toBe(409)
  })
})
