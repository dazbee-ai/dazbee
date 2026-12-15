// HTTP routes for brand-scoped Feeds and CSV import under /workspaces/:workspaceId/brands/:brandId/feeds.
import { Hono } from 'hono'

import type { Db } from '@dazbee/db'
import { CreateFeed, ImportFeedCsv, UpdateFeed } from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'

import type { SafeFetchSettings } from '../fetch/safe-fetch.ts'
import { body, type Env, error, requireWriter } from '../http.ts'
import { createFeed, deleteFeed, getFeed, importFeedCsv, listFeeds, updateFeed } from './feeds.ts'

export function feedRoutes({
  db,
  storage,
  outsideFetch,
}: {
  db: Db
  storage: Storage
  outsideFetch: SafeFetchSettings
}): Hono<Env> {
  const app = new Hono<Env>()

  app.get('/brands/:brandId/feeds', async (c) => {
    const { workspaceId } = c.var.membership
    return c.json({ feeds: await listFeeds(db, workspaceId, c.var.brand.id) })
  })

  app.post('/brands/:brandId/feeds', requireWriter, async (c) => {
    const { workspaceId } = c.var.membership
    const input = await body(c.req.raw, CreateFeed)
    if (input instanceof Response) return input
    return c.json(await createFeed(db, workspaceId, c.var.brand.id, input, c.var.session.userId), 201)
  })

  app.post('/brands/:brandId/feeds/import-csv', requireWriter, async (c) => {
    const { workspaceId } = c.var.membership
    const input = await body(c.req.raw, ImportFeedCsv)
    if (input instanceof Response) return input
    return c.json(
      await importFeedCsv(db, storage, outsideFetch, workspaceId, c.var.brand.id, input, c.var.session.userId),
      201,
    )
  })

  app.get('/brands/:brandId/feeds/:feedId', async (c) => {
    const { workspaceId } = c.var.membership
    const feed = await getFeed(db, workspaceId, c.var.brand.id, c.req.param('feedId'))
    if (!feed) return c.json(error('Feed not found'), 404)
    return c.json(feed)
  })

  app.patch('/brands/:brandId/feeds/:feedId', requireWriter, async (c) => {
    const { workspaceId } = c.var.membership
    const input = await body(c.req.raw, UpdateFeed)
    if (input instanceof Response) return input
    const updated = await updateFeed(db, workspaceId, c.var.brand.id, c.req.param('feedId'), input)
    if (!updated) return c.json(error('Feed not found'), 404)
    return c.json(updated)
  })

  app.delete('/brands/:brandId/feeds/:feedId', requireWriter, async (c) => {
    const { workspaceId } = c.var.membership
    const removed = await deleteFeed(db, workspaceId, c.var.brand.id, c.req.param('feedId'))
    if (!removed) return c.json(error('Feed not found'), 404)
    return c.json({ ok: true })
  })

  return app
}
