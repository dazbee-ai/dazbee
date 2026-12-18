// Consolidated /me summary and account deletion routes & pending-deletion recovery tests against Postgres & S3.
import { eq, inArray } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  accessRequests,
  aiCalls,
  aiGrants,
  aiJobs,
  aiLedger,
  assetFolders,
  assets,
  brands,
  dazbeeInvites,
  designs,
  invites,
  pendingDeletions,
  users,
  workspaces,
} from '@dazbee/db'
import { AccountDeletion, BrandSummary, DesignSummary, Invite, Me, SignedIn } from '@dazbee/schema'
import { signSessionToken } from '@dazbee/session-token'

import { createApp } from '../app.ts'
import { tokenSession } from '../sign-in/session.ts'
import {
  addPerson,
  addWorkspace,
  app,
  authorization,
  brand,
  call,
  db,
  organizationOf,
  other,
  personBoth,
  request,
  run,
  sessionSecret,
  storage,
  syncSecret,
  uploadImage,
  workos,
  workspace,
} from '../test-api.ts'
import { png } from '../test-files.ts'
import { finishDeletions, FOLDER_SETTLE_MS } from './pending-deletions.ts'

const DELETIONS_WAIT = { timeout: 20_000, interval: 50 }
const outage = () => Object.assign(new Error('WorkOS is down'), { status: 500 })

async function soloAccount() {
  const own = await addWorkspace('Own studio')
  const team = await addWorkspace('Team')
  const owner = await addPerson([[team.id, 'owner']])
  const person = await addPerson([
    [own.id, 'owner'],
    [team.id, 'editor'],
  ])
  const teamBrand = BrandSummary.parse(
    (await call({ as: owner.as, workspace: team.id }, 'POST', '/brands', { name: 'Team brand' })).json,
  )
  const ownBrand = BrandSummary.parse((await call(person.as, 'POST', '/brands', { name: 'Own brand' })).json)
  const ownDesign = DesignSummary.parse(
    (await call(person.as, 'POST', `/brands/${ownBrand.id}/designs`, { name: 'Own design' })).json,
  )
  const teamDesign = DesignSummary.parse(
    (
      await call({ as: person.as, workspace: team.id }, 'POST', `/brands/${teamBrand.id}/designs`, {
        name: 'Made for the team',
      })
    ).json,
  )
  await uploadImage(person.as, ownBrand.id, png(4, 4, `own-${run}-${person.id}`))
  return { own, team, owner, person, ownBrand, ownDesign, teamBrand, teamDesign }
}

const deleteAs = (as: string, email: string, deletes: string[]) => request(as, 'DELETE', '/me', { email, deletes })
const pendingFor = (targets: string[]) =>
  db.select().from(pendingDeletions).where(inArray(pendingDeletions.target, targets))

const finished = (targets: string[]) =>
  vi.waitFor(async () => {
    const left = await pendingFor(targets)
    if (left.some((row) => row.kind !== 'storage-folder')) throw new Error('still deleting')
    for (const row of left) if ((await storage.list(row.target)).length > 0) throw new Error('still deleting files')
  }, DELETIONS_WAIT)

const nextStart = async (targets: string[]) =>
  finishDeletions(
    db,
    { storage, signIn: workos.provider, invites: workos.invites },
    (await pendingFor(targets)).map((row) => row.id),
    Date.now() + FOLDER_SETTLE_MS,
  )

afterEach(() => {
  workos.failing.deleteOrganization = null
  workos.failing.deleteUser = null
  workos.failing.revoke = null
  vi.restoreAllMocks()
})

describe('GET /me and /me/deletion', () => {
  it('returns workspaces with roles/brand-limits, tracks last-used workspace, and enforces 401 without session', async () => {
    const me = async (as: string) => Me.parse((await request(as, 'GET', '/me')).json)
    expect(await me('both')).toEqual({
      id: personBoth.id,
      name: 'Bea Both',
      email: personBoth.email,
      workspaces: [
        { ...workspace, role: 'editor', limited: false },
        { ...other, role: 'editor', limited: false },
      ],
      open: other.id,
    })
    await call({ as: 'both', workspace: workspace.id }, 'GET', '')
    expect((await me('both')).open).toBe(workspace.id)
    await call({ as: 'both', workspace: other.id }, 'GET', '')

    const limited = await addPerson([
      [workspace.id, 'reviewer', [brand.id]],
      [other.id, 'editor'],
    ])
    expect((await me(limited.as)).workspaces).toEqual([
      { ...workspace, role: 'reviewer', limited: true },
      { ...other, role: 'editor', limited: false },
    ])
    expect(await request(null, 'GET', '/me')).toEqual({ status: 401, json: { error: 'Sign in first' } })
  })

  it('separates solo workspaces to delete from shared workspaces requiring Owner handover', async () => {
    const alone = await addWorkspace('Alone')
    const shared = await addWorkspace('Shared')
    const person = await addPerson([
      [alone.id, 'owner'],
      [shared.id, 'owner'],
    ])
    await addPerson([[shared.id, 'reviewer']])
    expect(AccountDeletion.parse((await request(person.as, 'GET', '/me/deletion')).json)).toEqual({
      deletes: [alone],
      handOver: [shared],
    })
  })
})

