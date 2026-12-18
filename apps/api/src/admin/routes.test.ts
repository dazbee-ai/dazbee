// Early access routes and Dazbee invites against Postgres from Docker Compose, with the WorkOS stand-in:
// /admin answers anyone but an admin 404, the waiting list enforces per-IP limits and Turnstile, and admins
// invite, cancel, resend, remove (revoking sessions and agent accesses), and re-invite users.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { accessRequests, memberships, users, workspaces } from '@dazbee/db'
import { AccessRequest, DazbeeInvite, DazbeeInvites, SignInRefused } from '@dazbee/schema'

import { findAccessOfToken, issueTokens, makeAccess, refreshTokens } from '../agents/agent-accesses.ts'
import { addPerson, db, run, workos, workspace } from '../test-api.ts'
import { addAdmin, app, ask, earlyApp, inviteAs, newPerson, signIn, tokenOf } from './test-early-access.ts'
import { siteverify } from './turnstile.ts'
import { REQUESTS_PER_WINDOW } from './waiting-list.ts'

let admin: Awaited<ReturnType<typeof addAdmin>>
let siteverifyServer: Server
let siteverifyUrl = ''
const verified: URLSearchParams[] = []

beforeAll(async () => {
  admin = await addAdmin()
  siteverifyServer = createServer((req, res) => {
    let text = ''
    req.on('data', (chunk: Buffer) => (text += chunk.toString()))
    req.on('end', () => {
      const form = new URLSearchParams(text)
      verified.push(form)
      const success = form.get('secret') === 'the-secret' && form.get('response') === 'good-token'
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ success }))
    })
  })
  await new Promise<void>((resolve) => siteverifyServer.listen(0, '127.0.0.1', resolve))
  siteverifyUrl = `http://127.0.0.1:${(siteverifyServer.address() as AddressInfo).port}/siteverify`
})

afterAll(async () => {
  await new Promise((resolve) => siteverifyServer.close(resolve))
})

let addresses = 0
const newAddress = () => `203.0.113.${(addresses += 1)}`

let requests = 0
const newRequest = () => ({
  email: `waiting-${(requests += 1)}-${run}@example.com`,
  name: `Waiting ${requests}`,
  company: 'Harbour Coffee',
  note: 'Ads for our spring menu',
})

async function requestToJoin(body: unknown, address: string, on = app) {
  const response = await on.request('/access-requests', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': address },
    body: JSON.stringify(body),
  })
  return response.status
}

async function storedRequest(email: string) {
  return db
    .select({ name: accessRequests.name, note: accessRequests.note, invitedAt: accessRequests.invitedAt })
    .from(accessRequests)
    .where(eq(accessRequests.email, email))
}

async function waitingList() {
  return AccessRequest.array().parse((await ask(admin.token, 'GET', '/admin/access-requests')).json)
}

async function listedInvites() {
  return DazbeeInvites.parse((await ask(admin.token, 'GET', '/admin/invites')).json)
}

async function membershipsOf(workosUserId: string) {
  return db
    .select({ workspaceId: memberships.workspaceId, role: memberships.role, name: workspaces.name })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(eq(users.workosUserId, workosUserId))
}

async function joined() {
  const { person, code } = newPerson()
  const { invite, invitationId } = await inviteAs(admin.token, person.user.email)
  workos.accept(invitationId, person.user.id)
  const answer = await signIn(code)
  expect(answer.status).toBe(200)
  return { person, code, invite, session: answer.session }
}

describe('/admin', () => {
  it('answers anyone but an admin 404 on every /admin/* route, and lets admins in', async () => {
    // A workspace Admin is not a Dazbee admin.
    const member = await addPerson([[workspace.id, 'admin']])
    const routes = [...new Set(app.routes.filter((r) => r.path.startsWith('/admin/') && r.method !== 'ALL'))]
    expect(routes.map((r) => `${r.method} ${r.path}`)).toEqual(
      expect.arrayContaining(['GET /admin/invites', 'POST /admin/invites', 'POST /admin/invites/:inviteId/remove']),
    )
    const answered = []
    for (const route of routes) {
      const path = route.path.replace(/:\w+/g, 'any')
      for (const token of [null, tokenOf(member.id)]) {
        const { status, json } = await ask(token, route.method, path, route.method === 'GET' ? undefined : {})
        if (status !== 404 || JSON.stringify(json) !== '{"error":"Not found"}')
          answered.push(`${route.method} ${route.path} ${token ? 'as a member' : 'signed out'}: ${status}`)
      }
    }
    expect(answered).toEqual([])

    const invites = await ask(admin.token, 'GET', '/admin/invites')
    expect(invites.status).toBe(200)
    expect(DazbeeInvites.safeParse(invites.json).success).toBe(true)
    expect((await ask(admin.token, 'GET', '/me')).status).toBe(200)
  })
})

