import { describe, expect, it } from 'vitest'

import { coverPaths } from '@/lib/cover-art.ts'
import { projectIllustrations } from '@/lib/project-illustrations.ts'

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
  it('gives every subject a distinct scene even without its colours or main drawing', () => {
    const scenes = motifs.map((motif) => {
      const { spot, contour } = projectIllustrations[motif]
      const paths = coverPaths(motif)
      expect(
        paths.some(({ d }) => d === contour),
        motif,
      ).toBe(true)
      return paths.filter(({ d }) => d !== spot && d !== contour).map(({ d, transform }) => [d, transform])
    })
    expect(new Set(scenes.map((scene) => JSON.stringify(scene))).size).toBe(motifs.length)
  })
  it('keeps existing covers through sorting and adding a newer project', () => {
    const more = [{ id: 'new', createdAt: new Date(5000).toISOString() }, ...projects.toReversed()]
    const result = projectMotifs(more)
    expect(result.size).toBe(more.length)
    result.delete('new')
    expect(result).toEqual(projectMotifs(projects))
  })
})
