import { describe, expect, it } from 'vitest'

import { CreateProject, UpdateProject } from './project.ts'

describe('CreateProject', () => {
  it('trims the name, defaults brief and attachments, and rejects blank names', () => {
    expect(CreateProject.parse({ name: '  Summer Drop  ' })).toEqual({
      name: 'Summer Drop',
      brief: '',
      attachmentAssetIds: [],
    })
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