describe('waiting list', () => {
  it('upserts requests per email, hides existing accounts, and lets an admin invite or dismiss them', async () => {
    const member = await addPerson([[workspace.id, 'editor']])
    expect(await requestToJoin({ ...newRequest(), email: member.email }, newAddress())).toBe(204)

    const address = newAddress()
    const request = newRequest()
    expect(await requestToJoin(request, address)).toBe(204)
    expect(await requestToJoin({ ...request, email: request.email.toUpperCase(), note: 'And posts' }, address)).toBe(
      204,
    )
    expect(await storedRequest(request.email)).toEqual([{ name: request.name, note: 'And posts', invitedAt: null }])

    const [listed] = (await waitingList()).filter((each) => each.email === request.email)
    expect(listed).toMatchObject({ name: request.name, company: request.company, note: 'And posts' })

    const sent = workos.made.invitations.length
    const invited = await ask(admin.token, 'POST', `/admin/access-requests/${listed?.id}/invite`)
    expect(invited.status).toBe(201)
    expect(DazbeeInvite.parse(invited.json).email).toBe(request.email)
    expect(workos.made.invitations.slice(sent)).toEqual([expect.objectContaining({ email: request.email })])
    expect((await storedRequest(request.email))[0]?.invitedAt).toBeInstanceOf(Date)
    expect((await waitingList()).map((each) => each.email)).not.toContain(request.email)
    expect((await listedInvites()).pending.map((each) => each.email)).toContain(request.email)

    // Asking again puts the request back on the waiting list; dismissing deletes it.
    await requestToJoin(request, newAddress())
    const [relisted] = (await waitingList()).filter((each) => each.email === request.email)
    expect(relisted).toBeDefined()
    expect((await ask(admin.token, 'DELETE', `/admin/access-requests/${relisted?.id}`)).status).toBe(204)
    expect(await storedRequest(request.email)).toEqual([])
    expect((await ask(admin.token, 'DELETE', `/admin/access-requests/${relisted?.id}`)).status).toBe(404)
  })

  it(`rate-limits per IP after ${REQUESTS_PER_WINDOW} requests and enforces Turnstile when configured`, async () => {
    const address = newAddress()
    for (let i = 0; i < REQUESTS_PER_WINDOW; i += 1) expect(await requestToJoin(newRequest(), address)).toBe(204)
    const sixth = newRequest()
    expect(await requestToJoin(sixth, address)).toBe(429)
    expect(await storedRequest(sixth.email)).toEqual([])
    expect(await requestToJoin(newRequest(), newAddress())).toBe(204)

    const checked = earlyApp({ turnstile: siteverify('the-secret', siteverifyUrl) })
    const checkedAddress = newAddress()
    const without = newRequest()
    const bad = newRequest()
    expect(await requestToJoin(without, checkedAddress, checked)).toBe(400)
    expect(await requestToJoin({ ...bad, turnstileToken: 'bad-token' }, checkedAddress, checked)).toBe(400)
    expect(await storedRequest(without.email)).toEqual([])
    expect(await storedRequest(bad.email)).toEqual([])

    const good = newRequest()
    expect(await requestToJoin({ ...good, turnstileToken: 'good-token' }, checkedAddress, checked)).toBe(204)
    expect(await storedRequest(good.email)).toHaveLength(1)
    expect(verified.at(-1)?.get('remoteip')).toBe(checkedAddress)
  })
})

