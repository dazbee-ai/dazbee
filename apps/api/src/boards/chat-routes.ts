// Board chat HTTP routes (Spec B, #485, #489): listing chat history, starting a new chat,
// reading messages, sending messages with metered tool execution, recording action logs,
// and seeding from the Home brief.
import { type Context, Hono } from 'hono'
import type { PgBoss } from 'pg-boss'

import type { Db } from '@dazbee/db'
import {
  type AiJobRefused,
  CreateBoardChat,
  LogBoardChatAction,
  SeedBoardChatFromHome,
  SendBoardChatMessage,
} from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'

import { StartRefused } from '../ai/start-job.ts'
import { body, type Env, error, requireWriter } from '../http.ts'
import {
  type BoardScope,
  createBoardChat,
  getBoardChat,
  listBoardChats,
  logBoardChatAction,
  seedBoardChatFromHome,
  sendBoardChatMessage,
} from './chat.ts'
import { ChatCallRefused, type ChatTextRunner, meteredTextRunner } from './chat-runner.ts'

const CHATS = '/brands/:brandId/boards/:boardId/chats'

/** Board chat routes mounted under `/workspaces/:workspaceId`. */
export function boardChatRoutes({
  db,
  storage,
  boss,
  flowQueue,
  callsQueue,
  chatCall,
}: {
  db: Db
  storage: Storage
  boss: PgBoss | null
  flowQueue: string
  callsQueue: string
  /** Optional test override for metered text calls; defaults to `calls` queue via pg-boss. */
  chatCall?: ChatTextRunner | null | undefined
}): Hono<Env> {
  const app = new Hono<Env>()
  const runner = chatCall !== undefined ? chatCall : meteredTextRunner({ db, boss, queue: callsQueue })

  const scopeOf = (c: Context<Env>): BoardScope => ({
    workspaceId: c.var.membership.workspaceId,
    brandId: c.var.brand.id,
    boardId: c.req.param('boardId') ?? '',
  })

  app.get(CHATS, async (c) => {
    const result = await listBoardChats(db, scopeOf(c))
    return result ? c.json(result) : c.json(error('No such board'), 404)
  })

  app.post(CHATS, requireWriter, async (c) => {
    const input = await body(c.req.raw, CreateBoardChat, { optional: true })
    if (input instanceof Response) return input
    const created = await createBoardChat(db, scopeOf(c), c.var.session.userId, input)
    return created ? c.json(created, 201) : c.json(error('No such board'), 404)
  })

  app.post(`${CHATS}/seed-home`, requireWriter, async (c) => {
    const input = await body(c.req.raw, SeedBoardChatFromHome)
    if (input instanceof Response) return input
    const seeded = await seedBoardChatFromHome(db, scopeOf(c), c.var.session.userId, input)
    return seeded ? c.json(seeded, 201) : c.json(error('No such board'), 404)
  })

  app.get(`${CHATS}/:chatId`, async (c) => {
    const detail = await getBoardChat(db, scopeOf(c), c.req.param('chatId') ?? '')
    return detail ? c.json(detail) : c.json(error('No such chat'), 404)
  })

  app.post(`${CHATS}/:chatId/messages`, requireWriter, async (c) => {
    const input = await body(c.req.raw, SendBoardChatMessage)
    if (input instanceof Response) return input
    const starter = {
      workspace: c.var.membership.workspaceId,
      brand: c.var.brand,
      member: c.var.session.userId,
    }
    try {
      const sent = await sendBoardChatMessage(
        { db, storage, boss, flowQueue, chatCall: runner },
        starter,
        c.req.param('boardId') ?? '',
        c.req.param('chatId') ?? '',
        input,
      )
      return sent ? c.json(sent, 201) : c.json(error('No such chat'), 404)
    } catch (e) {
      if (e instanceof ChatCallRefused) {
        return e.refusal
          ? c.json({ ...error(e.message), refusal: e.refusal } satisfies AiJobRefused, e.status)
          : c.json(error(e.message), e.status)
      }
      if (e instanceof StartRefused) return c.json(error(e.message), e.status)
      throw e
    }
  })

  app.post(`${CHATS}/:chatId/logs`, requireWriter, async (c) => {
    const input = await body(c.req.raw, LogBoardChatAction)
    if (input instanceof Response) return input
    const logged = await logBoardChatAction(db, scopeOf(c), c.req.param('chatId') ?? '', c.var.session.userId, input)
    return logged ? c.json(logged, 201) : c.json(error('No such chat'), 404)
  })

  return app
}
