// Reusable brand-scoped data feeds and their variant rows, stored in Postgres so multiple designs
// can bind to a feed without mutating it or bloating the synced design document.
import { foreignKey, index, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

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
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('feeds_brand_updated').on(t.workspaceId, t.brandId, t.updatedAt),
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
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('feed_rows_feed_position').on(t.feedId, t.position)],
)
