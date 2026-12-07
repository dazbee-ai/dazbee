// A brand's Boards (ADR-0026): infinite Boards holding flat Takes, uploaded references,
// sticky notes, sections, connectors and comments. Each Project holds at most one Board.
// Every Board is persisted with its initial `board_saves` row so multiplayer sync works from
// creation, and every change the API makes to a Board's content goes through `writeBoard`.
import { and, asc, desc, eq, isNull } from 'drizzle-orm'

import {
  appendLockedBoardEntry,
  assets,
  boards,
  createBoardSave,
  type Db,
  loadBoardRows,
  lockBoardRows,
  newId,
  type Tx,
} from '@dazbee/db'
import { firstBoardSaved, serverBoardWrite, storedBoard } from '@dazbee/doc/board-sync'
import {
  blankBoardContent,
  type BoardContent,
  type BoardSummary,
  type CreateBoard,
  DEFAULT_BOARD_PAGE_ID,
  type Member,
  type OpenedBoard,
  parseBoardContent,
  SCHEMA_VERSION,
  summarizeBoardContent,
  type UpdateBoard,
} from '@dazbee/schema'

import { rollDraftAssetsToProject } from '../assets/scope-roll.ts'
import { hasProject } from '../projects/projects.ts'

/** Refusal with an HTTP status for Board operations (missing target, invalid take, conflict). */
export class BoardRefusal extends Error {
  readonly status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

export interface BoardRow {
  id: string
  brandId: string
  projectId: string | null
  name: string
  content: BoardContent
  createdAt: Date
  updatedAt: Date
}

export interface ListBoardsFilter {
  /** Filter to one project, or `null` for loose Draft Boards only; omit for every Board of the brand. */
  projectId?: string | null
}

export const boardCols = {
  id: boards.id,
  brandId: boards.brandId,
  projectId: boards.projectId,
  name: boards.name,
  content: boards.content,
  createdAt: boards.createdAt,
  updatedAt: boards.updatedAt,
}

/** Lists Boards of a brand, optionally filtered to one Project or loose Draft Boards. */
export async function listBoards(
  db: Db,
  workspaceId: string,
  brandId: string,
  filter: ListBoardsFilter = {},
): Promise<BoardSummary[]> {
  const conditions = [eq(boards.workspaceId, workspaceId), eq(boards.brandId, brandId)]
  if (filter.projectId === null) conditions.push(isNull(boards.projectId))
  else if (filter.projectId !== undefined) conditions.push(eq(boards.projectId, filter.projectId))
  const rows = await db
    .select(boardCols)
    .from(boards)
    .where(and(...conditions))
    .orderBy(desc(boards.updatedAt), asc(boards.id))
  return rows.map(toSummary)
}

/** Opens one Board with its latest live synced `BoardContent`, or null when missing. */
export async function findBoard(
  db: Db,
  workspaceId: string,
  brandId: string,
  boardId: string,
): Promise<OpenedBoard | null> {
  const [row] = await db
    .select(boardCols)
    .from(boards)
    .where(and(eq(boards.id, boardId), eq(boards.workspaceId, workspaceId), eq(boards.brandId, brandId)))
    .limit(1)
  if (!row) return null
  const syncRows = await loadBoardRows(db, boardId)
  const content = syncRows ? storedBoard(syncRows).content : row.content
  return toOpened({ ...row, content })
}

/** The schema version stored on a Board, or null when the Board does not exist in that brand. */
export async function boardSchemaVersion(
  db: Db,
  workspaceId: string,
  brandId: string,
  boardId: string,
): Promise<number | null> {
  const [row] = await db
    .select({ schemaVersion: boards.schemaVersion })
    .from(boards)
    .where(and(eq(boards.id, boardId), eq(boards.workspaceId, workspaceId), eq(boards.brandId, brandId)))
    .limit(1)
  return row?.schemaVersion ?? null
}

/**
 * Returns the Project's single Board, creating an empty one if the Project doesn't have one yet.
 * Enforces the 1-board-per-project invariant safely under concurrent requests.
 */
export async function ensureProjectBoard(
  db: Db,
  workspaceId: string,
  brandId: string,
  projectId: string,
  defaultName = 'Board',
): Promise<OpenedBoard | null> {
  if (!(await hasProject(db, workspaceId, brandId, projectId))) return null
  const existing = await findBoardByProject(db, workspaceId, brandId, projectId)
  if (existing) return existing
  try {
    return await createBoard(db, workspaceId, brandId, { name: defaultName, projectId })
  } catch (err) {
    if (err instanceof BoardRefusal && err.status === 409) {
      return findBoardByProject(db, workspaceId, brandId, projectId)
    }
    throw err
  }
}

/**
 * Creates a new Board (either inside a Project or as a loose Draft with `projectId: null`) and
 * writes its initial `board_saves` row so multiplayer sync works immediately.
 */
export async function createBoard(
  db: Db,
  workspaceId: string,
  brandId: string,
  input: CreateBoard,
): Promise<OpenedBoard> {
  const projectId = input.projectId ?? null
  if (projectId !== null) {
    if (!(await hasProject(db, workspaceId, brandId, projectId))) {
      throw new BoardRefusal(404, 'No such project')
    }
    const existing = await findBoardByProject(db, workspaceId, brandId, projectId)
    if (existing) throw new BoardRefusal(409, 'This project already has a board')
  }
  let content: BoardContent = blankBoardContent()
  if (input.content !== undefined) {
    const parsed = parseBoardContent(input.content)
    if (!parsed.success) throw new BoardRefusal(400, parsed.errors.slice(0, 5).join('; '))
    content =
      Object.keys(parsed.content.pages).length > 0
        ? parsed.content
        : { ...parsed.content, pages: { [DEFAULT_BOARD_PAGE_ID]: { name: 'Page 1', order: 'a0' } } }
  }
  const id = newId()
  const saved = firstBoardSaved(content, newId())
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(boards)
        .values({
          id,
          workspaceId,
          brandId,
          projectId,
          name: input.name ?? 'Untitled board',
          schemaVersion: SCHEMA_VERSION,
          content,
        })
        .returning(boardCols)
      if (!row) throw new Error('insert returned no board')
      await createBoardSave(tx, id, saved)
      return toOpened(row)
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw new BoardRefusal(409, 'This project already has a board')
    throw err
  }
}

