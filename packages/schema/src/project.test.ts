import { describe, expect, it } from 'vitest'

import { CreateProject, ProjectSummary, UpdateProject } from './project.ts'

describe('ProjectSummary', () => {
  it('parses a project with or without a board', () => {
    const parsed = ProjectSummary.parse({
      id: 'proj_1',
      brandId: 'brand_1',
      name: 'Q3 Hydrate',
      brief: 'Launch campaign',
      attachmentAssetIds: ['asset_1'],
      boardId: null,
      designCount: 2,
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    })
    expect(parsed.boardId).toBeNull()
    expect(parsed.designCount).toBe(2)
    expect(parsed.archivedAt).toBeNull()
  })
})

describe('CreateProject', () => {
  it('trims the name and defaults brief and attachments', () => {
    expect(CreateProject.parse({ name: '  Summer Drop  ' })).toEqual({
      name: 'Summer Drop',
      brief: '',
      attachmentAssetIds: [],
    })
  })

  it('rejects a blank name', () => {
    expect(CreateProject.safeParse({ name: '   ' }).success).toBe(false)
  })
})

describe('UpdateProject', () => {
  it('requires at least one field and accepts archived toggle', () => {
    expect(UpdateProject.safeParse({}).success).toBe(false)
    expect(UpdateProject.safeParse({ brief: 'Updated' }).success).toBe(true)
    expect(UpdateProject.safeParse({ archived: true }).success).toBe(true)
  })
})