describe('DELETE /me and pending deletions', () => {
  it('deletes solo workspace, storage, nested folders, and invites while preserving team data and AI billing audit rows', async () => {
    const { own, team, owner, person, ownBrand, teamBrand, teamDesign } = await soloAccount()
    // Add nested asset folders with colliding names & AI audit records
    const projRes = await request(person.as, 'POST', `/workspaces/${own.id}/brands/${ownBrand.id}/projects`, {
      name: 'Folder proj',
    })
    const projectId = (projRes.json as { id: string }).id
    const root = (
      await request(person.as, 'POST', `/workspaces/${own.id}/brands/${ownBrand.id}/asset-folders`, { name: 'Photos' })
    ).json as { id: string }
    await request(person.as, 'POST', `/workspaces/${own.id}/brands/${ownBrand.id}/asset-folders`, {
      name: 'Photos',
      parentId: root.id,
    })
    await request(person.as, 'POST', `/workspaces/${own.id}/brands/${ownBrand.id}/asset-folders`, {
      name: 'Photos',
      projectId,
    })

    const ai = { grant: `grant-${person.id}`, job: `job-${person.id}`, call: `call-${person.id}` }
    await db.insert(aiGrants).values({
      id: ai.grant,
      workspaceId: own.id,
      source: 'gift',
      amount: 10_000_000n,
      usageRate: 1_000_000n,
      expiresAt: new Date(Date.now() + 86_400_000),
      givenBy: person.id,
    })
    await db
      .insert(aiJobs)
      .values({ id: ai.job, workspaceId: own.id, memberId: person.id, kind: 'calls', state: 'done', input: {} })
    await db.insert(aiCalls).values({
      id: ai.call,
      jobId: ai.job,
      workspaceId: own.id,
      callIndex: 0,
      try: 1,
      attempt: 1,
      feature: 'calls',
      function: 'test-function',
      preset: 'test',
      kind: 'text',
      model: 'gpt-6-luna',
      seller: 'openai',
      state: 'done',
    })
    await db.insert(aiLedger).values({ grantId: ai.grant, jobId: ai.job, callId: ai.call, kind: 'charge', amount: -1n })

    const invitedElsewhere = await addWorkspace('Invited them')
    const inviter = await addPerson([[invitedElsewhere.id, 'owner']])
    const invitation = Invite.parse(
      (
        await call({ as: inviter.as, workspace: invitedElsewhere.id }, 'POST', '/invites', {
          email: person.email,
          role: 'editor',
        })
      ).json,
    )
    const [providerInvite] = await db
      .select({ id: invites.providerInviteId })
      .from(invites)
      .where(eq(invites.id, invitation.id))
    await db.insert(dazbeeInvites).values({
      id: `dazbee-${person.id}`,
      email: person.email,
      expiresAt: new Date(Date.now() + 86_400_000),
    })
    await db.insert(accessRequests).values({
      id: `request-${person.id}`,
      email: person.email,
      name: 'Them',
      company: 'Own studio',
    })

    expect(await deleteAs(person.as, ` ${person.email.toUpperCase()} `, [own.id])).toEqual({ status: 204, json: null })
    await finished([`workspaces/${own.id}/`, organizationOf(own.id), person.workosUserId, providerInvite?.id ?? ''])

    expect(await db.select().from(users).where(eq(users.id, person.id))).toEqual([])
    expect(await db.select().from(workspaces).where(eq(workspaces.id, own.id))).toEqual([])
    expect(await db.select().from(assets).where(eq(assets.workspaceId, own.id))).toEqual([])
    expect(await db.select().from(assetFolders).where(eq(assetFolders.workspaceId, own.id))).toEqual([])
    expect(await storage.list(`workspaces/${own.id}/`)).toEqual([])
    expect(await db.select().from(dazbeeInvites).where(eq(dazbeeInvites.email, person.email))).toEqual([])
    expect(await db.select().from(accessRequests).where(eq(accessRequests.email, person.email))).toEqual([])
    expect(workos.made.deletedOrganizations).toContain(organizationOf(own.id))
    expect(workos.made.deletedUsers).toContain(person.workosUserId)
    expect((await workos.invites.read(providerInvite?.id ?? '')).state).toBe('revoked')

    // Team data & AI billing audit rows preserved
    expect((await call({ as: owner.as, workspace: team.id }, 'GET', `/brands/${teamBrand.id}/designs`)).json).toEqual([
      expect.objectContaining({ id: teamDesign.id }),
    ])
    expect(await db.select({ id: aiGrants.id }).from(aiGrants).where(eq(aiGrants.workspaceId, own.id))).toHaveLength(1)
    expect(await db.select({ id: aiCalls.id }).from(aiCalls).where(eq(aiCalls.workspaceId, own.id))).toHaveLength(1)
    expect(await db.select({ call: aiLedger.callId }).from(aiLedger).where(eq(aiLedger.jobId, ai.job))).toHaveLength(1)
    expect(await nextStart([`workspaces/${own.id}/`])).toBe(0)
  })

  it('invalidates sessions immediately (401), ends WorkOS session, and allows re-signup into a fresh workspace', async () => {
    const { own, person, ownBrand } = await soloAccount()
    const { token } = signSessionToken(sessionSecret, { userId: person.id, workosSessionId: `session-${person.id}` })
    const deleted = await app.request('/me', {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ email: person.email, deletes: [own.id] }),
    })
    expect(deleted.status).toBe(204)
    expect(workos.made.endedSessions).toContain(`session-${person.id}`)
    expect((await request(person.as, 'GET', '/me')).status).toBe(401)
    expect((await call({ as: person.as, workspace: own.id }, 'GET', `/brands/${ownBrand.id}/designs`)).status).toBe(401)

    const code = `code-again-${person.id}`
    workos.people[code] = {
      user: { id: `workos-again-${person.id}`, email: person.email, name: 'Again', emailVerified: true },
      sessionId: null,
    }
    const signedIn = await app.request('/auth/callback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    })
    expect(signedIn.status).toBe(200)
    const { open } = SignedIn.parse(await signedIn.json())
    expect(open).not.toBe(own.id)
  })

  it('blocks deletion on wrong email (400), stale workspace list (409), or unhanded shared ownership (409) until handed over', async () => {
    const { own, person } = await soloAccount()
    expect((await deleteAs(person.as, 'someone@example.com', [own.id])).status).toBe(400)
    expect((await deleteAs(person.as, person.email, [])).status).toBe(409)

    const admin = await addPerson([[own.id, 'admin']])
    expect(await deleteAs(person.as, person.email, [own.id])).toEqual({
      status: 409,
      json: { error: 'Hand over Owner first', handOver: [{ id: own.id, name: 'Own studio' }] },
    })
    expect((await call(person.as, 'POST', `/members/${admin.id}/owner`)).status).toBe(204)
    expect((await deleteAs(person.as, person.email, [])).status).toBe(204)
    expect(await db.select({ id: brands.id }).from(brands).where(eq(brands.workspaceId, own.id))).toHaveLength(1)
    expect(await db.select({ id: designs.id }).from(designs).where(eq(designs.workspaceId, own.id))).toHaveLength(1)
    expect(workos.made.deletedOrganizations).not.toContain(organizationOf(own.id))
  })

  it('queues failed external deletions for retry and protects re-registered WorkOS users', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { own, person } = await soloAccount()
    const failing = createApp({
      db,
      storage: { ...storage, deleteFolder: () => Promise.reject(new Error('storage is down')) },
      sessionOf: tokenSession(sessionSecret),
      syncSecret,
      build: 'test-build',
      signIn: { provider: workos.provider, secret: sessionSecret },
      invites: { workos: workos.invites, dev: null },
    })
    workos.failing.deleteOrganization = outage()
    workos.failing.deleteUser = outage()
    const response = await failing.request('/me', {
      method: 'DELETE',
      headers: { ...authorization(person.as), 'content-type': 'application/json' },
      body: JSON.stringify({ email: person.email, deletes: [own.id] }),
    })
    expect(response.status).toBe(204)
    const targets = [`workspaces/${own.id}/`, organizationOf(own.id), person.workosUserId]
    await vi.waitFor(() => expect(console.log).toHaveBeenCalledTimes(3), DELETIONS_WAIT)
    expect((await pendingFor(targets)).map((row) => row.kind).sort()).toEqual([
      'storage-folder',
      'workos-organization',
      'workos-user',
    ])

    workos.failing.deleteOrganization = null
    workos.failing.deleteUser = null
    expect(await nextStart(targets)).toBe(0)
    expect(await pendingFor(targets)).toEqual([])
    expect(await storage.list(`workspaces/${own.id}/`)).toEqual([])

    // Re-registered WorkOS user is NOT deleted by stale pendingDeletion
    const active = await addPerson([[(await addWorkspace()).id, 'owner']])
    const id = `pending-${active.id}`
    await db.insert(pendingDeletions).values({ id, kind: 'workos-user', target: active.workosUserId })
    expect(await finishDeletions(db, { storage, signIn: workos.provider, invites: workos.invites }, [id])).toBe(0)
    expect(workos.made.deletedUsers).not.toContain(active.workosUserId)
  })
})
