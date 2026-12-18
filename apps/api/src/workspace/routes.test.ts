// Consolidated workspace, brand, design, sync-token, project, usage/preferences, and search route tests against Postgres.
import { randomUUID } from 'node:crypto'

import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { appendRows, designs, loadDesignRows } from '@dazbee/db'
import {
  ApiError,
  BoardSummary,
  BrandSummary,
  designRecords,
  DesignSummary,
  NotificationPreferences,
  OpenedBoard,
  OpenedDesign,
  parseDesign,
  ProjectSummary,
  SCHEMA_VERSION,
  SearchResults,
  SyncToken,
  WorkspaceSummary,
  WorkspaceUsage,
} from '@dazbee/schema'
import { verifySyncToken } from '@dazbee/sync-token'

import {
  addPerson,
  app,
  authorization,
  brand,
  call,
  db,
  other,
  otherBrand,
  personA,
  requestOf,
  run,
  SHORT_ID,
  sibling,
  syncSecret,
  workspace,
  workspacePath,
} from '../test-api.ts'
import { storedDesign } from './designs.ts'
import { appendAccepted, appendEntry, savedState, storeDesign } from './test-journal.ts'

describe('workspace and brands', () => {
  it('isolates workspaces and brands per member and enforces Owner/Admin rename permissions', async () => {
    const inA = { as: 'both', workspace: workspace.id }
    const inB = { as: 'both', workspace: other.id }
    expect(WorkspaceSummary.parse((await call(inA, 'GET', '')).json)).toEqual(workspace)
    expect(WorkspaceSummary.parse((await call(inB, 'GET', '')).json)).toEqual(other)
    expect((await call(inA, 'GET', `/brands/${otherBrand.id}/designs`)).status).toBe(404)
    expect(await call({ as: 'a', workspace: other.id }, 'GET', '/brands')).toEqual({
      status: 404,
      json: { error: 'No such workspace' },
    })

    // Rename validation & role enforcement
    expect((await call('editor', 'PATCH', '', { name: 'Mine' })).status).toBe(403)
    expect((await call('b', 'PATCH', '', { name: '   ' })).status).toBe(400)
    expect((await call('b', 'PATCH', '', {})).status).toBe(400)
    try {
      expect((await call('admin', 'PATCH', '', { name: '  Agency A2 ' })).json).toEqual({
        ...workspace,
        name: 'Agency A2',
      })
    } finally {
      await call('a', 'PATCH', '', { name: workspace.name })
    }

    const created = await call('a', 'POST', '/brands', { name: 'New brand' })
    expect(created.status).toBe(201)
    expect(BrandSummary.parse(created.json).id).toMatch(SHORT_ID)
    expect(
      BrandSummary.array()
        .parse((await call('b', 'GET', '/brands')).json)
        .map((c) => c.id),
    ).toEqual([otherBrand.id])
  })

  it('refuses unauthenticated requests (401) and cross-workspace/unknown brands (404) across brand routes', async () => {
    for (const [method, path] of [
      ['GET', ''],
      ['PATCH', ''],
      ['GET', '/brands'],
      ['POST', `/brands/${brand.id}/designs`],
    ] as const) {
      expect(await call(null, method, path, method === 'GET' ? undefined : { name: 'x' })).toEqual({
        status: 401,
        json: { error: 'Sign in first' },
      })
    }

    const theirs = DesignSummary.parse(
      (await call('b', 'POST', `/brands/${otherBrand.id}/designs`, { name: 'Theirs' })).json,
    )
    for (const brandId of [otherBrand.id, `no-such-brand-${run}`]) {
      for (const [method, path] of [
        ['GET', 'designs'],
        ['POST', 'designs'],
        ['GET', `designs/${theirs.id}`],
        ['PATCH', `designs/${theirs.id}`],
        ['DELETE', `designs/${theirs.id}`],
        ['POST', `designs/${theirs.id}/sync-token`],
        ['GET', 'assets'],
        ['POST', 'assets/uploads'],
        ['GET', 'templates'],
        ['GET', 'kit'],
        ['PUT', 'kit'],
        ['GET', 'fonts'],
      ] as const) {
        expect(await call('a', method, `/brands/${brandId}/${path}`, method === 'GET' ? undefined : {})).toEqual({
          status: 404,
          json: { error: 'No such brand' },
        })
      }
    }
  })
})

