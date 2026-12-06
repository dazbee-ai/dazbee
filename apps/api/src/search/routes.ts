// Read-only workspace search route: `GET /workspaces/:workspaceId/search?q=...&brandId=...`.
import { Hono } from 'hono'

import type { Db } from '@dazbee/db'
import { SearchQuery } from '@dazbee/schema'

import { type Env, error, issuesOf } from '../http.ts'
import { findBrand } from '../workspace/workspace.ts'
import { searchWorkspace } from './search.ts'

export function searchRoutes({ db }: { db: Db }) {
  return new Hono<Env>().get('/search', async (c) => {
    const parsed = SearchQuery.safeParse({
      q: c.req.query('q'),
      brandId: c.req.query('brandId') || undefined,
      limit: c.req.query('limit') || undefined,
    })
    if (!parsed.success) return c.json(error(issuesOf(parsed.error, 'query')), 400)

    const { workspaceId, brandIds: allowed } = c.var.membership
    const { q, brandId, limit } = parsed.data

    if (brandId) {
      const visible = !allowed || allowed.includes(brandId)
      const exists = visible ? await findBrand(db, workspaceId, brandId) : null
      if (!exists) return c.json(error('No such brand'), 404)
    }

    const results = await searchWorkspace(db, workspaceId, allowed, { q, brandId, limit })
    return c.json(results)
  })
}
