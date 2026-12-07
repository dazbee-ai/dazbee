import { describe, expect, it } from 'vitest'

import {
  assetsListUrl,
  canPromoteToBrand,
  defaultScopeFor,
  defaultUploadOwner,
  ownerForScope,
  scopesFor,
} from './asset-context.ts'

const BASE = { workspaceId: 'w1', brandId: 'b1' }

describe('asset-context', () => {
  it('resolves scopes, defaults, upload owners, list URLs, and promotion eligibility across project, draft, and brand contexts', () => {
    const proj = { ...BASE, projectId: 'p1', designId: 'd1' }
    expect([scopesFor(proj), defaultScopeFor(proj), defaultUploadOwner(proj), ownerForScope(proj, 'brand')]).toEqual([
      ['project', 'brand'],
      'project',
      { projectId: 'p1' },
      {},
    ])

    const draftDesign = { ...BASE, projectId: null, designId: 'd1' }
    const draftBoard = { ...BASE, projectId: null, boardId: 'bd1' }
    expect([scopesFor(draftDesign), defaultScopeFor(draftDesign), defaultUploadOwner(draftDesign)]).toEqual([
      ['draft', 'brand'],
      'draft',
      { designId: 'd1' },
    ])
    expect([scopesFor(draftBoard), defaultUploadOwner(draftBoard)]).toEqual([['draft', 'brand'], { boardId: 'bd1' }])
    expect([scopesFor(BASE), defaultScopeFor(BASE), defaultUploadOwner(BASE)]).toEqual([['brand'], 'brand', {}])

    expect(assetsListUrl({ ...BASE, projectId: 'p1' }, 'project', 'hero')).toBe(
      '/w/w1/brands/b1/assets/data?scope=project&projectId=p1&q=hero',
    )
    expect(assetsListUrl({ ...BASE, designId: 'd1' }, 'draft')).toBe(
      '/w/w1/brands/b1/assets/data?scope=draft&designId=d1',
    )
    expect(assetsListUrl(BASE, 'brand')).toBe('/w/w1/brands/b1/assets/data?scope=brand')

    expect(canPromoteToBrand({ projectId: 'p1', designId: null, boardId: null })).toBe(true)
    expect(canPromoteToBrand({ projectId: null, designId: 'd1', boardId: null })).toBe(true)
    expect(canPromoteToBrand({ projectId: null, designId: null, boardId: 'bd1' })).toBe(true)
    expect(canPromoteToBrand({ projectId: null, designId: null, boardId: null })).toBe(false)
  })
})
