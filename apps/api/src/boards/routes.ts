// A brand's Board routes: listing, opening, creating, updating, deleting, signing multiplayer
// sync tokens, promoting Takes to Designs via Make editable, and capturing Design snapshots.
import { Hono } from 'hono'

import type { Db } from '@dazbee/db'
import {
  BoardMakeEditable,
  BoardSnapshotFromDesign,
  CreateBoard,
  type OpenedBoard,
  ReadLinkCard,
  type SyncToken,
  SyncTokenRequest,
  UpdateBoard,
} from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'
import { signBoardSyncToken } from '@dazbee/sync-token'

import { requestLimit } from '../admin/waiting-list.ts'
import { type SafeFetchSettings } from '../fetch/safe-fetch.ts'
import { body, type Env, error, requireWriter } from '../http.ts'
import { userName } from '../sign-in/session.ts'
import { boardSchemaVersion, createBoard, deleteBoard, findBoard, listBoards, updateBoard } from './boards.ts'
import { makeEditableFromBoard, snapshotDesignToBoard } from './bridge.ts'
import { NotALink, readLinkCard } from './link-card.ts'

/** Board routes mounted under `/workspaces/:workspaceId`. */
export function boardRoutes({
  db,
  storage,
  syncSecret,
  outsideFetch,
  linksPerHour,
}: {
  db: Db
  storage: Storage
  syncSecret: string
  /** How the safe fetch reaches outside sites. */
  outsideFetch: SafeFetchSettings
  /** The link cards a member may read in an hour. */
  linksPerHour: number
}): Hono<Env> {
  const app = new Hono<Env>()
  const links = requestLimit({ perWindow: linksPerHour })

  // A link card's page read: its title, site name and share picture, saved as a brand asset the library leaves out.
  app.post('/brands/:brandId/boards/link-card', requireWriter, async (c) => {
    const input = await body(c.req.raw, ReadLinkCard)
    if (input instanceof Response) return input
    if (!links.take(c.var.session.userId))
      return c.json(
        error(`This member has read as many links as they may in an hour (${linksPerHour}); try again later`),
        429,
      )
    try {
      const { workspaceId } = c.var.membership
      return c.json(await readLinkCard(db, storage, outsideFetch, workspaceId, c.var.brand.id, input.url))
    } catch (e) {
      if (e instanceof NotALink) return c.json(error(e.message), 400)
      throw e
    }
  })

  app.get('/brands/:brandId/boards', async (c) => {
    const drafts = c.req.query('drafts')
    const projectId = c.req.query('projectId')
    const filter = drafts === 'true' ? { projectId: null } : projectId ? { projectId } : {}
    return c.json(await listBoards(db, c.var.membership.workspaceId, c.var.brand.id, filter))
  })

  app.post('/brands/:brandId/boards', requireWriter, async (c) => {
    const input = await body(c.req.raw, CreateBoard)
    if (input instanceof Response) return input
    return c.json(await createBoard(db, c.var.membership.workspaceId, c.var.brand.id, input), 201)
  })

  app.get('/brands/:brandId/boards/:boardId', async (c) => {
    const { workspaceId } = c.var.membership
    const { userId } = c.var.session
    const board = await findBoard(db, workspaceId, c.var.brand.id, c.req.param('boardId'))
    return board
      ? c.json({ ...board, member: { userId, workspaceId } } satisfies OpenedBoard)
      : c.json(error('No such board'), 404)
  })

  app.patch('/brands/:brandId/boards/:boardId', requireWriter, async (c) => {
    const input = await body(c.req.raw, UpdateBoard)
    if (input instanceof Response) return input
    const { workspaceId } = c.var.membership
    const member = { userId: c.var.session.userId, workspaceId }
    const board = await updateBoard(db, workspaceId, c.var.brand.id, c.req.param('boardId'), member, input)
    return board ? c.json(board) : c.json(error('No such board'), 404)
  })

  app.delete('/brands/:brandId/boards/:boardId', requireWriter, async (c) => {
    const deleted = await deleteBoard(db, c.var.membership.workspaceId, c.var.brand.id, c.req.param('boardId'))
    return deleted ? c.body(null, 204) : c.json(error('No such board'), 404)
  })

  // Signs a short-lived WebSocket sync token for real-time Board multiplayer collaboration.
  app.post('/brands/:brandId/boards/:boardId/sync-token', async (c) => {
    const { workspaceId, role } = c.var.membership
    const { userId, agent } = c.var.session
    const input = await body(c.req.raw, SyncTokenRequest, { optional: true })
    if (input instanceof Response) return input
    if (!agent && input.agent !== undefined) return c.json(error('Only an agent’s token names an agent'), 400)
    const boardId = c.req.param('boardId')
    const schemaVersion = await boardSchemaVersion(db, workspaceId, c.var.brand.id, boardId)
    if (schemaVersion === null) return c.json(error('No such board'), 404)
    const name = await userName(db, userId)
    const agentName = agent ? { agent: input.agent?.replace(/[\p{Cc}\p{Cf}]/gu, '').trim() || 'AI agent' } : {}
    const { token, expiresAt } = signBoardSyncToken(syncSecret, {
      boardId,
      workspaceId,
      userId,
      role,
      schemaVersion,
      name,
      ...agentName,
    })
    return c.json({
      token,
      expiresAt: new Date(expiresAt).toISOString(),
      member: { userId, workspaceId },
    } satisfies SyncToken)
  })

  app.post('/brands/:brandId/boards/:boardId/make-editable', requireWriter, async (c) => {
    const input = await body(c.req.raw, BoardMakeEditable)
    if (input instanceof Response) return input
    const { workspaceId } = c.var.membership
    const member = { userId: c.var.session.userId, workspaceId }
    const result = await makeEditableFromBoard(db, workspaceId, c.var.brand.id, c.req.param('boardId'), member, input)
    return c.json(result, 201)
  })

  app.post('/brands/:brandId/boards/:boardId/snapshot', requireWriter, async (c) => {
    const input = await body(c.req.raw, BoardSnapshotFromDesign)
    if (input instanceof Response) return input
    const { workspaceId } = c.var.membership
    const member = { userId: c.var.session.userId, workspaceId }
    const result = await snapshotDesignToBoard(db, storage, workspaceId, c.var.brand.id, c.req.param('boardId'), {
      member,
      input,
    })
    return c.json(result, 201)
  })

  return app
}
