// HTTP request and response contracts for reusable brand Feeds and CSV import.
import { z } from 'zod'

import { Id } from './primitives.ts'
import { FeedRow, FeedVariable, MAX_FEED_ROWS, MAX_FEED_VARIABLES } from './variants.ts'

/** Maximum raw CSV payload size accepted on import (2 MiB). */
export const MAX_CSV_BYTES = 2 * 1024 * 1024

export const FeedCreator = z.object({
  id: Id,
  name: z.string(),
  email: z.string(),
})
export type FeedCreator = z.infer<typeof FeedCreator>

export const FeedSummary = z.object({
  id: Id,
  name: z.string(),
  variableCount: z.number().int().nonnegative(),
  rowCount: z.number().int().nonnegative(),
  variables: FeedVariable.array(),
  createdBy: FeedCreator.nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type FeedSummary = z.infer<typeof FeedSummary>

export const FeedDetail = z.object({
  id: Id,
  name: z.string(),
  variables: FeedVariable.array(),
  rows: FeedRow.array(),
  createdBy: FeedCreator.nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type FeedDetail = z.infer<typeof FeedDetail>

export const CreateFeed = z.object({
  name: z.string().trim().min(1).max(120),
  variables: FeedVariable.array().max(MAX_FEED_VARIABLES).default([]),
  rows: FeedRow.array().max(MAX_FEED_ROWS).default([]),
})
export type CreateFeed = z.infer<typeof CreateFeed>

/**
 * A save of a feed. `basedOn` is the `updatedAt` of the feed the rows were edited from: a row added since, such as one
 * a brand scan added, is kept after the rows sent rather than taken as removed.
 */
export const UpdateFeed = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  variables: FeedVariable.array().max(MAX_FEED_VARIABLES).optional(),
  rows: FeedRow.array().max(MAX_FEED_ROWS).optional(),
  basedOn: z.iso.datetime().optional(),
})
export type UpdateFeed = z.infer<typeof UpdateFeed>

export const ImportFeedCsv = z.object({
  name: z.string().trim().min(1).max(120),
  csv: z.string().min(1).max(MAX_CSV_BYTES),
  ingestUrls: z.boolean().default(true),
})
export type ImportFeedCsv = z.infer<typeof ImportFeedCsv>

export const ImportFeedCsvResult = z.object({
  feed: FeedDetail,
  matchedAssets: z.number().int().nonnegative(),
  importedUrls: z.number().int().nonnegative(),
  warnings: z.string().array(),
})
export type ImportFeedCsvResult = z.infer<typeof ImportFeedCsvResult>
