// Board sync persistence tables (ADR-0026): folded Board state (`board_saves`), ordered change-set
// journal (`board_journal`), and dead-letter tail (`board_journal_dead`), mirroring Design sync.
import { sql } from 'drizzle-orm'
import { bigint, check, customType, integer, jsonb, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'

import { boards } from './tables.ts'

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (value) => Buffer.from(value.buffer, value.byteOffset, value.byteLength),
  fromDriver: (value) => new Uint8Array(value),
})

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()

const ENTRY_KINDS = ['issued', 'accepted', 'rejected'] as const

const boardJournalColumns = () => ({
  boardId: text('board_id')
    .notNull()
    .references(() => boards.id, { onDelete: 'cascade' }),
  entry: bigint({ mode: 'number' }).notNull(),
  kind: text({ enum: ENTRY_KINDS }).notNull(),
  member: jsonb(),
  body: bytea().notNull(),
  createdAt: createdAt(),
})

/** A Board's folded sync state and write fence (`last_entry`), deleted with the Board. */
export const boardSaves = pgTable('board_saves', {
  boardId: text('board_id')
    .primaryKey()
    .references(() => boards.id, { onDelete: 'cascade' }),
  syncId: text('sync_id').notNull(),
  entry: bigint({ mode: 'number' }).notNull(),
  seq: bigint({ mode: 'number' }).notNull(),
  lastEntry: bigint('last_entry', { mode: 'number' }).notNull(),
  state: bytea().notNull(),
  tabs: jsonb().notNull(),
  nextTabId: integer('next_tab_id').notNull(),
  updatedAt: updatedAt(),
})

/** Ordered Board sync journal entries since the last fold. */
export const boardJournal = pgTable('board_journal', boardJournalColumns(), (t) => [
  primaryKey({ columns: [t.boardId, t.entry] }),
  check('board_journal_kind', sql`${t.kind} in (${sql.raw(ENTRY_KINDS.map((kind) => `'${kind}'`).join(', '))})`),
])

/** Dead-lettered Board journal tail entries that could not replay cleanly. */
export const boardJournalDead = pgTable(
  'board_journal_dead',
  {
    ...boardJournalColumns(),
    error: text().notNull(),
    buriedAt: timestamp('buried_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.boardId, t.entry] }),
    check('board_journal_dead_kind', sql`${t.kind} in (${sql.raw(ENTRY_KINDS.map((kind) => `'${kind}'`).join(', '))})`),
  ],
)
