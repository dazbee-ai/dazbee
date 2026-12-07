// A Board as the sync server stores it (ADR-0026): its folded state in `board_saves` and ordered
// journal entries in `board_journal`, with the same `last_entry` fencing and `REPEATABLE READ`
// snapshot loads as Design sync (`journal.ts`). A change made outside the sync server is stored
// as one more journal entry under the same fence (`lockBoardRows`, `appendLockedBoardEntry`).
import { and, eq, lte, sql, TransactionRollbackError } from 'drizzle-orm'

import { type BoardContent, type BoardEntry, BoardSaved } from '@dazbee/schema'

import { boardJournal, boardSaves } from './board-tables.ts'
import type { Db } from './index.ts'
import type { Tx, WriteResult } from './journal.ts'
import { boards } from './tables.ts'

/** A Board's stored sync rows: folded state, entries since last fold (oldest first), and fence. */
export interface BoardRows {
  saved: BoardSaved
  journal: BoardEntry[]
  lastEntry: number
}

/** Raw Postgres rows before JSON decoding. */
export interface RawBoardRows {
  save: typeof boardSaves.$inferSelect
  bodies: Uint8Array[]
}

/** The Postgres channel a Board's id is sent on when it is changed outside the sync server. */
export const BOARD_WRITTEN = 'board_written'

const ROWS_PER_INSERT = 1_000
const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** Stores a Board's initial sync state (`saved`) with fence at `saved.entry`. */
export async function createBoardSave(db: Db | Tx, boardId: string, saved: BoardSaved): Promise<void> {
  await db.insert(boardSaves).values({ boardId, ...stateColumns(saved), lastEntry: saved.entry })
}

/** Loads and parses a Board's stored sync rows in one consistent snapshot; null when none exists. */
export async function loadBoardRows(db: Db, boardId: string): Promise<BoardRows | null> {
  const raw = await readBoardRows(db, boardId)
  return raw && parseBoardRows(raw)
}

/**
 * Reads and parses a Board's stored sync rows on an existing `Db` or `Tx` without taking a row lock,
 * for read-only validation inside an already-open transaction.
 */
export async function peekBoardRows(db: Db | Tx, boardId: string): Promise<BoardRows | null> {
  const [save] = await db.select().from(boardSaves).where(eq(boardSaves.boardId, boardId))
  if (!save) return null
  const bodies = await db
    .select({ body: boardJournal.body })
    .from(boardJournal)
    .where(eq(boardJournal.boardId, boardId))
    .orderBy(boardJournal.entry)
  return parseBoardRows({ save, bodies: bodies.map((b) => b.body) })
}

