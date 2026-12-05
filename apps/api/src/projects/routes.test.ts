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

describe('projects', () => {
  it('creates, lists, updates and deletes a project scoped to its brand', async () => {
    const created = await call('a', 'POST', `/brands/${brand.id}/projects`, {
      name: '  Q3 Hydrate  ',
      brief: 'Launch clinical serum campaign',
    })
    expect(created.status).toBe(201)
    const project = ProjectSummary.parse(created.json)
    expect(project.name).toBe('Q3 Hydrate')
    expect(project.brief).toBe('Launch clinical serum campaign')
    expect(project.boardId).toBeNull()
    expect(project.designCount).toBe(0)

    const listed = ProjectSummary.array().parse((await call('a', 'GET', `/brands/${brand.id}/projects`)).json)
    expect(listed.some((p) => p.id === project.id)).toBe(true)

    // Another workspace's brand cannot see or touch this project.
    expect((await call('a', 'GET', `/brands/${otherBrand.id}/projects/${project.id}`)).status).toBe(404)

    // Reviewers may read but not mutate.
    expect((await call('r', 'GET', `/brands/${brand.id}/projects/${project.id}`)).status).toBe(200)
    expect((await call('r', 'PATCH', `/brands/${brand.id}/projects/${project.id}`, { name: 'Nope' })).status).toBe(403)

    // Invalid attachment asset ids outside this brand are refused with 400.
    expect(
      (
        await call('a', 'PATCH', `/brands/${brand.id}/projects/${project.id}`, {
          attachmentAssetIds: ['missing-asset-id'],
        })
      ).status,
    ).toBe(400)

    const updated = await call('a', 'PATCH', `/brands/${brand.id}/projects/${project.id}`, {
      brief: 'Updated brief',
    })
    expect(updated.status).toBe(200)
    expect(ProjectSummary.parse(updated.json).brief).toBe('Updated brief')

    // Reviewers get 404 when no Board exists yet instead of triggering a lazy Board insert.
    expect((await call('r', 'GET', `/brands/${brand.id}/projects/${project.id}/board`)).status).toBe(404)

    // Opening the project's single Board as a writer lazily creates it once, and subsequent calls return the same Board.
    const board1 = OpenedBoard.parse((await call('a', 'GET', `/brands/${brand.id}/projects/${project.id}/board`)).json)
    const board2 = OpenedBoard.parse((await call('a', 'GET', `/brands/${brand.id}/projects/${project.id}/board`)).json)
    expect(board1.id).toBe(board2.id)
    expect(board1.projectId).toBe(project.id)
    // Once created, Reviewers can open the existing Board.
    expect((await call('r', 'GET', `/brands/${brand.id}/projects/${project.id}/board`)).status).toBe(200)

    // Populating a ready Take on the project's Board surfaces its asset in ProjectSummary.previewAssetIds.
    await call('a', 'PATCH', `/brands/${brand.id}/boards/${board1.id}`, {
      content: {
        sections: {},
        takes: {
          t_prev: {
            name: 'Preview',
            x: 0,
            y: 0,
            width: 1080,
            height: 1080,
            order: 'a0',
            state: 'ready',
            assetId: 'asset_proj_preview',
            versions: [],
          },
        },
        refs: {},
        notes: {},
        connectors: {},
        comments: {},
      },
    })

    // Creating a design inside the project updates the project's designCount and boardId summary.
    const design = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Hero Ad', projectId: project.id })).json,
    )
    expect(design.projectId).toBe(project.id)

    const reloaded = ProjectSummary.parse((await call('a', 'GET', `/brands/${brand.id}/projects/${project.id}`)).json)
    expect(reloaded.boardId).toBe(board1.id)
    expect(reloaded.designCount).toBe(1)
    expect(reloaded.previewAssetIds).toEqual(['asset_proj_preview'])

    // Archiving hides the project from the default active list, surfaces it under ?archived=true and ?archived=all, and keeps direct GET working.
    const archived = ProjectSummary.parse(
      (await call('a', 'PATCH', `/brands/${brand.id}/projects/${project.id}`, { archived: true })).json,
    )
    expect(archived.archivedAt).not.toBeNull()
    const activeList = ProjectSummary.array().parse((await call('a', 'GET', `/brands/${brand.id}/projects`)).json)
    expect(activeList.some((p) => p.id === project.id)).toBe(false)
    const archivedList = ProjectSummary.array().parse(
      (await call('a', 'GET', `/brands/${brand.id}/projects?archived=true`)).json,
    )
    expect(archivedList.some((p) => p.id === project.id)).toBe(true)
    const allList = ProjectSummary.array().parse(
      (await call('a', 'GET', `/brands/${brand.id}/projects?archived=all`)).json,
    )
    expect(allList.some((p) => p.id === project.id)).toBe(true)
    expect((await call('a', 'GET', `/brands/${brand.id}/projects/${project.id}`)).status).toBe(200)

    const unarchived = ProjectSummary.parse(
      (await call('a', 'PATCH', `/brands/${brand.id}/projects/${project.id}`, { archived: false })).json,
    )
    expect(unarchived.archivedAt).toBeNull()

    // Deleting the project leaves the board and design intact as loose drafts (`projectId: null`).
    expect((await call('a', 'DELETE', `/brands/${brand.id}/projects/${project.id}`)).status).toBe(204)
    expect((await call('a', 'GET', `/brands/${brand.id}/projects/${project.id}`)).status).toBe(404)
    const detachedBoard = BoardSummary.parse((await call('a', 'GET', `/brands/${brand.id}/boards/${board1.id}`)).json)
    expect(detachedBoard.projectId).toBeNull()
    const detachedDesign = DesignSummary.parse(
      (await call('a', 'GET', `/brands/${brand.id}/designs/${design.id}`)).json,
    )
    expect(detachedDesign.projectId).toBeNull()

    // Clean up.
    await call('a', 'DELETE', `/brands/${brand.id}/boards/${board1.id}`)
    await call('a', 'DELETE', `/brands/${brand.id}/designs/${design.id}`)
  })

  it('serves member-facing workspace usage percentage and persists user notification preferences', async () => {
    const usage = WorkspaceUsage.parse((await call('r', 'GET', '/usage')).json)
    expect(usage.percentUsed).toBeGreaterThanOrEqual(0)
    expect(usage.percentUsed).toBeLessThanOrEqual(100)

    const initialPrefs = NotificationPreferences.parse((await requestOf(app, 'a', 'GET', '/me/preferences')).json)
    expect(initialPrefs).toEqual({ aiDone: true, comments: true, invites: true })

    const updatedPrefs = NotificationPreferences.parse(
      (await requestOf(app, 'a', 'PATCH', '/me/preferences', { comments: false })).json,
    )
    expect(updatedPrefs).toEqual({ aiDone: true, comments: false, invites: true })

    const reloadedPrefs = NotificationPreferences.parse((await requestOf(app, 'a', 'GET', '/me/preferences')).json)
    expect(reloadedPrefs).toEqual({ aiDone: true, comments: false, invites: true })
    expect((await requestOf(app, 'a', 'PATCH', '/me/preferences', {})).status).toBe(400)

    // Restore defaults so other tests see clean state.
    await requestOf(app, 'a', 'PATCH', '/me/preferences', { comments: true })
  })
})
