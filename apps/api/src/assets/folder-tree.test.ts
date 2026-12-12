// Unit tests for pure folder tree helpers: cycle guards, depth/height math, and 80-char name disambiguation.
import { describe, expect, it } from 'vitest'

import { depthOf, descendantsOf, disambiguateFolderName, type FolderRow, subtreeHeight } from './folder-tree.ts'

const now = new Date('2026-12-12T00:00:00.000Z')
const row = (id: string, parentId: string | null, name = id): FolderRow => ({
  id,
  brandId: 'b1',
  projectId: null,
  parentId,
  name,
  createdAt: now,
  updatedAt: now,
})

describe('descendantsOf', () => {
  it('returns all descendants and terminates safely when a cycle is present', () => {
    const tree = [row('a', null), row('b', 'a'), row('c', 'b')]
    expect(descendantsOf(tree, 'a').sort()).toEqual(['b', 'c'])

    const cyclic = [row('a', 'c'), row('b', 'a'), row('c', 'b')]
    expect(descendantsOf(cyclic, 'a').sort()).toEqual(['b', 'c'])
  })
})

describe('depthOf and subtreeHeight', () => {
  it('computes depth and height safely even on cyclic graphs', () => {
    const cyclic = [row('a', 'b'), row('b', 'a')]
    const byId = new Map(cyclic.map((f) => [f.id, f]))
    expect(depthOf(byId, 'a')).toBe(2)
    expect(subtreeHeight(cyclic, 'a')).toBe(2)
  })
})

describe('disambiguateFolderName', () => {
  it('appends a numeric suffix without exceeding 80 characters on colliding names', () => {
    const long80 = 'A'.repeat(80)
    const taken = new Set([long80.toLowerCase()])

    const first = disambiguateFolderName(long80, taken)
    expect(first.length).toBeLessThanOrEqual(80)
    expect(first).toBe(`${'A'.repeat(76)} (2)`)
    expect(taken.has(first.toLowerCase())).toBe(false)

    taken.add(first.toLowerCase())
    const second = disambiguateFolderName(long80, taken)
    expect(second.length).toBeLessThanOrEqual(80)
    expect(second).toBe(`${'A'.repeat(76)} (3)`)
    expect(second).not.toBe(first)
  })
})
