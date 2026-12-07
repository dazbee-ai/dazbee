// Pure scoping helpers for the unified AssetBrowser: computes which scopes apply for a given
// surface (Brand page, Project page, Design, or Board), where uploads land, and API query URLs.
import type { AssetSummary } from '@dazbee/schema'

import { brandPath } from '@/lib/brand-routes.ts'
import type { AssetUploadOwner } from '@/lib/upload-asset.ts'

/** Where an AssetBrowser is opened: Brand-only, inside a Project, or in a loose Draft Design/Board. */
export interface AssetContext {
  workspaceId: string
  brandId: string
  projectId?: string | null | undefined
  designId?: string | null | undefined
  boardId?: string | null | undefined
}

/** A visible scope tab inside the Assets browser. */
export type BrowserScope = 'project' | 'draft' | 'brand'

/** The ordered scope tabs shown for `context`: Project | Brand inside a project, This draft | Brand in a loose draft, or Brand alone. */
export function scopesFor(context: AssetContext): readonly BrowserScope[] {
  if (context.projectId) return ['project', 'brand']
  if (context.designId || context.boardId) return ['draft', 'brand']
  return ['brand']
}

/** The initial scope tab for `context`: always the most local applicable scope. */
export function defaultScopeFor(context: AssetContext): BrowserScope {
  return scopesFor(context)[0] ?? 'brand'
}

/** The upload/save owner fields for uploading while `scope` is active in `context`. */
export function ownerForScope(context: AssetContext, scope: BrowserScope): AssetUploadOwner {
  if (scope === 'project' && context.projectId) return { projectId: context.projectId }
  if (scope === 'draft') {
    if (context.designId) return { designId: context.designId }
    if (context.boardId) return { boardId: context.boardId }
  }
  return {}
}

/** Where canvas drag-and-drop or clipboard paste uploads land for `context` (Project > Draft > Brand). */
export function defaultUploadOwner(context: AssetContext): AssetUploadOwner {
  return ownerForScope(context, defaultScopeFor(context))
}

/** Builds the Next.js asset list endpoint URL for `context`, `scope`, and optional search `query`. */
export function assetsListUrl(context: AssetContext, scope: BrowserScope, query = ''): string {
  const params = new URLSearchParams()
  params.set('scope', scope)
  if (scope === 'project' && context.projectId) params.set('projectId', context.projectId)
  if (scope === 'draft') {
    if (context.designId) params.set('designId', context.designId)
    else if (context.boardId) params.set('boardId', context.boardId)
  }
  const q = query.trim()
  if (q) params.set('q', q)
  return `${brandPath(context.workspaceId, context.brandId, 'assets', 'data')}?${params.toString()}`
}

/** Whether an asset lives in a Project or Draft scope and can be promoted to the Brand library. */
export function canPromoteToBrand(asset: Pick<AssetSummary, 'projectId' | 'designId' | 'boardId'>): boolean {
  return Boolean(asset.projectId || asset.designId || asset.boardId)
}
