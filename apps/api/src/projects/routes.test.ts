// The project routes and their 1-board-per-project lifecycle, against Postgres.
import { describe, expect, it } from 'vitest'

import {
  BoardSummary,
  DesignSummary,
  NotificationPreferences,
  OpenedBoard,
  ProjectSummary,
  WorkspaceUsage,
} from '@dazbee/schema'

import { app, brand, call, otherBrand, requestOf } from '../test-api.ts'

const bCall = (as: 'a' | 'r', method: string, path: string, body?: unknown) =>
  call(as, method, `/brands/${brand.id}${path}`, body)

describe('projects', () => {
  it('manages project lifecycle, auth/brand scoping, lazy single board, archiving, and non-destructive delete', async () => {
    const created = await bCall('a', 'POST', '/projects', {
      name: '  Q3 Hydrate  ',
      brief: 'Launch clinical serum campaign',
    })
    expect(created.status).toBe(201)
    const project = ProjectSummary.parse(created.json)
    expect(project).toMatchObject({
      name: 'Q3 Hydrate',
      brief: 'Launch clinical serum campaign',
      boardId: null,
      designCount: 0,
    })
    expect(
      ProjectSummary.array()
        .parse((await bCall('a', 'GET', '/projects')).json)
        .some((p) => p.id === project.id),
    ).toBe(true)

    // Cross-workspace isolation, reviewer read-only guard, and invalid attachment refusal
    expect((await call('a', 'GET', `/brands/${otherBrand.id}/projects/${project.id}`)).status).toBe(404)
    expect((await bCall('r', 'GET', `/projects/${project.id}`)).status).toBe(200)
    expect((await bCall('r', 'PATCH', `/projects/${project.id}`, { name: 'Nope' })).status).toBe(403)
    expect(
      (await bCall('a', 'PATCH', `/projects/${project.id}`, { attachmentAssetIds: ['missing-asset-id'] })).status,
    ).toBe(400)
    expect(
      ProjectSummary.parse((await bCall('a', 'PATCH', `/projects/${project.id}`, { brief: 'Updated brief' })).json)
        .brief,
    ).toBe('Updated brief')

    // Lazy 1-board creation: reviewer 404 before creation, idempotent for editor, readable by reviewer after
    expect((await bCall('r', 'GET', `/projects/${project.id}/board`)).status).toBe(404)
    const board1 = OpenedBoard.parse((await bCall('a', 'GET', `/projects/${project.id}/board`)).json)
    expect(OpenedBoard.parse((await bCall('a', 'GET', `/projects/${project.id}/board`)).json).id).toBe(board1.id)
    expect(board1.projectId).toBe(project.id)
    expect((await bCall('r', 'GET', `/projects/${project.id}/board`)).status).toBe(200)

    // Preview assets and designCount roll up into ProjectSummary
    await bCall('a', 'PATCH', `/boards/${board1.id}`, {
      content: {
        sections: {},
        pictures: {
          t_prev: { name: 'P', x: 0, y: 0, width: 1080, height: 1080, order: 'a0', assetId: 'asset_proj_preview' },
        },
        notes: {},
        connectors: {},
        comments: {},
      },
    })
    const design = DesignSummary.parse(
      (await bCall('a', 'POST', '/designs', { name: 'Hero Ad', projectId: project.id })).json,
    )
    expect(ProjectSummary.parse((await bCall('a', 'GET', `/projects/${project.id}`)).json)).toMatchObject({
      boardId: board1.id,
      designCount: 1,
      previewAssetIds: ['asset_proj_preview'],
    })

    // Archive filters & unarchive
    expect(
      ProjectSummary.parse((await bCall('a', 'PATCH', `/projects/${project.id}`, { archived: true })).json).archivedAt,
    ).not.toBeNull()
    const hasIn = async (q = '') =>
      ProjectSummary.array()
        .parse((await bCall('a', 'GET', `/projects${q}`)).json)
        .some((p) => p.id === project.id)
    expect([await hasIn(), await hasIn('?archived=true'), await hasIn('?archived=all')]).toEqual([false, true, true])
    expect((await bCall('a', 'GET', `/projects/${project.id}`)).status).toBe(200)
    expect(
      ProjectSummary.parse((await bCall('a', 'PATCH', `/projects/${project.id}`, { archived: false })).json).archivedAt,
    ).toBeNull()

    // Deleting detaches board & design as loose drafts
    expect((await bCall('a', 'DELETE', `/projects/${project.id}`)).status).toBe(204)
    expect((await bCall('a', 'GET', `/projects/${project.id}`)).status).toBe(404)
    expect(BoardSummary.parse((await bCall('a', 'GET', `/boards/${board1.id}`)).json).projectId).toBeNull()
    expect(DesignSummary.parse((await bCall('a', 'GET', `/designs/${design.id}`)).json).projectId).toBeNull()
    await bCall('a', 'DELETE', `/boards/${board1.id}`)
    await bCall('a', 'DELETE', `/designs/${design.id}`)
  })

  it('serves workspace usage percentage and persists user notification preferences', async () => {
    const usage = WorkspaceUsage.parse((await call('r', 'GET', '/usage')).json)
    expect(usage.percentUsed).toBeGreaterThanOrEqual(0)
    expect(usage.percentUsed).toBeLessThanOrEqual(100)

    expect(NotificationPreferences.parse((await requestOf(app, 'a', 'GET', '/me/preferences')).json)).toEqual({
      aiDone: true,
      comments: true,
      invites: true,
    })
    expect(
      NotificationPreferences.parse((await requestOf(app, 'a', 'PATCH', '/me/preferences', { comments: false })).json)
        .comments,
    ).toBe(false)
    expect(NotificationPreferences.parse((await requestOf(app, 'a', 'GET', '/me/preferences')).json).comments).toBe(
      false,
    )
    expect((await requestOf(app, 'a', 'PATCH', '/me/preferences', {})).status).toBe(400)
    await requestOf(app, 'a', 'PATCH', '/me/preferences', { comments: true })
  })
})