describe('Dazbee invites', () => {
  it('signs up an invited person into their own workspace, handles resend/existing/pending/cancelled invites', async () => {
    // Sign up through accepted invite, then sign in again.
    const { person, code, invite, session } = await joined()
    expect(await membershipsOf(person.user.id)).toEqual([
      { workspaceId: session?.open, role: 'owner', name: person.user.name },
    ])
    expect(workos.made.invitations.find((sent) => sent.email === person.user.email)).toMatchObject({
      organizationId: null,
    })
    const list = await listedInvites()
    expect(list.joined).toContainEqual(
      expect.objectContaining({ id: invite.id, email: person.user.email, name: person.user.name }),
    )
    expect(list.pending.map((each) => each.email)).not.toContain(person.user.email)
    const again = await signIn(code)
    expect(again.status).toBe(200)
    expect(again.session?.open).toBe(session?.open)

    // Existing account email is refused without sending an invite.
    const sentBefore = workos.made.invitations.length
    expect(await ask(admin.token, 'POST', '/admin/invites', { email: person.user.email.toUpperCase() })).toEqual({
      status: 400,
      json: { error: `${person.user.email} already has an account` },
    })
    expect(workos.made.invitations).toHaveLength(sentBefore)

    // Pending invite: blocks sign-in before opening, resends without duplicate invite, cancels cleanly.
    const pending = newPerson()
    const { invite: pendingInvite, invitationId } = await inviteAs(admin.token, pending.person.user.email)
    const unopened = await signIn(pending.code)
    expect(unopened.status).toBe(403)
    expect(SignInRefused.parse(unopened.json).reason).toBe('open-invite')
    expect(await db.select().from(users).where(eq(users.workosUserId, pending.person.user.id))).toEqual([])

    const afterInvite = workos.made.invitations.length
    expect((await ask(admin.token, 'POST', `/admin/invites/${pendingInvite.id}/resend`)).status).toBe(200)
    expect((await inviteAs(admin.token, pending.person.user.email)).invite.id).toBe(pendingInvite.id)
    expect(workos.made.invitations).toHaveLength(afterInvite)

    expect((await ask(admin.token, 'DELETE', `/admin/invites/${pendingInvite.id}`)).status).toBe(204)
    workos.accept(invitationId, pending.person.user.id)
    const cancelled = await signIn(pending.code)
    expect(cancelled.status).toBe(403)
    expect(SignInRefused.parse(cancelled.json).reason).toBe('early-access')
    expect((await listedInvites()).pending.map((each) => each.id)).not.toContain(pendingInvite.id)
  })

  it('removes a joined person, revoking sessions and agent accesses, and handles cancelled/accepted re-invites', async () => {
    const { person, code, invite, session } = await joined()
    const token = session?.token ?? ''
    expect((await ask(token, 'GET', '/me')).status).toBe(200)

    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.workosUserId, person.user.id))
    const accessId = await makeAccess(db, {
      userId: user?.id ?? '',
      workspaceId: session?.open ?? '',
      brandIds: null,
      writes: true,
      clientId: null,
      clientName: 'Claude Code',
    })
    const tokens = await issueTokens(db, accessId)

    expect((await ask(admin.token, 'POST', `/admin/invites/${invite.id}/remove`)).status).toBe(204)
    const refusedMe = await ask(token, 'GET', '/me')
    expect(refusedMe.status).toBe(401)
    expect(SignInRefused.parse(refusedMe.json).reason).toBe('early-access')
    expect((await ask(token, 'GET', `/workspaces/${session?.open}`)).status).toBe(401)
    expect(await refreshTokens(db, tokens.refreshToken)).toEqual({ ok: false, error: 'invalid_grant' })

    const refusedSignIn = await signIn(code)
    expect(refusedSignIn.status).toBe(403)
    expect(SignInRefused.parse(refusedSignIn.json).reason).toBe('early-access')
    expect(workos.made.endedSessions).toContain(person.sessionId)
    expect(await membershipsOf(person.user.id)).toHaveLength(1)
    const afterRemove = await listedInvites()
    expect(afterRemove.removed).toContainEqual(expect.objectContaining({ id: invite.id, email: person.user.email }))
    expect(afterRemove.joined.map((each) => each.email)).not.toContain(person.user.email)
    expect((await ask(admin.token, 'POST', `/admin/invites/${invite.id}/remove`)).status).toBe(404)

    // Re-inviting and cancelling before they open keeps them out.
    const { invite: cancelledReinvite } = await inviteAs(admin.token, person.user.email)
    expect(SignInRefused.parse((await signIn(code)).json).reason).toBe('open-invite')
    expect((await ask(admin.token, 'DELETE', `/admin/invites/${cancelledReinvite.id}`)).status).toBe(204)
    expect(SignInRefused.parse((await signIn(code)).json).reason).toBe('early-access')

    // Re-inviting and accepting lets them back in to their workspace without reviving old agent tokens.
    const { invitationId } = await inviteAs(admin.token, person.user.email)
    workos.accept(invitationId, person.user.id)
    const back = await signIn(code)
    expect(back.status).toBe(200)
    expect(back.session?.open).toBe(session?.open)
    expect((await ask(token, 'GET', '/me')).status).toBe(200)
    expect((await listedInvites()).removed.map((each) => each.email)).not.toContain(person.user.email)
    expect(await findAccessOfToken(db, tokens.accessToken)).toBeNull()
    expect(await refreshTokens(db, tokens.refreshToken)).toEqual({ ok: false, error: 'invalid_grant' })
  })
})
