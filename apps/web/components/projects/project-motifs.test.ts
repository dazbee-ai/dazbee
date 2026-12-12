import { describe, expect, it } from 'vitest'

import { motifs, projectMotifs } from './project-motifs.ts'

describe('project illustrations', () => {
  const projects = Array.from({ length: motifs.length }, (_, i) => ({
    id: 'p' + i,
    createdAt: new Date(i).toISOString(),
  }))
  it('offers the expanded collection immediately while keeping older covers', () => {
    const old = { id: 'p0', createdAt: '2026-12-11T00:00:00Z' }
    const recent = { ...old, createdAt: '2026-12-13T00:00:00Z' }
    expect(projectMotifs([old]).get(old.id)).toBe(motifs[(112 * 31 + 48) % 12])
    expect(projectMotifs([recent]).get(old.id)).toBe(motifs[(112 * 31 + 48) % 62])
    expect(motifs).toHaveLength(62)
  })
  it('uses every illustration once before reusing any', () => {
    const result = projectMotifs(projects)
    expect(new Set(result.values())).toEqual(new Set(motifs))
    expect(new Set(result.values()).size).toBe(projects.length)
  })
  it('keeps existing covers through sorting and adding a newer project', () => {
    const more = [{ id: 'new', createdAt: new Date(5000).toISOString() }, ...projects.toReversed()]
    const result = projectMotifs(more)
    expect(result.size).toBe(more.length)
    result.delete('new')
    expect(result).toEqual(projectMotifs(projects))
  })
})
