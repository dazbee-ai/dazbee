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
  it('shows Project and Brand scopes inside a Project, defaulting to Project', () => {
    const ctx = { ...BASE, projectId: 'p1', designId: 'd1' }
    expect(scopesFor(ctx)).toEqual(['project', 'brand'])
    expect(defaultScopeFor(ctx)).toBe('project')
    expect(defaultUploadOwner(ctx)).toEqual({ projectId: 'p1' })
    expect(ownerForScope(ctx, 'brand')).toEqual({})
  })

  it('shows Draft and Brand scopes inside a loose Draft Design or Board, defaulting to Draft', () => {
    const draftDesign = { ...BASE, projectId: null, designId: 'd1' }
    expect(scopesFor(draftDesign)).toEqual(['draft', 'brand'])
    expect(defaultScopeFor(draftDesign)).toBe('draft')
    expect(defaultUploadOwner(draftDesign)).toEqual({ designId: 'd1' })

    const draftBoard = { ...BASE, projectId: null, boardId: 'bd1' }
    expect(scopesFor(draftBoard)).toEqual(['draft', 'brand'])
    expect(defaultUploadOwner(draftBoard)).toEqual({ boardId: 'bd1' })
  })

  it('shows only Brand scope on Brand pages', () => {
    expect(scopesFor(BASE)).toEqual(['brand'])
    expect(defaultScopeFor(BASE)).toBe('brand')
    expect(defaultUploadOwner(BASE)).toEqual({})
  })

  it('builds clean scoped asset list URLs', () => {
    expect(assetsListUrl({ ...BASE, projectId: 'p1' }, 'project', 'hero')).toBe(
      '/w/w1/brands/b1/assets/data?scope=project&projectId=p1&q=hero',
    )
    expect(assetsListUrl({ ...BASE, designId: 'd1' }, 'draft')).toBe('/w/w1/brands/b1/assets/data?scope=draft&designId=d1')
    expect(assetsListUrl(BASE, 'brand')).toBe('/w/w1/brands/b1/assets/data?scope=brand')
  })

  it('identifies when an asset can be promoted to Brand', () => {
    expect(canPromoteToBrand({ projectId: 'p1', designId: null, boardId: null })).toBe(true)
    expect(canPromoteToBrand({ projectId: null, designId: 'd1', boardId: null })).toBe(true)
    expect(canPromoteToBrand({ projectId: null, designId: null, boardId: 'bd1' })).toBe(true)
    expect(canPromoteToBrand({ projectId: null, designId: null, boardId: null })).toBe(false)
  })
})
