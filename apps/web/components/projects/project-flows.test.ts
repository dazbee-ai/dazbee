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

describe('askNewProject', () => {
  it('opens the dialog when ?new=1 arrives on a page already open', () => {
    const shut = { asked: false, open: false }
    expect(askNewProject(shut, true, true)).toEqual({ asked: true, open: true })
  })

  it('leaves the dialog shut for someone who may not make projects', () => {
    expect(askNewProject({ asked: false, open: false }, true, false)).toEqual({ asked: true, open: false })
  })

  it('changes nothing while ?new=1 stays as it was, so a closed dialog stays closed', () => {
    const closed = { asked: true, open: false }
    expect(askNewProject(closed, true, true)).toBe(closed)
  })

  it('notes ?new=1 leaving without closing a dialog the person opened', () => {
    expect(askNewProject({ asked: true, open: true }, false, true)).toEqual({ asked: false, open: true })
  })
})

describe('withoutNewProject', () => {
  it('drops ?new=1 and keeps every other parameter', () => {
    expect(withoutNewProject('?new=1')).toBe('')
    expect(withoutNewProject('?tab=x&new=1&q=a')).toBe('?tab=x&q=a')
    expect(withoutNewProject('')).toBe('')
  })
})

describe('visibleProjects', () => {
  it('reads each tab from the lists it is given, so a project archived on refresh moves tabs', () => {
    const summer = project('p1', 'Summer', 1)
    const before = { active: [summer], archived: [] }
    const after = { active: [], archived: [{ ...summer, archivedAt: '2026-12-05T10:00:00.000Z' }] }
    expect(visibleProjects(before, 'active', '', 'recent', 'en').map((p) => p.id)).toEqual(['p1'])
    expect(visibleProjects(after, 'active', '', 'recent', 'en')).toEqual([])
    expect(visibleProjects(after, 'archived', '', 'recent', 'en').map((p) => p.id)).toEqual(['p1'])
  })

  it('matches the query in a name or a brief, and sorts by latest change or by name', () => {
    const lists = {
      active: [project('a', 'Beta', 1, { brief: 'pear drink' }), project('b', 'Alpha', 3), project('c', 'Gamma', 2)],
      archived: [],
    }
    expect(visibleProjects(lists, 'active', '', 'recent', 'en').map((p) => p.id)).toEqual(['b', 'c', 'a'])
    expect(visibleProjects(lists, 'active', '', 'name', 'en').map((p) => p.id)).toEqual(['b', 'a', 'c'])
    expect(visibleProjects(lists, 'active', ' PEAR ', 'recent', 'en').map((p) => p.id)).toEqual(['a'])
  })
})

describe('uploadEach', () => {
  it('skips a picture that fails, still uploads the rest, and says one failed', async () => {
    const told: string[] = []
    const upload = (f: File) =>
      f.name === 'bad.png' ? Promise.reject(new Error('no')) : Promise.resolve({ id: f.name })
    const result = await uploadEach([file('a.png'), file('b.png'), file('bad.png'), file('c.png')], 10, upload, (id) =>
      told.push(id),
    )
    expect(result).toEqual({ added: ['a.png', 'b.png', 'c.png'], failed: true })
    expect(told).toEqual(['a.png', 'b.png', 'c.png'])
  })

  it('uploads at most the room left', async () => {
    const result = await uploadEach([file('a.png'), file('b.png')], 1, (f) => Promise.resolve({ id: f.name }))
    expect(result).toEqual({ added: ['a.png'], failed: false })
  })
})

describe('projectMetaLine', () => {
  it('writes designs, boards and references, with no time', () => {
    const line = projectMetaLine('en', en, { boardId: 'board_1', attachmentAssetIds: ['a', 'b', 'c'] }, 24)
    expect(line).toBe('24 designs · 1 board · 3 references')
  })
})

describe('projectsEmpty', () => {
  it('says every project is archived, not first-run, when only archived projects are left', () => {
    expect(projectsEmpty('active', { active: 0, archived: 2 }, false, true)).toBe('allArchived')
  })

  it('shows the first-run screen only to an editor of a brand with no project at all', () => {
    expect(projectsEmpty('active', { active: 0, archived: 0 }, false, true)).toBe('first')
    expect(projectsEmpty('active', { active: 0, archived: 0 }, false, false)).toBe('active')
  })

  it('puts a search and the Archived tab before both', () => {
    expect(projectsEmpty('active', { active: 0, archived: 2 }, true, true)).toBe('search')
    expect(projectsEmpty('archived', { active: 3, archived: 0 }, false, true)).toBe('archived')
  })
})