/**
 * Updates a Board's name, project assignment, or full `BoardContent`, as `member`. Supports
 * optional optimistic concurrency via `expectedUpdatedAt` (409 on conflict); a new content is
 * written as the changes from the current one, through `writeBoard`.
 */
export async function updateBoard(
  db: Db,
  workspaceId: string,
  brandId: string,
  boardId: string,
  member: Member,
  input: UpdateBoard,
): Promise<OpenedBoard | null> {
  const patch: { name?: string; projectId?: string | null; updatedAt: Date } = { updatedAt: new Date() }
  let content: BoardContent | undefined
  if (input.name !== undefined) patch.name = input.name
  if (input.content !== undefined) {
    const parsed = parseBoardContent(input.content)
    if (!parsed.success) throw new BoardRefusal(400, parsed.errors.slice(0, 5).join('; '))
    content = parsed.content
  }
  if (input.projectId !== undefined) {
    if (input.projectId !== null) {
      if (!(await hasProject(db, workspaceId, brandId, input.projectId))) {
        throw new BoardRefusal(404, 'No such project')
      }
      const existing = await findBoardByProject(db, workspaceId, brandId, input.projectId)
      if (existing && existing.id !== boardId) {
        throw new BoardRefusal(409, 'This project already has a board')
      }
    }
    patch.projectId = input.projectId
  }

  try {
    const found = await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: boards.id, updatedAt: boards.updatedAt })
        .from(boards)
        .where(and(eq(boards.id, boardId), eq(boards.workspaceId, workspaceId), eq(boards.brandId, brandId)))
        .for('update')
      if (!current) return false
      if (input.expectedUpdatedAt && current.updatedAt.toISOString() !== input.expectedUpdatedAt) {
        throw new BoardRefusal(409, 'This board changed meanwhile')
      }
      await tx.update(boards).set(patch).where(eq(boards.id, boardId))
      if (content !== undefined) {
        const replacement = content
        await writeBoard(tx, boardId, member, (current) => ({
          ...replacement,
          pages: Object.keys(replacement.pages).length > 0 ? replacement.pages : current.pages,
        }))
      }
      return true
    })
    if (found && input.projectId) {
      await rollDraftAssetsToProject(db, workspaceId, brandId, { boardId }, input.projectId)
    }
    return found ? findBoard(db, workspaceId, brandId, boardId) : null
  } catch (err) {
    if (isUniqueViolation(err)) throw new BoardRefusal(409, 'This project already has a board')
    throw err
  }
}

