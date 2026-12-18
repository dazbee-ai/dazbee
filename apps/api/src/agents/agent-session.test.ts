// Agent accesses, token lifecycle, Settings routes, and agent-session route/scope/role enforcement
// against Postgres from Docker Compose.
import { and, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'

import { agentAccesses, agentTokens, brands, memberships, newId, users } from '@dazbee/db'
import { AgentAccessSummary, AgentMe, AssetSummary, BrandSummary, type MemberRole, SyncToken } from '@dazbee/schema'
import { verifySyncToken } from '@dazbee/sync-token'

import { createApp } from '../app.ts'
import { seedDevelopment, sessionOfRequest } from '../sign-in/session.ts'
import { bundledKey } from '../storage-keys.ts'
import { addPerson, addWorkspace, db, request, sessionSecret, storage, syncSecret, uploadImage } from '../test-api.ts'
import { png, sha256 } from '../test-files.ts'
import { endAccess, findAccessOfToken, issueTokens, listAccesses, makeAccess, refreshTokens } from './agent-accesses.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** The routes an agent may ask, listed independently from the app so any drift is caught. */
const AGENTS_ROUTES = [
  'GET /agent/me',
  'GET /workspaces/:workspaceId/brands',
  'GET /workspaces/:workspaceId/brands/:brandId/designs',
  'POST /workspaces/:workspaceId/brands/:brandId/designs',
  'GET /workspaces/:workspaceId/brands/:brandId/assets',
  'GET /workspaces/:workspaceId/brands/:brandId/assets/:assetId',
  'POST /workspaces/:workspaceId/brands/:brandId/assets/from-url',
  'POST /workspaces/:workspaceId/brands/:brandId/assets/upload-links',
  'PUT /uploads/:token',
  'GET /workspaces/:workspaceId/stock/photos',
  'POST /workspaces/:workspaceId/brands/:brandId/assets/from-stock',
  'POST /workspaces/:workspaceId/brands/:brandId/assets/from-bundle',
  'GET /workspaces/:workspaceId/brands/:brandId/fonts',
  'GET /workspaces/:workspaceId/brands/:brandId/fonts/faces/:faceId',
  'GET /workspaces/:workspaceId/brands/:brandId/kit',
  'GET /workspaces/:workspaceId/brands/:brandId/scan',
  'POST /workspaces/:workspaceId/brands/:brandId/scan',
  'POST /workspaces/:workspaceId/brands/:brandId/designs/:designId/sync-token',
]

const app = createApp({
  db,
  storage,
  sessionOf: sessionOfRequest({ db, secret: sessionSecret, dev: true }),
  syncSecret,
  build: 'test-build',
})

async function ask(token: string | null, method: string, path: string, body?: unknown) {
  const response = await app.request(path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: response.status, json: response.status === 204 ? null : ((await response.json()) as unknown) }
}

async function agent({
  role = 'editor',
  limited = false,
  brands: chosen,
  writes = true,
  issuedAt = new Date(),
}: { role?: MemberRole; limited?: boolean; brands?: number[]; writes?: boolean; issuedAt?: Date } = {}) {
  const workspace = await addWorkspace()
  const made = [
    { id: newId(), workspaceId: workspace.id, name: 'First' },
    { id: newId(), workspaceId: workspace.id, name: 'Second' },
  ]
  await db.insert(brands).values(made)
  const person = await addPerson([limited ? [workspace.id, role, [made[0]?.id ?? '']] : [workspace.id, role]])
  const brandIds = chosen ? chosen.map((i) => made[i]?.id ?? '') : null
  const access = { userId: person.id, workspaceId: workspace.id, brandIds, writes, clientId: null }
  const accessId = await makeAccess(db, { ...access, clientName: 'Claude Code' })
  const tokens = await issueTokens(db, accessId, issuedAt)
  const brand = (i: number) => `/workspaces/${workspace.id}/brands/${made[i]?.id}`
  return { workspace, brands: made, person, access, accessId, ...tokens, brand }
}

const me = async (token: string) => (await ask(token, 'GET', '/agent/me')).status

async function designOf(a: Awaited<ReturnType<typeof agent>>) {
  const made = await request(a.person.as, 'POST', `${a.brand(0)}/designs`, { name: 'Spring' })
  return (made.json as { id: string }).id
}

beforeAll(async () => {
  await seedDevelopment(db)
})

describe('agent accesses & Settings routes', () => {
  it('manages hashed token issuance, lookup/expiry/lastUsedAt throttle, rotation, reuse revocation, and listing', async () => {
    const { id: workspaceId } = await addWorkspace()
    const editor = await addPerson([[workspaceId, 'editor']])
    const colleague = await addPerson([[workspaceId, 'editor']])
    const base = { userId: editor.id, workspaceId, brandIds: null, writes: true, clientId: null }
    const accessId = await makeAccess(db, { ...base, clientName: 'Claude Code' })
    expect(await db.select().from(agentTokens).where(eq(agentTokens.accessId, accessId))).toEqual([])

    const now = new Date()
    const first = await issueTokens(db, accessId, now)
    expect(first.accessToken).toMatch(/^dazbee_at_[\w-]{43}$/)
    expect(first.refreshToken).toMatch(/^dazbee_rt_[\w-]{43}$/)
    expect(first.accessExpiresAt).toEqual(new Date(now.getTime() + HOUR))
    expect(first.refreshExpiresAt).toEqual(new Date(now.getTime() + 30 * 24 * HOUR))
    const stored = JSON.stringify(await db.select().from(agentTokens).where(eq(agentTokens.accessId, accessId)))
    for (const raw of [first.accessToken, first.refreshToken]) {
      expect(stored).not.toContain(raw)
      expect(stored).not.toContain(raw.slice('dazbee_at_'.length))
    }

    // Lookup, rejection of refresh/fake tokens, 1-minute lastUsedAt throttle, and the expiry boundary, whose lookup notes a use.
    expect(await findAccessOfToken(db, first.accessToken, now)).toEqual({
      id: accessId,
      userId: editor.id,
      workspaceId,
      brandIds: null,
      writes: true,
      clientName: 'Claude Code',
    })
    expect(await findAccessOfToken(db, first.refreshToken, now)).toBeNull()
    expect(await findAccessOfToken(db, `dazbee_at_${'x'.repeat(43)}`, now)).toBeNull()

    const lastUsed = async () =>
      (await listAccesses(db, workspaceId, editor.id)).find((a) => a.id === accessId)?.lastUsedAt
    expect(await lastUsed()).toBe(now.toISOString())
    await findAccessOfToken(db, first.accessToken, new Date(now.getTime() + 59_000))
    expect(await lastUsed()).toBe(now.toISOString())
    const later = new Date(now.getTime() + MINUTE)
    await findAccessOfToken(db, first.accessToken, later)
    expect(await lastUsed()).toBe(later.toISOString())
    expect(await findAccessOfToken(db, first.accessToken, new Date(now.getTime() + HOUR - 1))).not.toBeNull()
    expect(await findAccessOfToken(db, first.accessToken, new Date(now.getTime() + HOUR))).toBeNull()

    // Refresh rotates, prunes expired tokens while keeping swapped refresh token, and enforces 30s grace vs reuse kill.
    const afterExpiry = new Date(now.getTime() + 2 * HOUR)
    const rotated = await refreshTokens(db, first.refreshToken, afterExpiry)
    if (!rotated.ok) throw new Error('refresh failed')
    expect(rotated.tokens.accessToken).not.toBe(first.accessToken)
    const rows = await db.select().from(agentTokens).where(eq(agentTokens.accessId, accessId))
    expect(rows.map((r) => [r.kind, r.swappedAt !== null]).sort()).toEqual([
      ['access', false],
      ['refresh', false],
      ['refresh', true],
    ])
    const refused = { ok: false, error: 'invalid_grant' }
    expect(await refreshTokens(db, first.accessToken, afterExpiry)).toEqual(refused)
    expect(await refreshTokens(db, `dazbee_rt_${'x'.repeat(43)}`, afterExpiry)).toEqual(refused)
    expect(
      await refreshTokens(db, rotated.tokens.refreshToken, new Date(afterExpiry.getTime() + 30 * 24 * HOUR)),
    ).toEqual(refused)
    expect(await refreshTokens(db, first.refreshToken, new Date(afterExpiry.getTime() + 30_000))).toEqual(refused)
    expect(await findAccessOfToken(db, rotated.tokens.accessToken, afterExpiry)).not.toBeNull()
    expect(await refreshTokens(db, first.refreshToken, new Date(afterExpiry.getTime() + 30_001))).toEqual(refused)
    expect(await findAccessOfToken(db, rotated.tokens.accessToken, afterExpiry)).toBeNull()

    // Listing & endAccess isolate per member and workspace, ordered newest first.
    const live = await makeAccess(db, { ...base, brandIds: [], writes: false, clientName: 'Claude Desktop' })
    const live2 = await makeAccess(db, { ...base, clientName: 'Cursor' })
    await makeAccess(db, { ...base, userId: colleague.id, clientName: 'Theirs' })
    const { id: elsewhere } = await addWorkspace()
    await makeAccess(db, { ...base, workspaceId: elsewhere, clientName: 'Elsewhere' })
    const listed = await listAccesses(db, workspaceId, editor.id)
    expect(listed.map((a) => a.id)).toEqual([live2, live])
    expect(await endAccess(db, { workspaceId, userId: colleague.id }, live2)).toBe(false)
    expect(await endAccess(db, base, live2)).toBe(true)
    expect(await endAccess(db, base, live2)).toBe(false)
  })

  it('exposes member-only Settings routes for listing and ending accesses, hiding foreign workspaces', async () => {
    const { id: workspaceId } = await addWorkspace()
    const editor = await addPerson([[workspaceId, 'editor']])
    const colleague = await addPerson([[workspaceId, 'editor']])
    const { id: elsewhere } = await addWorkspace()
    const outsider = await addPerson([[elsewhere, 'owner']])
    const accessId = await makeAccess(db, {
      userId: editor.id,
      workspaceId,
      brandIds: null,
      writes: true,
      clientId: null,
      clientName: 'Claude Code',
    })
    const { accessToken } = await issueTokens(db, accessId)
    const path = `/workspaces/${workspaceId}/agent-accesses`

    const listed = await request(editor.as, 'GET', path)
    expect(listed.status).toBe(200)
    expect(AgentAccessSummary.array().parse(listed.json)).toEqual([
      {
        id: accessId,
        clientName: 'Claude Code',
        brandIds: null,
        writes: true,
        createdAt: expect.any(String),
        lastUsedAt: null,
      },
    ])
    expect((await request(colleague.as, 'GET', path)).json).toEqual([])
    expect((await request(colleague.as, 'DELETE', `${path}/${accessId}`)).status).toBe(404)
    expect((await request(outsider.as, 'GET', path)).status).toBe(404)
    expect((await request(outsider.as, 'DELETE', `${path}/${accessId}`)).status).toBe(404)
    expect(await findAccessOfToken(db, accessToken)).not.toBeNull()

    expect((await request(editor.as, 'DELETE', `${path}/${accessId}`)).status).toBe(204)
    expect(await findAccessOfToken(db, accessToken)).toBeNull()
    expect((await request(editor.as, 'GET', path)).json).toEqual([])
    expect((await request(editor.as, 'DELETE', `${path}/${accessId}`)).status).toBe(404)
  })
})

describe('agent session enforcement on main app', () => {
  it('reaches allowlisted routes, blocks every non-allowlisted route with 403, and blocks person sessions on /agent/me', async () => {
    const a = await agent({ role: 'owner' })
    const mine = await ask(a.accessToken, 'GET', '/agent/me')
    expect(mine.status).toBe(200)
    expect(AgentMe.parse(mine.json)).toEqual({
      id: a.accessId,
      workspaceId: a.workspace.id,
      brandIds: null,
      writes: true,
      clientName: 'Claude Code',
    })
    expect((await request(a.person.as, 'GET', '/agent/me')).status).toBe(403)

    const listed = await ask(a.accessToken, 'GET', `/workspaces/${a.workspace.id}/brands`)
    expect(
      BrandSummary.array()
        .parse(listed.json)
        .map((b) => b.name),
    ).toEqual(['First', 'Second'])
    expect((await ask(a.accessToken, 'POST', `${a.brand(0)}/designs`, { name: 'Made by an agent' })).status).toBe(201)

    const { asset } = await uploadImage(a.person.as, a.brands[0]?.id ?? '', png(4, 4, `agent-${a.accessId}`))
    for (const path of ['/designs', '/assets', `/assets/${asset.id}`, '/fonts', '/kit'])
      expect([path, (await ask(a.accessToken, 'GET', `${a.brand(0)}${path}`)).status]).toEqual([path, 200])
    expect(await ask(a.accessToken, 'GET', `${a.brand(0)}/fonts/faces/missing`)).toEqual({
      status: 404,
      json: { error: 'No such font' },
    })

    // Bundled asset import deduplicates bytes and rejects unknown hash.
    const bytes = png(4, 4, `sticker-${a.accessId}`)
    await storage.put(bundledKey(sha256(bytes)), bytes, 'image/png')
    const bundleInput = { sha256: sha256(bytes), name: 'Rocket · Fluent Emoji', tags: ['sticker'] }
    const added = await ask(a.accessToken, 'POST', `${a.brand(0)}/assets/from-bundle`, bundleInput)
    expect(added.status).toBe(201)
    const bundleAsset = AssetSummary.parse(added.json)
    expect(bundleAsset).toMatchObject({
      name: bundleInput.name,
      tags: ['sticker'],
      contentType: 'image/png',
      width: 4,
      height: 4,
    })
    expect(
      AssetSummary.parse((await ask(a.accessToken, 'POST', `${a.brand(0)}/assets/from-bundle`, bundleInput)).json).id,
    ).toBe(bundleAsset.id)
    expect(
      (
        await ask(a.accessToken, 'POST', `${a.brand(0)}/assets/from-bundle`, {
          ...bundleInput,
          sha256: sha256(png(4, 4, `missing-${a.accessId}`)),
        })
      ).status,
    ).toBe(404)

    // Sweep every non-allowlisted route on the app plus trailing-slash/suffix edge paths -> 403.
    const routes = [
      ...new Set(app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path}`)),
    ].filter((route) => !AGENTS_ROUTES.includes(route))
    expect(routes.length).toBeGreaterThan(40)
    const answered = []
    for (const route of routes) {
      const [method = '', pattern = ''] = route.split(' ')
      const path = pattern.replace(':workspaceId', a.workspace.id).replace(/:\w+/g, 'any')
      const res = await ask(a.accessToken, method, path, method === 'GET' ? undefined : {})
      if (res.status !== 403) answered.push(`${route}: ${res.status}`)
    }
    expect(answered).toEqual([])
    for (const extra of [`${a.brand(0)}/designs/`, '/agent/me/more'])
      expect(await ask(a.accessToken, 'GET', extra)).toEqual({ status: 403, json: { error: 'Agents may not do this' } })
  })

  it('rejects dead tokens (never dev fallback), member removal/leave/deletion, and refresh reuse with 401', async () => {
    const ended = await agent()
    await db.update(agentAccesses).set({ endedAt: new Date() }).where(eq(agentAccesses.id, ended.accessId))
    const expired = await agent({ issuedAt: new Date(Date.now() - 2 * HOUR) })
    const live = await agent()
    for (const token of [
      ended.accessToken,
      expired.accessToken,
      live.refreshToken,
      `dazbee_at_${'x'.repeat(43)}`,
      'dazbee_rt_x',
      live.accessToken.toUpperCase(),
    ]) {
      for (const path of ['/agent/me', '/me', `/workspaces/${ended.workspace.id}/brands`])
        expect([token, path, (await ask(token, 'GET', path)).status]).toEqual([token, path, 401])
    }
    expect((await ask(null, 'GET', '/me')).status).toBe(200)

    // Removed by owner (stays dead even if re-added), leaves workspace (stays dead), direct membership delete, user delete.
    const removed = await agent()
    const owner = await addPerson([[removed.workspace.id, 'owner']])
    expect(
      (await request(owner.as, 'DELETE', `/workspaces/${removed.workspace.id}/members/${removed.person.id}`)).status,
    ).toBe(204)
    expect(await me(removed.accessToken)).toBe(401)
    await db
      .insert(memberships)
      .values({ workspaceId: removed.workspace.id, userId: removed.person.id, role: 'editor' })
    expect(await me(removed.accessToken)).toBe(401)

    const left = await agent()
    expect((await request(left.person.as, 'POST', `/workspaces/${left.workspace.id}/leave`)).status).toBe(204)
    await db.insert(memberships).values({ workspaceId: left.workspace.id, userId: left.person.id, role: 'editor' })
    expect(await me(left.accessToken)).toBe(401)

    const unlinked = await agent()
    await db
      .delete(memberships)
      .where(and(eq(memberships.workspaceId, unlinked.workspace.id), eq(memberships.userId, unlinked.person.id)))
    expect(await me(unlinked.accessToken)).toBe(401)

    const deleted = await agent()
    await db.delete(users).where(eq(users.id, deleted.person.id))
    expect(await me(deleted.accessToken)).toBe(401)

    // Refresh reuse >30s invalidates both old & rotated access tokens at the HTTP layer.
    const now = new Date()
    const reused = await agent({ issuedAt: now })
    const rotated = await refreshTokens(db, reused.refreshToken, now)
    if (!rotated.ok) throw new Error('refresh failed')
    expect(await refreshTokens(db, reused.refreshToken, new Date(now.getTime() + 30_000))).toEqual({
      ok: false,
      error: 'invalid_grant',
    })
    expect(await me(rotated.tokens.accessToken)).toBe(200)
    expect(await refreshTokens(db, reused.refreshToken, new Date(now.getTime() + 31_000))).toEqual({
      ok: false,
      error: 'invalid_grant',
    })
    expect(await me(rotated.tokens.accessToken)).toBe(401)
    expect(await me(reused.accessToken)).toBe(401)
  })

  it('enforces workspace isolation and effective brand-scope intersection', async () => {
    const scoped = await agent({ brands: [0] })
    const { id: secondWs } = await addWorkspace()
    await db.insert(memberships).values({ workspaceId: secondWs, userId: scoped.person.id, role: 'owner' })
    expect((await ask(scoped.accessToken, 'GET', `/workspaces/${secondWs}/brands`)).status).toBe(404)
    expect((await ask(scoped.accessToken, 'GET', `${scoped.brand(1)}/designs`)).status).toBe(404)
    expect((await ask(scoped.accessToken, 'GET', `${scoped.brand(0)}/designs`)).status).toBe(200)
    expect(
      BrandSummary.array()
        .parse((await ask(scoped.accessToken, 'GET', `/workspaces/${scoped.workspace.id}/brands`)).json)
        .map((b) => b.name),
    ).toEqual(['First'])

    const limitedAll = await agent({ limited: true })
    expect((await ask(limitedAll.accessToken, 'GET', `${limitedAll.brand(1)}/designs`)).status).toBe(404)
    expect((await ask(limitedAll.accessToken, 'GET', `${limitedAll.brand(0)}/designs`)).status).toBe(200)

    const disjoint = await agent({ limited: true, brands: [1] })
    expect((await ask(disjoint.accessToken, 'GET', `${disjoint.brand(1)}/designs`)).status).toBe(404)
    expect((await ask(disjoint.accessToken, 'GET', `${disjoint.brand(0)}/designs`)).status).toBe(404)
  })

  it('enforces view-only writes:false refusals and signs sync tokens with role cap and sanitized agent name', async () => {
    const viewer = await agent({ role: 'owner', writes: false })
    expect((await ask(viewer.accessToken, 'POST', `${viewer.brand(0)}/designs`, { name: 'No' })).status).toBe(403)
    expect(
      (await ask(viewer.accessToken, 'POST', `${viewer.brand(0)}/assets/from-url`, { url: 'https://a.test/a.png' }))
        .status,
    ).toBe(403)
    expect(
      (
        await ask(viewer.accessToken, 'POST', `${viewer.brand(0)}/assets/from-bundle`, {
          sha256: '0'.repeat(64),
          name: 'X',
        })
      ).status,
    ).toBe(403)
    const viewerDesign = await designOf(viewer)
    const viewerSync = await ask(viewer.accessToken, 'POST', `${viewer.brand(0)}/designs/${viewerDesign}/sync-token`)
    expect(verifySyncToken(syncSecret, SyncToken.parse(viewerSync.json).token, viewerDesign)).toMatchObject({
      ok: true,
      payload: { role: 'reviewer', userId: viewer.person.id },
    })

    const writer = await agent({ role: 'owner', writes: true })
    const design = await designOf(writer)
    const path = `${writer.brand(0)}/designs/${design}/sync-token`
    const check = async (body: unknown, expected: Record<string, unknown>) => {
      const signed = SyncToken.parse((await ask(writer.accessToken, 'POST', path, body)).json)
      expect(verifySyncToken(syncSecret, signed.token, design)).toMatchObject({ ok: true, payload: expected })
    }
    await check(
      { agent: 'Claude Code (agent)' },
      { role: 'editor', agent: 'Claude Code (agent)', name: writer.person.name },
    )
    await check(undefined, { agent: 'AI agent' })
    await check({ agent: ' \u0000\n' }, { agent: 'AI agent' })
    await check({ agent: 'Cla\u001bu‮de' }, { agent: 'Claude' })
    await check({ agent: 'a'.repeat(1000) }, { agent: 'a'.repeat(64) })
  })
})