describe('designs and sync tokens', () => {
  it('creates blank and custom designs, supports legacy UUID ids, lists newest first, and rejects invalid input', async () => {
    const created = await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Spring sale' })
    expect(created.status).toBe(201)
    const design = DesignSummary.parse(created.json)
    expect(design.id).toMatch(SHORT_ID)
    expect(await call('a', 'GET', `/brands/${brand.id}/designs/${design.id}`)).toEqual({
      status: 200,
      json: OpenedDesign.parse({ ...design, member: { userId: personA.id, workspaceId: workspace.id } }),
    })
    expect((await call('a', 'GET', `/brands/${sibling.id}/designs/${design.id}`)).status).toBe(404)

    const rows = await loadDesignRows(db, design.id)
    expect(rows).toMatchObject({ saved: { entry: 0, seq: 0 }, journal: [], lastEntry: 0 })

    // Legacy UUID design still opens, signs sync tokens, and duplicates to short id
    const uuid = randomUUID()
    const parsed = parseDesign({
      meta: { designId: uuid, name: 'Older' },
      pages: { p1: { name: 'P1', order: 'a0' } },
      frames: {},
      nodes: {},
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    await db
      .insert(designs)
      .values({ id: uuid, workspaceId: workspace.id, brandId: brand.id, name: 'Older', schemaVersion: SCHEMA_VERSION })
    await storeDesign(db, uuid, parsed.design)
    expect((await call('a', 'GET', `/brands/${brand.id}/designs/${uuid}`)).status).toBe(200)
    expect(
      DesignSummary.parse((await call('a', 'POST', `/brands/${brand.id}/designs/${uuid}/duplicate`, {})).json).id,
    ).toMatch(SHORT_ID)

    // Validation refusals
    expect((await call('a', 'POST', `/brands/${brand.id}/designs`, { name: '  ' })).status).toBe(400)
    expect(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Bad', content: { meta: {} } })).status,
    ).toBe(400)
    const notJson = await app.request(`${workspacePath('a')}/brands/${brand.id}/designs`, {
      method: 'POST',
      headers: authorization('a'),
      body: '{',
    })
    expect(notJson.status).toBe(400)
  })

  it('renames, duplicates (folding journal up to bad entry), and deletes designs safely', async () => {
    const design = DesignSummary.parse((await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Draft' })).json)
    expect(
      DesignSummary.parse(
        (await call('a', 'PATCH', `/brands/${brand.id}/designs/${design.id}`, { name: '  Launch ' })).json,
      ).name,
    ).toBe('Launch')
    expect((await call('b', 'PATCH', `/brands/${brand.id}/designs/${design.id}`, { name: 'No' })).status).toBe(404)

    await appendAccepted(db, design.id, [
      { op: 'create', part: 'page', id: 'p2', record: { name: 'Page 2', order: 'a1' } },
    ])
    await appendEntry(db, design.id, ({ entry, seq }) => ({
      entry,
      kind: 'accepted',
      member: { userId: 'test-writer', workspaceId: 'test-workspace' },
      changeSet: { seq: seq + 5, author: 1, changeSetId: 9, changes: [] },
      bytes: 10,
    }))

    const copy = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/designs/${design.id}/duplicate`, {})).json,
    )
    expect(copy.name).toBe('Launch copy')
    const original = await storedDesign(db, design.id)
    if (!original) throw new Error('no original')
    expect(Object.keys(original.pages)).toEqual(['p1', 'p2'])
    expect(await savedState(db, copy.id)).toEqual({
      ...designRecords(original),
      meta: { ...original.meta, designId: copy.id, name: 'Launch copy' },
    })

    // Delete cascades and blocks sync writes
    expect((await call('b', 'DELETE', `/brands/${brand.id}/designs/${design.id}`)).status).toBe(404)
    expect((await call('a', 'DELETE', `/brands/${brand.id}/designs/${design.id}`)).status).toBe(204)
    expect(await appendRows(db, design.id, [], 0)).toBe('gone')
    expect((await call('a', 'GET', `/brands/${brand.id}/designs/${copy.id}`)).status).toBe(200)
  })

  it('signs design-scoped sync tokens with role, schemaVersion, and name; blocks agent spoofing and outsiders', async () => {
    const design = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Tokened' })).json,
    )
    await db
      .update(designs)
      .set({ schemaVersion: SCHEMA_VERSION + 1 })
      .where(eq(designs.id, design.id))
    const path = `/brands/${brand.id}/designs/${design.id}/sync-token`

    const ownerTok = SyncToken.parse((await call('a', 'POST', path)).json)
    expect(verifySyncToken(syncSecret, ownerTok.token, design.id)).toMatchObject({
      ok: true,
      payload: { designId: design.id, role: 'owner', name: 'Ann Archer', schemaVersion: SCHEMA_VERSION + 1 },
    })
    expect(verifySyncToken(syncSecret, ownerTok.token, 'other-design')).toEqual({
      ok: false,
      reason: 'token for another design',
    })

    const revTok = SyncToken.parse((await call('r', 'POST', path)).json)
    expect(verifySyncToken(syncSecret, revTok.token, design.id)).toMatchObject({
      ok: true,
      payload: { role: 'reviewer', name: '' },
    })

    // Person cannot spoof an agent name; outsiders & unauthenticated rejected
    expect(ApiError.parse((await call('a', 'POST', path, { agent: 'Claude (agent)' })).json).error).toContain('agent')
    expect((await call(null, 'POST', path)).status).toBe(401)
    expect((await call('b', 'POST', path)).status).toBe(404)
    expect((await call('a', 'POST', `/brands/${sibling.id}/designs/${design.id}/sync-token`)).status).toBe(404)
  })
})

describe('projects, usage, preferences, and search', () => {
  const bCall = (as: 'a' | 'r', method: string, path: string, body?: unknown) =>
    call(as, method, `/brands/${brand.id}${path}`, body)

  it('manages project lifecycle, lazy board, archiving, non-destructive delete, usage, and /me/preferences', async () => {
    const created = await bCall('a', 'POST', '/projects', { name: '  Q3 Hydrate  ', brief: 'Clinical serum' })
    expect(created.status).toBe(201)
    const project = ProjectSummary.parse(created.json)
    expect((await call('a', 'GET', `/brands/${otherBrand.id}/projects/${project.id}`)).status).toBe(404)
    expect((await bCall('r', 'PATCH', `/projects/${project.id}`, { name: 'Nope' })).status).toBe(403)
    expect((await bCall('a', 'PATCH', `/projects/${project.id}`, { attachmentAssetIds: ['missing'] })).status).toBe(400)

    expect((await bCall('r', 'GET', `/projects/${project.id}/board`)).status).toBe(404)
    const board1 = OpenedBoard.parse((await bCall('a', 'GET', `/projects/${project.id}/board`)).json)
    expect(OpenedBoard.parse((await bCall('a', 'GET', `/projects/${project.id}/board`)).json).id).toBe(board1.id)
    expect((await bCall('r', 'GET', `/projects/${project.id}/board`)).status).toBe(200)

    const design = DesignSummary.parse(
      (await bCall('a', 'POST', '/designs', { name: 'Hero Ad', projectId: project.id })).json,
    )
    expect(ProjectSummary.parse((await bCall('a', 'GET', `/projects/${project.id}`)).json)).toMatchObject({
      boardId: board1.id,
      designCount: 1,
    })

    expect(
      ProjectSummary.parse((await bCall('a', 'PATCH', `/projects/${project.id}`, { archived: true })).json).archivedAt,
    ).not.toBeNull()
    expect((await bCall('a', 'DELETE', `/projects/${project.id}`)).status).toBe(204)
    expect(BoardSummary.parse((await bCall('a', 'GET', `/boards/${board1.id}`)).json).projectId).toBeNull()
    expect(DesignSummary.parse((await bCall('a', 'GET', `/designs/${design.id}`)).json).projectId).toBeNull()

    const usage = WorkspaceUsage.parse((await call('r', 'GET', '/usage')).json)
    expect(usage.percentUsed).toBeGreaterThanOrEqual(0)
    expect(
      NotificationPreferences.parse((await requestOf(app, 'a', 'PATCH', '/me/preferences', { comments: false })).json)
        .comments,
    ).toBe(false)
    expect((await requestOf(app, 'a', 'PATCH', '/me/preferences', {})).status).toBe(400)
    await requestOf(app, 'a', 'PATCH', '/me/preferences', { comments: true })
  })

  it('searches across brands with workspace/brand-limit isolation and literal wildcard escaping', async () => {
    const yuzuBrand = BrandSummary.parse((await call('a', 'POST', '/brands', { name: 'Yuzu Botanicals' })).json)
    const yuzuProj = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: 'Yuzu summer' })).json,
    )
    const yuzuDesign = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Picnic yuzu', projectId: yuzuProj.id })).json,
    )
    const siblingDesign = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${sibling.id}/designs`, { name: 'Yuzu sibling' })).json,
    )
    await call('b', 'POST', `/brands/${otherBrand.id}/designs`, { name: 'Yuzu secret B' })

    const every = SearchResults.parse((await call('a', 'GET', '/search?q=YUZU')).json)
    expect(every.designs.map((d) => d.id)).toEqual(expect.arrayContaining([yuzuDesign.id, siblingDesign.id]))
    expect(every.designs.some((d) => d.name.includes('secret B'))).toBe(false)
    expect(every.brands.map((b) => b.id)).toEqual([yuzuBrand.id])

    const limited = await addPerson([[workspace.id, 'editor', [brand.id]]])
    const limEvery = SearchResults.parse((await call(limited.as, 'GET', '/search?q=yuzu')).json)
    expect(limEvery.designs.every((d) => d.brandId === brand.id)).toBe(true)
    expect((await call(limited.as, 'GET', `/search?q=yuzu&brandId=${sibling.id}`)).status).toBe(404)

    expect(SearchResults.parse((await call('a', 'GET', '/search?q=%25')).json)).toEqual({
      designs: [],
      projects: [],
      brands: [],
    })
    expect((await call('a', 'GET', '/search?q=   ')).status).toBe(400)
    expect((await call(null, 'GET', '/search?q=yuzu')).status).toBe(401)
  })
})
