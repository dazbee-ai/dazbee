// Read-only workspace search route tests against Postgres: both scopes and limited members.
import { describe, expect, it } from 'vitest'

import { BrandSummary, DesignSummary, ProjectSummary, SearchResults } from '@dazbee/schema'

import { addPerson, brand, call, otherBrand, sibling, workspace } from '../test-api.ts'

describe('search', () => {
  it('finds designs, projects, and brands across one brand or every brand, respecting member brand limits', async () => {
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
    // A design in another workspace must never leak into workspace A's results.
    await call('b', 'POST', `/brands/${otherBrand.id}/designs`, { name: 'Yuzu secret workspace B' })
    // An archived project is omitted from active search results.
    const archivedProj = ProjectSummary.parse(
      (await call('a', 'POST', `/brands/${brand.id}/projects`, { name: 'Yuzu archived' })).json,
    )
    await call('a', 'PATCH', `/brands/${brand.id}/projects/${archivedProj.id}`, { archived: true })

    // Single-brand scope: finds only brand A's designs & active projects, not sibling or other workspace.
    const inBrandRes = await call('a', 'GET', `/search?q=yuzu&brandId=${brand.id}`)
    expect(inBrandRes.status).toBe(200)
    const inBrand = SearchResults.parse(inBrandRes.json)
    expect(inBrand.designs.map((d) => d.id)).toContain(yuzuDesign.id)
    expect(inBrand.designs.map((d) => d.id)).toContain(yuzuDraft.id)
    expect(inBrand.designs.map((d) => d.id)).not.toContain(siblingDesign.id)
    expect(inBrand.designs.find((d) => d.id === yuzuDesign.id)?.projectName).toBe('Yuzu summer')
    expect(inBrand.designs.find((d) => d.id === yuzuDraft.id)?.projectName).toBeNull()
    expect(inBrand.projects.map((p) => p.id)).toEqual([yuzuProj.id])
    expect(inBrand.projects[0]?.designCount).toBe(1)
    expect(inBrand.brands).toEqual([])

    // Every-brand scope: returns matches across all brands in workspace A, never workspace B.
    const everyRes = await call('a', 'GET', '/search?q=YUZU')
    expect(everyRes.status).toBe(200)
    const every = SearchResults.parse(everyRes.json)
    expect(every.designs.map((d) => d.id)).toContain(yuzuDesign.id)
    expect(every.designs.map((d) => d.id)).toContain(siblingDesign.id)
    expect(every.designs.some((d) => d.name.includes('workspace B'))).toBe(false)
    expect(every.projects.map((p) => p.id)).toContain(yuzuProj.id)
    expect(every.projects.map((p) => p.id)).toContain(siblingProj.id)
    expect(every.projects.map((p) => p.id)).not.toContain(archivedProj.id)
    expect(every.brands.map((b) => b.id)).toEqual([yuzuBrand.id])

    // Reviewer can read search results too.
    expect((await call('r', 'GET', `/search?q=yuzu&brandId=${brand.id}`)).status).toBe(200)

    // Limited member sees only their allowed brands when searching every brand, and gets 404 for forbidden brandId.
    const limited = await addPerson([[workspace.id, 'editor', [brand.id]]])
    const limEvery = SearchResults.parse((await call(limited.as, 'GET', '/search?q=yuzu')).json)
    expect(limEvery.designs.every((d) => d.brandId === brand.id)).toBe(true)
    expect(limEvery.projects.every((p) => p.brandId === brand.id)).toBe(true)
    expect(limEvery.brands).toEqual([])
    expect((await call(limited.as, 'GET', `/search?q=yuzu&brandId=${sibling.id}`)).status).toBe(404)
    expect((await call(limited.as, 'GET', `/search?q=yuzu&brandId=${brand.id}`)).status).toBe(200)

    // Member limited to zero brands sees empty results.
    const emptyLimited = await addPerson([[workspace.id, 'reviewer', []]])
    expect(SearchResults.parse((await call(emptyLimited.as, 'GET', '/search?q=yuzu')).json)).toEqual({
      designs: [],
      projects: [],
      brands: [],
    })

    // Wildcards in query are matched literally; empty query is refused with 400; unauthenticated with 401.
    expect(SearchResults.parse((await call('a', 'GET', '/search?q=%25')).json)).toEqual({
      designs: [],
      projects: [],
      brands: [],
    })
    expect((await call('a', 'GET', '/search?q=   ')).status).toBe(400)
    expect((await call(null, 'GET', '/search?q=yuzu')).status).toBe(401)
  })
})
