'use client'

// Shared client store and API helpers for Brand Feeds, used by both the Brand Home Feeds page
// and the Editor's Variants panel, Variant Sheet, live canvas resolver, and Export screen.
import { useCallback, useEffect, useSyncExternalStore } from 'react'

import {
  type CreateFeed,
  FeedDetail,
  FeedSummary,
  type ImportFeedCsv,
  ImportFeedCsvResult,
  type UpdateFeed,
} from '@dazbee/schema'

import { brandPath, readJson } from './brand-routes.ts'
import { sharedAsks } from './shared-asks.ts'

export type FeedIssue = 'missing' | 'error'

const brandLists = new Map<string, FeedSummary[]>()
const feedDetails = new Map<string, FeedDetail | null>()
const feedIssues = new Map<string, FeedIssue>()
const listListeners = new Map<string, Set<() => void>>()
const detailListeners = new Map<string, Set<() => void>>()
const listAsks = sharedAsks<FeedSummary[]>()
const detailAsks = sharedAsks<FeedDetail | null>()

/** Generates a short client-side id for new local variables (`v`) or variant rows (`r`). */
export function makeFeedItemId(prefix: 'v' | 'r'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`
}

/** Reads the cached feed detail synchronously, if already fetched. */
export function cachedFeedDetail(brandId: string, feedId: string | undefined): FeedDetail | null {
  if (!feedId) return null
  return feedDetails.get(detailKey(brandId, feedId)) ?? null
}

/** Subscribes to changes in one brand feed's cached detail (used by editor canvas/variants). */
export function subscribeFeedDetail(brandId: string, feedId: string, listener: () => void): () => void {
  const key = detailKey(brandId, feedId)
  const set = detailListeners.get(key) ?? new Set()
  detailListeners.set(key, set.add(listener))
  return () => {
    set.delete(listener)
  }
}

/** Fetches (or refreshes) the brand's list of feeds. */
export async function refreshBrandFeeds(workspaceId: string, brandId: string): Promise<FeedSummary[]> {
  return listAsks(brandId, async () => {
    const res = await fetch(brandPath(workspaceId, brandId, 'feeds', 'data'), { cache: 'no-store' })
    const data = await readJson<{ feeds: unknown[] }>(res)
    const parsed = data.feeds.map((item) => FeedSummary.parse(item))
    brandLists.set(brandId, parsed)
    notifyList(brandId)
    const activeIds = new Set(parsed.map((item) => item.id))
    const prefix = `${brandId}:`
    for (const key of feedDetails.keys()) {
      if (!key.startsWith(prefix)) continue
      const cachedFeedId = key.slice(prefix.length)
      if (!activeIds.has(cachedFeedId) && feedIssues.get(key) !== 'missing') {
        feedDetails.set(key, null)
        feedIssues.set(key, 'missing')
        notifyDetail(brandId, cachedFeedId)
      }
    }
    return parsed
  })
}

/** Fetches (or refreshes) one Brand Feed with all its rows. */
export async function refreshFeedDetail(
  workspaceId: string,
  brandId: string,
  feedId: string,
): Promise<FeedDetail | null> {
  const key = detailKey(brandId, feedId)
  return detailAsks(key, async () => {
    try {
      const res = await fetch(brandPath(workspaceId, brandId, 'feeds', 'data', feedId), { cache: 'no-store' })
      if (res.status === 404) {
        feedDetails.set(key, null)
        feedIssues.set(key, 'missing')
        notifyDetail(brandId, feedId)
        return null
      }
      const parsed = FeedDetail.parse(await readJson(res))
      feedDetails.set(key, parsed)
      feedIssues.delete(key)
      upsertSummary(brandId, parsed)
      notifyDetail(brandId, feedId)
      return parsed
    } catch (error) {
      if (!feedDetails.has(key) || feedDetails.get(key) === null) {
        feedDetails.set(key, null)
        feedIssues.set(key, 'error')
        notifyDetail(brandId, feedId)
      }
      throw error
    }
  })
}

/** Creates a new Brand Feed and updates local caches immediately. */
export async function createBrandFeed(workspaceId: string, brandId: string, input: CreateFeed): Promise<FeedDetail> {
  const res = await fetch(brandPath(workspaceId, brandId, 'feeds', 'data'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  const feed = FeedDetail.parse(await readJson(res))
  feedDetails.set(detailKey(brandId, feed.id), feed)
  feedIssues.delete(detailKey(brandId, feed.id))
  upsertSummary(brandId, feed)
  notifyDetail(brandId, feed.id)
  return feed
}

/** Imports a CSV into a new reusable Brand Feed. */
export async function importBrandFeedCsv(
  workspaceId: string,
  brandId: string,
  input: ImportFeedCsv,
): Promise<ImportFeedCsvResult> {
  const res = await fetch(brandPath(workspaceId, brandId, 'feeds', 'import-csv'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  const result = ImportFeedCsvResult.parse(await readJson(res))
  feedDetails.set(detailKey(brandId, result.feed.id), result.feed)
  feedIssues.delete(detailKey(brandId, result.feed.id))
  upsertSummary(brandId, result.feed)
  notifyDetail(brandId, result.feed.id)
  return result
}

/** Updates a Brand Feed's name, variables, and/or rows. */
export async function updateBrandFeed(
  workspaceId: string,
  brandId: string,
  feedId: string,
  input: UpdateFeed,
): Promise<FeedDetail> {
  const res = await fetch(brandPath(workspaceId, brandId, 'feeds', 'data', feedId), {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  const feed = FeedDetail.parse(await readJson(res))
  feedDetails.set(detailKey(brandId, feed.id), feed)
  feedIssues.delete(detailKey(brandId, feed.id))
  upsertSummary(brandId, feed)
  notifyDetail(brandId, feed.id)
  return feed
}

/** Deletes a Brand Feed and evicts it from local caches. */
export async function deleteBrandFeed(workspaceId: string, brandId: string, feedId: string): Promise<void> {
  const res = await fetch(brandPath(workspaceId, brandId, 'feeds', 'data', feedId), { method: 'DELETE' })
  await readJson(res)
  const key = detailKey(brandId, feedId)
  feedDetails.set(key, null)
  feedIssues.set(key, 'missing')
  const current = brandLists.get(brandId)
  if (current) {
    brandLists.set(
      brandId,
      current.filter((item) => item.id !== feedId),
    )
    notifyList(brandId)
  }
  notifyDetail(brandId, feedId)
}

/** React hook reading a brand's feeds list (seeded optionally from SSR). */
export function useBrandFeeds(
  workspaceId: string,
  brandId: string,
  initial?: readonly FeedSummary[],
): readonly FeedSummary[] | null {
  const subscribe = useCallback(
    (listener: () => void) => {
      const set = listListeners.get(brandId) ?? new Set()
      listListeners.set(brandId, set.add(listener))
      return () => {
        set.delete(listener)
      }
    },
    [brandId],
  )
  const getSnapshot = useCallback(() => brandLists.get(brandId) ?? null, [brandId])
  const getServerSnapshot = useCallback(() => initial ?? null, [initial])
  const list = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  useEffect(() => {
    if (initial && !brandLists.has(brandId)) {
      brandLists.set(brandId, [...initial])
      notifyList(brandId)
    } else {
      void refreshBrandFeeds(workspaceId, brandId).catch(() => undefined)
    }
    const refresh = () => void refreshBrandFeeds(workspaceId, brandId).catch(() => undefined)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [workspaceId, brandId, initial])
  return list
}

/** React hook reading one Brand Feed's detail + rows. */
export function useFeedDetail(workspaceId: string, brandId: string, feedId: string | undefined): FeedDetail | null {
  const subscribe = useCallback(
    (listener: () => void) => (feedId ? subscribeFeedDetail(brandId, feedId, listener) : () => undefined),
    [brandId, feedId],
  )
  const detail = useSyncExternalStore(
    subscribe,
    () => cachedFeedDetail(brandId, feedId),
    () => null,
  )
  useEffect(() => {
    if (feedId && !cachedFeedDetail(brandId, feedId))
      void refreshFeedDetail(workspaceId, brandId, feedId).catch(() => undefined)
  }, [workspaceId, brandId, feedId])
  return detail
}

/** Reports why a feed failed to load: removed/404 ('missing') or transient fetch failure ('error'). */
export function useFeedIssue(brandId: string, feedId: string | undefined): FeedIssue | null {
  const subscribe = useCallback(
    (listener: () => void) => (feedId ? subscribeFeedDetail(brandId, feedId, listener) : () => undefined),
    [brandId, feedId],
  )
  return useSyncExternalStore(
    subscribe,
    () => (feedId ? (feedIssues.get(detailKey(brandId, feedId)) ?? null) : null),
    () => null,
  )
}

/** Distinguishes an unresolved request from a missing or inaccessible feed. */
export function useFeedUnavailable(brandId: string, feedId: string | undefined) {
  return useFeedIssue(brandId, feedId) !== null
}

function detailKey(brandId: string, feedId: string) {
  return `${brandId}:${feedId}`
}

function notifyList(brandId: string) {
  for (const fn of listListeners.get(brandId) ?? []) fn()
}

function notifyDetail(brandId: string, feedId: string) {
  for (const fn of detailListeners.get(detailKey(brandId, feedId)) ?? []) fn()
}

function summaryFromDetail(feed: FeedDetail): FeedSummary {
  return {
    id: feed.id,
    name: feed.name,
    variableCount: feed.variables.length,
    rowCount: feed.rows.length,
    variables: feed.variables,
    createdBy: feed.createdBy ?? null,
    createdAt: feed.createdAt,
    updatedAt: feed.updatedAt,
  }
}

function upsertSummary(brandId: string, feed: FeedDetail) {
  const current = brandLists.get(brandId)
  if (!current) return
  const nextSummary = summaryFromDetail(feed)
  const rest = current.filter((item) => item.id !== feed.id)
  brandLists.set(
    brandId,
    [nextSummary, ...rest].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
  )
  notifyList(brandId)
}
