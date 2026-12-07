// Read-only workspace search route tests against Postgres: both scopes and limited members.
import { describe, expect, it } from 'vitest'

import { BrandSummary, DesignSummary, ProjectSummary, SearchResults } from '@dazbee/schema'

import { addPerson, brand, call, otherBrand, sibling, workspace } from '../test-api.ts'

describe('search', () => {
  it('finds designs, projects, and brands across one or every brand, enforcing workspace/member limits and literal wildcards', async () => {
    const yuzuBrand = BrandSummary.parse((await call('a', 'POST', '/brands', { name: 'Yuzu Botanicals' })).json)
    const yuzuProj = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: 'Yuzu summer' })).json,
    )
    const yuzuDesign = DesignSummary.parse(
      (
        await call('a', 'POST', `/brands/${brand.id}/designs`, {
          name: 'Picnic, yuzu and pear',
          projectId: yuzuProj.id,
        })
      ).json,
    )
    const yuzuDraft = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/designs`, { name: 'Yuzu can, packshot' })).json,
    )
    const siblingDesign = DesignSummary.parse(
      (await call('a', 'POST', `/brands/${sibling.id}/designs`, { name: 'Yuzu sibling launch' })).json,
    )
    const siblingProj = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${sibling.id}/projects`, { name: 'Yuzu sibling campaign' })).json,
    )
    await call('b', 'POST', `/brands/${otherBrand.id}/designs`, { name: 'Yuzu secret workspace B' })
    const archivedProj = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: 'Yuzu archived' })).json,
    )
    await call('a', 'PATCH', `/brands/${brand.id}/projects/${archivedProj.id}`, { archived: true })

    // Single-brand scope
    const inBrand = SearchResults.parse((await call('a', 'GET', `/search?q=yuzu&brandId=${brand.id}`)).json)
    expect(inBrand.designs.map((d) => d.id)).toEqual(expect.arrayContaining([yuzuDesign.id, yuzuDraft.id]))
    expect(inBrand.designs.map((d) => d.id)).not.toContain(siblingDesign.id)
    expect(inBrand.designs.find((d) => d.id === yuzuDesign.id)?.projectName).toBe('Yuzu summer')
    expect(inBrand.designs.find((d) => d.id === yuzuDraft.id)?.projectName).toBeNull()
    expect(inBrand.projects.map((p) => [p.id, p.designCount])).toEqual([[yuzuProj.id, 1]])
    expect(inBrand.brands).toEqual([])

    // Every-brand scope (case-insensitive, excludes archived & other workspace)
    const every = SearchResults.parse((await call('a', 'GET', '/search?q=YUZU')).json)
    expect(every.designs.map((d) => d.id)).toEqual(expect.arrayContaining([yuzuDesign.id, siblingDesign.id]))
    expect(every.designs.some((d) => d.name.includes('workspace B'))).toBe(false)
    expect(every.projects.map((p) => p.id)).toEqual(expect.arrayContaining([yuzuProj.id, siblingProj.id]))
    expect(every.projects.map((p) => p.id)).not.toContain(archivedProj.id)
    expect(every.brands.map((b) => b.id)).toEqual([yuzuBrand.id])

    // Reviewer read + brand-limited & zero-brand members
    expect((await call('r', 'GET', `/search?q=yuzu&brandId=${brand.id}`)).status).toBe(200)
    const limited = await addPerson([[workspace.id, 'editor', [brand.id]]])
    const limEvery = SearchResults.parse((await call(limited.as, 'GET', '/search?q=yuzu')).json)
    expect(limEvery.designs.every((d) => d.brandId === brand.id)).toBe(true)
    expect(limEvery.projects.every((p) => p.brandId === brand.id)).toBe(true)
    expect(limEvery.brands).toEqual([])
    expect((await call(limited.as, 'GET', `/search?q=yuzu&brandId=${sibling.id}`)).status).toBe(404)
    expect((await call(limited.as, 'GET', `/search?q=yuzu&brandId=${brand.id}`)).status).toBe(200)

    const empty = await addPerson([[workspace.id, 'reviewer', []]])
    expect(SearchResults.parse((await call(empty.as, 'GET', '/search?q=yuzu')).json)).toEqual({
      designs: [],
      projects: [],
      brands: [],
    })

    // Literal wildcards, blank query 400, unauthenticated 401
    expect(SearchResults.parse((await call('a', 'GET', '/search?q=%25')).json)).toEqual({
      designs: [],
      projects: [],
      brands: [],
    })
    expect((await call('a', 'GET', '/search?q=   ')).status).toBe(400)
    expect((await call(null, 'GET', '/search?q=yuzu')).status).toBe(401)
  })
})
