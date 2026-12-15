// Reusable brand-scoped data feeds and their variant rows, stored in Postgres so multiple designs
// can bind to a feed without mutating it or bloating the synced design document.
import { sql } from 'drizzle-orm'
import { boolean, foreignKey, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'

import type { FeedVariable, VariantCellValue } from '@dazbee/schema'

import { brands, users, workspaces } from './tables.ts'

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()

/**
 * A reusable brand feed (from CSV upload or blank table) holding its ordered typed variable
 * columns. Every feed belongs to one brand inside one workspace (ADR-0011).
 */
export const feeds = pgTable(
  'feeds',
  {
    id: text().primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    brandId: text('brand_id').notNull(),
    name: text().notNull(),
    variables: jsonb().$type<FeedVariable[]>().notNull().default([]),
    /** Who created the feed; null if that person is removed. */
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    /** Whether the brand scan made it: the brand's Products feed, which a later scan refreshes. */
    fromScan: boolean('from_scan').notNull().default(false),
    /** The shop's keys of the rows the person removed from it, which no scan adds again. */
    removedSourceKeys: text('removed_source_keys').array().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('feeds_brand_updated').on(t.workspaceId, t.brandId, t.updatedAt),
    uniqueIndex('feeds_one_scan_feed')
      .on(t.brandId)
      .where(sql`${t.fromScan}`),
    foreignKey({
      name: 'feeds_brand_in_workspace',
      columns: [t.brandId, t.workspaceId],
      foreignColumns: [brands.id, brands.workspaceId],
    }).onDelete('cascade'),
  ],
)

/**
 * One variant row inside a brand feed, ordered by `position` and holding typed cell values keyed
 * by each variable's `id`.
 */
export const feedRows = pgTable(
  'feed_rows',
  {
    id: text().primaryKey(),
    feedId: text('feed_id')
      .notNull()
      .references(() => feeds.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    values: jsonb().$type<Record<string, VariantCellValue>>().notNull().default({}),
    /** The shop's own key of what the row sells, such as its variant id, for a row the brand scan wrote. */
    sourceKey: text('source_key'),
    /** The shop's link of the row's photo as the brand scan last wrote it. */
    sourcePhoto: text('source_photo'),
    /** When the person last changed the row's values; null for a row no one has changed. */
    editedAt: timestamp('edited_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('feed_rows_feed_position').on(t.feedId, t.position)],
)
