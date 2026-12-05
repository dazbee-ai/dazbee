// The project routes and their 1-board-per-project lifecycle, against Postgres.
import { describe, expect, it } from 'vitest'

import { BoardSummary, DesignSummary, OpenedBoard, ProjectSummary } from '@dazbee/schema'

import { brand, call, otherBrand } from '../test-api.ts'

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

    // Opening the project's single Board lazily creates it once, and subsequent calls return the same Board.
    const board1 = OpenedBoard.parse((await call('a', 'GET', `/brands/${brand.id}/projects/${project.id}/board`)).json)
    const board2 = OpenedBoard.parse((await call('a', 'GET', `/brands/${brand.id}/projects/${project.id}/board`)).json)
    expect(board1.id).toBe(board2.id)
    expect(board1.projectId).toBe(project.id)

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
})
