// Board chat persistence tables (Spec B, #485, #489): per-board chat threads and messages
// stored outside the Board sync document (ADR-0004, ADR-0026) and cascading with the Board.
import { sql } from 'drizzle-orm'
import { check, foreignKey, index, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

import { BOARD_CHAT_ROLES, type BoardChatMessagePayload } from '@dazbee/schema'

import { boards, brands, users, workspaces } from './tables.ts'

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()

/** A persistent chat thread attached to a Board; every workspace member on the Board shares its history. */
export const boardChats = pgTable(
  'board_chats',
  {
    id: text().primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    brandId: text('brand_id').notNull(),
    boardId: text('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    title: text().notNull().default('New chat'),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('board_chats_board_updated').on(t.boardId, t.updatedAt),
    foreignKey({
      name: 'board_chats_brand_in_workspace',
      columns: [t.brandId, t.workspaceId],
      foreignColumns: [brands.id, brands.workspaceId],
    }).onDelete('cascade'),
  ],
)

/** One user message, assistant reply, or board-side action log entry inside a Board chat. */
export const boardChatMessages = pgTable(
  'board_chat_messages',
  {
    id: text().primaryKey(),
    chatId: text('chat_id')
      .notNull()
      .references(() => boardChats.id, { onDelete: 'cascade' }),
    role: text({ enum: BOARD_CHAT_ROLES }).notNull(),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    authorName: text('author_name'),
    text: text().notNull(),
    payload: jsonb().$type<BoardChatMessagePayload>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index('board_chat_messages_chat_created').on(t.chatId, t.createdAt),
    check(
      'board_chat_messages_role',
      sql`${t.role} in (${sql.raw(BOARD_CHAT_ROLES.map((role) => `'${role}'`).join(', '))})`,
    ),
  ],
)
