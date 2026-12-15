// Server-side Brand Feeds API calls (split out of lib/server/api.ts to keep both files small).
import 'server-only'

import { z } from 'zod'

import {
  type CreateFeed,
  FeedDetail,
  FeedSummary,
  type ImportFeedCsv,
  ImportFeedCsvResult,
  type UpdateFeed,
} from '@dazbee/schema'

import { ApiFailure, call } from './api.ts'

/** Maps expected `ApiFailure` statuses from the backend API into JSON error responses. */
export function feedRouteFailure(error: unknown, statuses: readonly number[] = [400, 403, 404]): Response {
  if (error instanceof ApiFailure && statuses.includes(error.status)) {
    return Response.json({ error: error.message }, { status: error.status })
  }
  throw error
}

/** Lists a brand's reusable Feeds. */
export async function listFeeds(workspaceId: string, brandId: string): Promise<FeedSummary[]> {
  const res = await call(z.object({ feeds: FeedSummary.array() }), `${brandRoot(workspaceId, brandId)}/feeds`)
  return res.feeds
}

/** Reads one Brand Feed with its rows. */
export const getFeed = (workspaceId: string, brandId: string, feedId: string) =>
  call(FeedDetail, `${brandRoot(workspaceId, brandId)}/feeds/${encodeURIComponent(feedId)}`)

/** Creates a reusable Brand Feed. */
export const createFeed = (workspaceId: string, brandId: string, input: CreateFeed) =>
  call(FeedDetail, `${brandRoot(workspaceId, brandId)}/feeds`, { method: 'POST', body: input })

/** Updates a Brand Feed's name, variables, and/or rows. */
export const updateFeed = (workspaceId: string, brandId: string, feedId: string, input: UpdateFeed) =>
  call(FeedDetail, `${brandRoot(workspaceId, brandId)}/feeds/${encodeURIComponent(feedId)}`, {
    method: 'PATCH',
    body: input,
  })

/** Deletes a Brand Feed. */
export const deleteFeed = (workspaceId: string, brandId: string, feedId: string) =>
  call(z.object({ ok: z.literal(true) }), `${brandRoot(workspaceId, brandId)}/feeds/${encodeURIComponent(feedId)}`, {
    method: 'DELETE',
  })

/** Imports a CSV into a reusable Brand Feed. */
export const importFeedCsv = (workspaceId: string, brandId: string, input: ImportFeedCsv) =>
  call(ImportFeedCsvResult, `${brandRoot(workspaceId, brandId)}/feeds/import-csv`, {
    method: 'POST',
    body: input,
  })

function brandRoot(workspaceId: string, brandId: string) {
  return `/workspaces/${encodeURIComponent(workspaceId.toLowerCase())}/brands/${encodeURIComponent(brandId.toLowerCase())}`
}