/**
 * Changes Board `boardId`'s content in `tx`, as `member`: `change` is given the Board's current
 * content (its saved state and every journal entry since) and gives back the new one, or null to
 * change nothing. The difference is stored as the next journal entry, so the edits of open tabs are
 * kept, and a sync server holding the Board loads it again. Refuses a change the Board can't take.
 */
export async function writeBoard(
  tx: Tx,
  boardId: string,
  member: Member,
  change: (content: BoardContent) => BoardContent | null,
): Promise<void> {
  const rows = await lockBoardRows(tx, boardId)
  if (!rows) throw new BoardRefusal(404, 'No such board')
  const write = serverBoardWrite(rows, member, change)
  if (write === 'unchanged') return
  if ('refused' in write) {
    throw write.refused === 'invalid'
      ? new BoardRefusal(400, write.words)
      : new BoardRefusal(409, 'This board can’t be changed until it is opened again')
  }
  await appendLockedBoardEntry(tx, boardId, write.entry, write.content)
}

/** Deletes a Board and its board-scoped assets; Designs previously promoted from it stay intact (`sourceBoardId` becomes null). */
export async function deleteBoard(db: Db, workspaceId: string, brandId: string, boardId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: boards.id })
      .from(boards)
      .where(and(eq(boards.id, boardId), eq(boards.workspaceId, workspaceId), eq(boards.brandId, brandId)))
      .for('update')
    if (!existing) return false
    await tx
      .delete(assets)
      .where(and(eq(assets.workspaceId, workspaceId), eq(assets.brandId, brandId), eq(assets.boardId, boardId)))
    await tx
      .delete(boards)
      .where(and(eq(boards.id, boardId), eq(boards.workspaceId, workspaceId), eq(boards.brandId, brandId)))
    return true
  })
}

/** Converts a raw `boards` row to an `OpenedBoard` with computed summary stats. */
export function toOpened(row: BoardRow): OpenedBoard {
  return { ...toSummary(row), content: row.content }
}

/** Returns the Project's single Board if it already exists, or null without creating one. */
export async function findBoardByProject(
  db: Db,
  workspaceId: string,
  brandId: string,
  projectId: string,
): Promise<OpenedBoard | null> {
  const [row] = await db
    .select(boardCols)
    .from(boards)
    .where(and(eq(boards.workspaceId, workspaceId), eq(boards.brandId, brandId), eq(boards.projectId, projectId)))
    .limit(1)
  if (!row) return null
  const syncRows = await loadBoardRows(db, row.id)
  const content = syncRows ? storedBoard(syncRows).content : row.content
  return toOpened({ ...row, content })
}

function toSummary(row: BoardRow): BoardSummary {
  const stats = summarizeBoardContent(row.content)
  return {
    id: row.id,
    brandId: row.brandId,
    projectId: row.projectId,
    name: row.name,
    pictureCount: stats.pictureCount,
    sectionCount: stats.sectionCount,
    previewAssetIds: stats.previewAssetIds,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false
  const code =
    (err as { code?: unknown; cause?: { code?: unknown } }).code ?? (err as { cause?: { code?: unknown } }).cause?.code
  return code === '23505'
}
