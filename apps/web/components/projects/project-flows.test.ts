import { describe, expect, it } from 'vitest'

import type { ProjectSummary } from '@dazbee/schema'

import { en } from '@/lib/i18n/en.ts'

import {
  askNewProject,
  projectMetaLine,
  projectsEmpty,
  uploadEach,
  visibleProjects,
  withoutNewProject,
} from './project-flows.ts'

const project = (id: string, name: string, day: number, extra: Partial<ProjectSummary> = {}): ProjectSummary => ({
  id,
  brandId: 'brand_1',
  name,
  brief: '',
  attachmentAssetIds: [],
  boardId: null,
  designCount: 0,
  previewAssetIds: [],
  archivedAt: null,
  createdAt: `2026-12-0${day}T10:00:00.000Z`,
  updatedAt: `2026-12-0${day}T10:00:00.000Z`,
  ...extra,
})

const file = (name: string) => new File(['x'], name, { type: 'image/png' })

describe('askNewProject & withoutNewProject', () => {
  it('opens the dialog once for editors when ?new=1 arrives, ignores viewers, and strips only new=1 from URLs', () => {
    expect(askNewProject({ asked: false, open: false }, true, true)).toEqual({ asked: true, open: true })
    expect(askNewProject({ asked: false, open: false }, true, false)).toEqual({ asked: true, open: false })
    const closed = { asked: true, open: false }
    expect(askNewProject(closed, true, true)).toBe(closed)
    expect(askNewProject({ asked: true, open: true }, false, true)).toEqual({ asked: false, open: true })

    expect(withoutNewProject('?new=1')).toBe('')
    expect(withoutNewProject('?tab=x&new=1&q=a')).toBe('?tab=x&q=a')
    expect(withoutNewProject('')).toBe('')
  })
})

describe('visibleProjects', () => {
  it('switches active/archived lists, matches query in name or brief, and sorts by recency or name', () => {
    const lists = {
      active: [project('a', 'Beta', 1, { brief: 'pear drink' }), project('b', 'Alpha', 3), project('c', 'Gamma', 2)],
      archived: [project('z', 'Archived', 5, { archivedAt: '2026-12-05T10:00:00.000Z' })],
    }
    expect(visibleProjects(lists, 'active', '', 'recent', 'en').map((p) => p.id)).toEqual(['b', 'c', 'a'])
    expect(visibleProjects(lists, 'active', '', 'name', 'en').map((p) => p.id)).toEqual(['b', 'a', 'c'])
    expect(visibleProjects(lists, 'active', ' PEAR ', 'recent', 'en').map((p) => p.id)).toEqual(['a'])
    expect(visibleProjects(lists, 'archived', '', 'recent', 'en').map((p) => p.id)).toEqual(['z'])
  })
})

describe('uploadEach, projectMetaLine & projectsEmpty', () => {
  it('skips failed uploads while respecting remaining slots, formats metadata, and picks the right empty state', async () => {
    const told: string[] = []
    const upload = (f: File) =>
      f.name === 'bad.png' ? Promise.reject(new Error('no')) : Promise.resolve({ id: f.name })
    expect(
      await uploadEach([file('a.png'), file('bad.png'), file('c.png')], 10, upload, (id) => told.push(id)),
    ).toEqual({
      added: ['a.png', 'c.png'],
      failed: true,
    })
    expect(told).toEqual(['a.png', 'c.png'])
    expect(await uploadEach([file('a.png'), file('b.png')], 1, (f) => Promise.resolve({ id: f.name }))).toEqual({
      added: ['a.png'],
      failed: false,
    })

    expect(projectMetaLine('en', en, { boardId: 'board_1', attachmentAssetIds: ['a', 'b', 'c'] }, 24)).toBe(
      '24 designs · 1 board · 3 references',
    )
    expect(projectsEmpty('active', { active: 0, archived: 2 }, false, true)).toBe('allArchived')
    expect(projectsEmpty('active', { active: 0, archived: 0 }, false, true)).toBe('first')
    expect(projectsEmpty('active', { active: 0, archived: 0 }, false, false)).toBe('active')
    expect(projectsEmpty('active', { active: 0, archived: 2 }, true, true)).toBe('search')
    expect(projectsEmpty('archived', { active: 3, archived: 0 }, false, true)).toBe('archived')
  })
})