/** Reads a Board's folded save and journal in one `REPEATABLE READ` transaction. */
export async function readBoardRows(
  db: Db,
  boardId: string,
  between?: () => Promise<void>,
): Promise<RawBoardRows | null> {
  return db.transaction(
    async (tx) => {
      const [save] = await tx.select().from(boardSaves).where(eq(boardSaves.boardId, boardId))
      if (!save) return null
      await between?.()
      const bodies = await tx
        .select({ body: boardJournal.body })
        .from(boardJournal)
        .where(eq(boardJournal.boardId, boardId))
        .orderBy(boardJournal.entry)
      return { save, bodies: bodies.map((b) => b.body) }
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  )
}

/** Decodes raw Board save and journal rows. */
export function parseBoardRows({ save, bodies }: RawBoardRows): BoardRows {
  const saved = BoardSaved.parse({
    syncId: save.syncId,
    entry: save.entry,
    seq: save.seq,
    state: JSON.parse(decoder.decode(save.state)),
    tabs: save.tabs,
    nextTabId: save.nextTabId,
  })
  const journal = bodies.map((body) => JSON.parse(decoder.decode(body)) as BoardEntry)
  return { saved, journal, lastEntry: save.lastEntry }
}

/** Total stored bytes (folded state + journal bodies) for admission budgeting; null when none. */
export async function storedBoardBytes(db: Db, boardId: string): Promise<number | null> {
  const [row] = await db
    .select({
      bytes: sql<string>`octet_length(${boardSaves.state}) + coalesce((select sum(octet_length(${boardJournal.body})) from ${boardJournal} where ${boardJournal.boardId} = ${boardId}), 0)`,
    })
    .from(boardSaves)
    .where(eq(boardSaves.boardId, boardId))
  return row ? Number(row.bytes) : null
}

/** Appends fenced journal entries numbered on from `expected`. */
export function appendBoardRows(
  db: Db,
  boardId: string,
  entries: readonly BoardEntry[],
  expected: number,
  content?: BoardContent,
): Promise<WriteResult> {
  const last = entries.at(-1)?.entry ?? expected
  return fenced(db, boardId, expected, last, {}, async (tx) => {
    await tx
      .update(boards)
      .set(content ? { content, updatedAt: sql`now()` } : { updatedAt: sql`now()` })
      .where(eq(boards.id, boardId))
    for (let at = 0; at < entries.length; at += ROWS_PER_INSERT) {
      await tx.insert(boardJournal).values(entries.slice(at, at + ROWS_PER_INSERT).map((e) => journalRow(boardId, e)))
    }
    return true
  })
}

/** Replaces folded state with `saved`, syncs `boards.content`, and drops folded journal rows. */
export function foldBoardRows(db: Db, boardId: string, saved: BoardSaved, expected: number): Promise<WriteResult> {
  if (saved.entry !== expected) throw new Error(`a fold at entry ${saved.entry} leaves entries out`)
  return fenced(db, boardId, expected, expected, stateColumns(saved), async (tx) => {
    await tx
      .update(boards)
      .set({ content: saved.state as BoardContent, updatedAt: sql`now()` })
      .where(eq(boards.id, boardId))
    await tx.delete(boardJournal).where(and(eq(boardJournal.boardId, boardId), lte(boardJournal.entry, saved.entry)))
    return true
  })
}

/** Folds `saved`, syncs `boards.content`, and moves unreplayable tail entries `>= from` into `board_journal_dead`. */
export function buryBoardRows(
  db: Db,
  boardId: string,
  saved: BoardSaved,
  expected: number,
  from: number,
  reason: string,
): Promise<WriteResult> {
  if (saved.entry !== expected) throw new Error(`a bury at entry ${saved.entry} moves the fence back`)
  return fenced(db, boardId, expected, expected, stateColumns(saved), async (tx) => {
    await tx.execute(sql`
      insert into board_journal_dead (board_id, entry, kind, member, body, created_at, error)
      select board_id, entry, kind, member, body, created_at, ${reason}
      from board_journal where board_id = ${boardId} and entry >= ${from}`)
    const deleted = await tx
      .delete(boardJournal)
      .where(eq(boardJournal.boardId, boardId))
      .returning({ entry: boardJournal.entry })
    if (!deleted.some((d) => d.entry === from)) return false
    await tx
      .update(boards)
      .set({ content: saved.state as BoardContent, updatedAt: sql`now()` })
      .where(eq(boards.id, boardId))
    return true
  })
}

/**
 * Locks a Board's sync rows for a write from outside the sync server until `tx` ends, and reads
 * them; null when the Board has none. The sync server's fenced writes wait for the lock.
 */
export async function lockBoardRows(tx: Tx, boardId: string): Promise<BoardRows | null> {
  const [save] = await tx.select().from(boardSaves).where(eq(boardSaves.boardId, boardId)).for('update')
  if (!save) return null
  const bodies = await tx
    .select({ body: boardJournal.body })
    .from(boardJournal)
    .where(eq(boardJournal.boardId, boardId))
    .orderBy(boardJournal.entry)
  return parseBoardRows({ save, bodies: bodies.map((b) => b.body) })
}

/**
 * Stores `entry`, a change made outside the sync server, after the rows `lockBoardRows` locked in
 * `tx`: moves the fence past it, writes `content` to `boards.content`, and notifies the sync
 * servers on `BOARD_WRITTEN` once `tx` commits, so a server holding the Board loads it again.
 */
export async function appendLockedBoardEntry(
  tx: Tx,
  boardId: string,
  entry: BoardEntry,
  content: BoardContent,
): Promise<void> {
  await tx.insert(boardJournal).values(journalRow(boardId, entry))
  await tx
    .update(boardSaves)
    .set({ lastEntry: entry.entry, updatedAt: sql`now()` })
    .where(eq(boardSaves.boardId, boardId))
  await tx
    .update(boards)
    .set({ content, updatedAt: sql`now()` })
    .where(eq(boards.id, boardId))
  await tx.execute(sql`select pg_notify(${BOARD_WRITTEN}, ${boardId})`)
}

async function fenced(
  db: Db,
  boardId: string,
  expected: number,
  last: number,
  set: Partial<typeof boardSaves.$inferInsert>,
  write: (tx: Tx) => Promise<boolean>,
): Promise<WriteResult> {
  return db
    .transaction(async (tx): Promise<WriteResult> => {
      const [board] = await tx.select({ id: boards.id }).from(boards).where(eq(boards.id, boardId)).for('key share')
      if (!board) return 'gone'
      const moved = await tx
        .update(boardSaves)
        .set({ ...set, lastEntry: last, updatedAt: sql`now()` })
        .where(and(eq(boardSaves.boardId, boardId), eq(boardSaves.lastEntry, expected)))
        .returning({ boardId: boardSaves.boardId })
      if (moved.length === 0) {
        const [held] = await tx
          .select({ boardId: boardSaves.boardId })
          .from(boardSaves)
          .where(eq(boardSaves.boardId, boardId))
        return held ? 'fenced' : 'gone'
      }
      if (!(await write(tx))) tx.rollback()
      return 'stored'
    })
    .catch((error: unknown): WriteResult => {
      if (error instanceof TransactionRollbackError) return 'fenced'
      throw error
    })
}

function stateColumns(saved: BoardSaved) {
  return {
    syncId: saved.syncId,
    entry: saved.entry,
    seq: saved.seq,
    state: encoder.encode(JSON.stringify(saved.state)),
    tabs: saved.tabs,
    nextTabId: saved.nextTabId,
  }
}

function journalRow(boardId: string, e: BoardEntry): typeof boardJournal.$inferInsert {
  return {
    boardId,
    entry: e.entry,
    kind: e.kind,
    member: e.kind === 'rejected' ? null : e.member,
    body: encoder.encode(JSON.stringify(e)),
  }
}
