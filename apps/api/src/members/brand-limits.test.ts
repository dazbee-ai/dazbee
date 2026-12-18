// Brand-scoped membership limits: invite limits, PATCH revocation, member masking, template permissions, and DB constraint.
import { randomUUID } from 'node:crypto'

import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { brands, memberships } from '@dazbee/db'
import { BrandSummary, DesignSummary, Invite, SignedIn, TemplateSummary, WorkspaceMember } from '@dazbee/schema'

import { addPerson, app, brand, call, db, otherBrand, request, run, sibling, workos, workspace } from '../test-api.ts'

const blank = {
  meta: { designId: 'any', name: 'Plain' },
  pages: { p1: { name: 'Page 1', order: 'a0' } },
  frames: {
    sq: {
      pageId: 'p1',
      name: 'Square',
      width: 200,
      height: 200,
      x: 0,
      y: 0,
      fills: [{ type: 'solid', color: '#FFFFFFFF' }],
      order: 'a0',
    },
  },
  nodes: {},
}

let people = 0
function newPerson() {
  const n = (people += 1)
  const person = {
    user: {
      id: `user_limit_${n}_${run}`,
      email: `limit-${n}-${run}@example.com`,
      name: `Limit ${n}`,
      emailVerified: true,
    },
    sessionId: null,
  }
  workos.people[`code-limit-${n}-${run}`] = person
  const signIn = async () => {
    const response = await app.request('/auth/callback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: `code-limit-${n}-${run}` }),
    })
    return SignedIn.parse(await response.json())
  }
  return { person, signIn }
}

async function withToken(token: string, method: string, path: string) {
  const response = await app.request(`/workspaces/${workspace.id}${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
  })
  return { status: response.status, json: (await response.json()) as unknown }
}

const brandIdsOf = async (as: string) =>
  BrandSummary.array()
    .parse((await call(as, 'GET', '/brands')).json)
    .map((b) => b.id)

describe('brand-limited memberships', () => {
  it('applies brandIds on invite acceptance, clears limit on Admin promotion, and yields [] if all brands are deleted', async () => {
    const { person, signIn } = newPerson()
    const sent = await call('a', 'POST', '/invites', {
      email: person.user.email,
      role: 'reviewer',
      brandIds: [sibling.id, sibling.id],
    })
    expect(sent.status).toBe(201)
    expect(Invite.parse(sent.json).brandIds).toEqual([sibling.id])

    const invitation = workos.made.invitations.find((i) => i.email === person.user.email)
    workos.accept(invitation?.id ?? '', person.user.id)
    const { token } = await signIn()
    expect(
      BrandSummary.array()
        .parse((await withToken(token, 'GET', '/brands')).json)
        .map((b) => b.id),
    ).toEqual([sibling.id])
    expect((await withToken(token, 'GET', `/brands/${brand.id}/designs`)).status).toBe(404)

    const member = WorkspaceMember.array()
      .parse((await call('a', 'GET', '/members')).json)
      .find((m) => m.email === person.user.email)
    expect((await call('a', 'PATCH', `/members/${member?.id}`, { role: 'admin' })).json).toMatchObject({
      role: 'admin',
      brandIds: null,
    })
    expect(BrandSummary.array().parse((await withToken(token, 'GET', '/brands')).json).length).toBeGreaterThan(1)

    // Deleting a limited member's last brand leaves [] (never escalates to all brands)
    const late = { id: `brand-limit-${randomUUID().slice(0, 8)}`, workspaceId: workspace.id, name: 'Late' }
    await db.insert(brands).values(late)
    const reviewer = await addPerson([[workspace.id, 'reviewer', [late.id]]])
    await db.delete(brands).where(and(eq(brands.id, late.id), eq(brands.workspaceId, workspace.id)))
    expect(await brandIdsOf(reviewer.as)).toEqual([])
  })

  it('validates brandIds on invites and PATCH, revokes sync-token access immediately, and enforces DB constraint', async () => {
    const { person } = newPerson()
    for (const body of [
      { email: person.user.email, role: 'editor', brandIds: [] },
      { email: person.user.email, role: 'editor', brandIds: [brand.id, otherBrand.id] },
      { email: person.user.email, role: 'admin', brandIds: [brand.id] },
    ]) {
      expect((await call('a', 'POST', '/invites', body)).status).toBe(400)
    }

    const editor = await addPerson([[workspace.id, 'editor', [brand.id, sibling.id]]])
    const admin = await addPerson([[workspace.id, 'admin']])
    expect((await call('a', 'PATCH', `/members/${editor.id}`, { brandIds: [otherBrand.id] })).status).toBe(400)
    expect((await call('a', 'PATCH', `/members/${admin.id}`, { brandIds: [brand.id] })).status).toBe(400)
    expect((await call('editor', 'PATCH', `/members/${editor.id}`, { brandIds: null })).status).toBe(403)

    // Removing a brand revokes sync token and design access immediately
    const design = DesignSummary.parse((await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Lost' })).json)
    expect((await call(editor.as, 'POST', `/brands/${brand.id}/designs/${design.id}/sync-token`)).status).toBe(200)
    expect((await call('a', 'PATCH', `/members/${editor.id}`, { brandIds: [sibling.id] })).status).toBe(200)
    expect((await call(editor.as, 'POST', `/brands/${brand.id}/designs/${design.id}/sync-token`)).status).toBe(404)

    // DB CHECK constraint prevents limiting an Admin
    const ofAdmin = and(eq(memberships.workspaceId, workspace.id), eq(memberships.userId, admin.id))
    await expect(db.update(memberships).set({ limited: true }).where(ofAdmin)).rejects.toMatchObject({
      cause: { constraint: 'memberships_limited_role' },
    })
  })

  it(
    'masks other brands in /members and restricts workspace templates for limited members',
    { timeout: 60_000 },
    async () => {
      const reviewer = await addPerson([[workspace.id, 'reviewer', [sibling.id]]])
      const both = await addPerson([[workspace.id, 'editor', [brand.id, sibling.id]]])
      const seen = WorkspaceMember.array().parse((await call(reviewer.as, 'GET', '/members')).json)
      expect(seen.find((m) => m.id === both.id)?.brandIds).toEqual([sibling.id])

      const save = (as: string, scope: string) =>
        call(as, 'POST', `/brands/${sibling.id}/templates`, { name: 'Shared', scope, content: blank })
      const shared = TemplateSummary.parse((await save('a', 'workspace')).json)
      const editor = await addPerson([[workspace.id, 'editor', [sibling.id]]])
      const ofShared = `/brands/${sibling.id}/templates/${shared.id}`
      expect((await call(editor.as, 'GET', `/brands/${sibling.id}/templates`)).status).toBe(200)
      expect((await request(editor.as, 'GET', `/workspaces/${workspace.id}/brands/${brand.id}/templates`)).status).toBe(
        404,
      )
      expect((await save(editor.as, 'workspace')).status).toBe(403)
      expect((await call(editor.as, 'PATCH', ofShared, { name: 'Mine' })).status).toBe(403)
      expect((await call(editor.as, 'DELETE', ofShared)).status).toBe(403)
      expect((await call(editor.as, 'POST', `${ofShared}/designs`, {})).status).toBe(201)

      // Can still manage own brand's templates
      const own = TemplateSummary.parse((await save(editor.as, 'brand')).json)
      expect(
        (await call(editor.as, 'PATCH', `/brands/${sibling.id}/templates/${own.id}`, { name: 'Mine' })).status,
      ).toBe(200)
      expect((await call(editor.as, 'DELETE', `/brands/${sibling.id}/templates/${own.id}`)).status).toBe(204)
    },
  )
})
