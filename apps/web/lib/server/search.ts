// Server helper for read-only workspace search (`GET /workspaces/:workspaceId/search`).
import 'server-only'

import { SearchResults } from '@dazbee/schema'

import { call } from './api.ts'

export async function searchWorkspace(
  workspaceId: string,
  { q, brandId, limit }: { q: string; brandId?: string | undefined; limit?: number | undefined },
): Promise<SearchResults> {
  const params = new URLSearchParams({ q })
  if (brandId) params.set('brandId', brandId)
  if (limit !== undefined) params.set('limit', String(limit))
  return call(SearchResults, `/workspaces/${encodeURIComponent(workspaceId)}/search?${params.toString()}`, undefined, {
    signIn: false,
  })
}
