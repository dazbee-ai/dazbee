// Board chat service (Spec B, #485, #489): persistent per-board chat threads, message sending
// with metered `chat-router` tool execution (Q29 = NO), board-side action logs, and Home seeding.
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm'
import type { PgBoss } from 'pg-boss'

import { chatRouterCall, type ChatRouterTurn, getBrandKit } from '@dazbee/ai'
import { aiJobs, boardChatMessages, boardChats, brandKits, type Db, feeds, newId, projects, type Tx } from '@dazbee/db'
import {
  type BoardChatDetail,
  type BoardChatListResponse,
  type BoardChatMessagePayload,
  type BoardChatMessageView,
  type BoardChatSummary,
  type BrandFacts,
  briefTitle,
  type ChatContextItem,
  ChatRouterAnswer,
  type CreateBoardChat,
  type LogBoardChatAction,
  type SeedBoardChatFromHome,
  type SendBoardChatMessage,
  type SendBoardChatMessageResponse,
} from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'

import type { Starter } from '../ai/start-job.ts'
import { userName } from '../sign-in/session.ts'
import { BoardRefusal, findBoard } from './boards.ts'
import { ChatCallRefused, type ChatTextRunner } from './chat-runner.ts'
import { directActionAnswer, executeChatTool, readyTakesOnBoard } from './chat-tools.ts'

/** Dependencies required by board chat operations. */
export interface BoardChatDeps {
  db: Db
  storage: Storage
  boss: PgBoss | null
  flowQueue: string
  chatCall: ChatTextRunner | null
}

/** Scope identifying one Board inside a workspace and brand. */
export interface BoardScope {
  workspaceId: string
  brandId: string
  boardId: string
}

const DEFAULT_CHAT_TITLE = 'New chat'

/** Lists every chat on a Board (newest first) plus the active chat's full message list. */
export async function listBoardChats(db: Db, scope: BoardScope): Promise<BoardChatListResponse | null> {
  if (!(await findBoard(db, scope.workspaceId, scope.brandId, scope.boardId))) return null
  const rows = await db
    .select()
    .from(boardChats)
    .where(boardWhere(scope))
    .orderBy(desc(boardChats.updatedAt), desc(boardChats.createdAt))
  const counts = await messageCounts(
    db,
    rows.map((r) => r.id),
  )
  const chats = rows.map((row) => toChatSummary(row, counts.get(row.id) ?? 0))
  const latest = chats[0]
  if (!latest) return { chats: [], activeChat: null }
  return { chats, activeChat: { chat: latest, messages: await loadMessages(db, latest.id) } }
}

/** Creates a new empty chat thread on a Board. */
export async function createBoardChat(
  db: Db,
  scope: BoardScope,
  userId: string,
  input: CreateBoardChat,
): Promise<BoardChatSummary | null> {
  if (!(await findBoard(db, scope.workspaceId, scope.brandId, scope.boardId))) return null
  const [row] = await db
    .insert(boardChats)
    .values({
      id: newId(),
      ...scope,
      title: input.title ?? DEFAULT_CHAT_TITLE,
      createdBy: userId,
    })
    .returning()
  if (!row) throw new Error('insert returned no board chat')
  return toChatSummary(row, 0)
}

/** Loads one chat and its chronological messages; returns null if outside the workspace/brand/board. */
export async function getBoardChat(db: Db, scope: BoardScope, chatId: string): Promise<BoardChatDetail | null> {
  const row = await findChatRow(db, scope, chatId)
  if (!row) return null
  const messages = await loadMessages(db, row.id)
  return { chat: toChatSummary(row, messages.length), messages }
}

/**
 * Sends a user message into a board chat, routes it via `chat-router` (unless `directAction` is set),
 * immediately runs any chosen picture tool (Q29 = NO), and persists both messages atomically.
 */
export async function sendBoardChatMessage(
  deps: BoardChatDeps,
  starter: Starter,
  boardId: string,
  chatId: string,
  input: SendBoardChatMessage,
): Promise<SendBoardChatMessageResponse | null> {
  const { db } = deps
  const scope: BoardScope = { workspaceId: starter.workspace, brandId: starter.brand.id, boardId }
  const board = await findBoard(db, scope.workspaceId, scope.brandId, boardId)
  if (!board) return null
  const chatRow = await findChatRow(db, scope, chatId)
  if (!chatRow) return null

  const authorName = await userName(db, starter.member)
  const historyRows = await loadMessages(db, chatRow.id)
  const isDirectPick = input.directAction?.kind === 'make_takes'
  const userPayload: BoardChatMessagePayload = {
    ...(input.context?.length ? { context: input.context } : {}),
    ...(isDirectPick ? { logAction: 'picked_idea' as const } : {}),
  }

  const { profile, facts, projectBrief, projectName, hasProductsFeed } = await loadBrandContext(
    db,
    scope.workspaceId,
    scope.brandId,
    starter.brand.name,
    board.projectId,
  )
  const readSources = isDirectPick
    ? []
    : [...(profile ? ['brand profile'] : []), ...(projectBrief ? [`project brief "${projectName ?? 'Project'}"`] : [])]
  const takes = readyTakesOnBoard(board.content)

  const answer = input.directAction
    ? directActionAnswer(input.directAction, input.text)
    : await runRouter(deps, starter, {
        message: input.text,
        brand: facts,
        profile,
        projectBrief,
        context: input.context,
        takes,
        history: historyRows.map((m): ChatRouterTurn => ({ role: m.role, text: m.text })),
      })

  const executed = await executeChatTool(deps, starter, {
    boardId,
    input,
    answer,
    takes,
    readSources,
    facts,
    profile,
    projectBrief,
    hasProductsFeed,
    history: historyRows.map((m) => ({ role: m.role, text: m.text })),
  })

  const userAt = new Date()
  const assistantAt = new Date(userAt.getTime() + 1)
  return db.transaction(async (tx) => {
    const [lockedChat] = await tx
      .select()
      .from(boardChats)
      .where(and(eq(boardChats.id, chatRow.id), boardWhere(scope)))
      .for('update')
    if (!lockedChat) return null

    const [savedUser] = await tx
      .insert(boardChatMessages)
      .values({
        id: newId(),
        chatId: lockedChat.id,
        role: isDirectPick ? 'log' : 'user',
        authorId: starter.member,
        authorName,
        text: input.text,
        payload: userPayload,
        createdAt: userAt,
      })
      .returning()
    const [savedAssistant] = await tx
      .insert(boardChatMessages)
      .values({
        id: newId(),
        chatId: lockedChat.id,
        role: 'assistant',
        authorId: null,
        authorName: null,
        text: executed.reply,
        payload: executed.payload,
        createdAt: assistantAt,
      })
      .returning()
    if (!savedUser || !savedAssistant) throw new Error('insert returned no board chat messages')

    const nextTitle = lockedChat.title === DEFAULT_CHAT_TITLE ? briefTitle(input.text) : lockedChat.title
    const [updatedChat] = await tx
      .update(boardChats)
      .set({ title: nextTitle, updatedAt: assistantAt })
      .where(eq(boardChats.id, lockedChat.id))
      .returning()
    const [totalRow] = await tx
      .select({ total: count() })
      .from(boardChatMessages)
      .where(eq(boardChatMessages.chatId, lockedChat.id))

    return {
      chat: toChatSummary(updatedChat ?? lockedChat, Number(totalRow?.total ?? 2)),
      userMessage: toMessageView(savedUser),
      assistantMessage: toMessageView(savedAssistant),
    }
  })
}

/** Records a board-side action (`More like this`, `Refine opened`, `Try again`, etc.) atomically. */
export async function logBoardChatAction(
  db: Db,
  scope: BoardScope,
  chatId: string,
  memberId: string,
  input: LogBoardChatAction,
): Promise<BoardChatMessageView | null> {
  if (!(await findBoard(db, scope.workspaceId, scope.brandId, scope.boardId))) return null
  if (input.job) await verifyWorkspaceJob(db, scope.workspaceId, input.job.jobId)
  const authorName = await userName(db, memberId)

  return db.transaction(async (tx) => {
    const chatRow =
      chatId === 'active'
        ? await ensureActiveChat(tx, scope, memberId, DEFAULT_CHAT_TITLE)
        : await findChatRow(tx, scope, chatId)
    if (!chatRow) return null
    const now = new Date()
    const [saved] = await tx
      .insert(boardChatMessages)
      .values({
        id: newId(),
        chatId: chatRow.id,
        role: 'log',
        authorId: memberId,
        authorName,
        text: input.text,
        payload: {
          logAction: input.action,
          ...(input.job ? { job: input.job } : {}),
          ...(input.meta ? { meta: input.meta } : {}),
        },
        createdAt: now,
      })
      .returning()
    if (!saved) throw new Error('insert returned no action log message')
    await tx.update(boardChats).set({ updatedAt: now }).where(eq(boardChats.id, chatRow.id))
    return toMessageView(saved)
  })
}

/** Seeds a board's active chat when a round starts from the Home brief so landing on the board shows it live. */
export async function seedBoardChatFromHome(
  db: Db,
  scope: BoardScope,
  memberId: string,
  input: SeedBoardChatFromHome,
): Promise<BoardChatDetail | null> {
  if (!(await findBoard(db, scope.workspaceId, scope.brandId, scope.boardId))) return null
  await verifyWorkspaceJob(db, scope.workspaceId, input.jobId)
  const authorName = await userName(db, memberId)
  const title = briefTitle(input.words)
  const userContext: ChatContextItem[] = [
    ...(input.pictureAssetIds ?? []).map((assetId, idx): ChatContextItem => ({
      kind: 'asset',
      assetId,
      label: `Picture ${idx + 1}`,
    })),
    ...(input.product ? [input.product] : []),
  ]

  return db.transaction(async (tx) => {
    const chatRow = await ensureActiveChat(tx, scope, memberId, title)
    const userAt = new Date()
    const assistantAt = new Date(userAt.getTime() + 1)
    await tx.insert(boardChatMessages).values([
      {
        id: newId(),
        chatId: chatRow.id,
        role: 'user',
        authorId: memberId,
        authorName,
        text: input.words,
        payload: userContext.length > 0 ? { context: userContext } : {},
        createdAt: userAt,
      },
      {
        id: newId(),
        chatId: chatRow.id,
        role: 'assistant',
        authorId: null,
        authorName: null,
        text: `Making ${input.takeIds.length} takes for "${title}".`,
        payload: {
          tool: 'make_takes',
          job: { jobId: input.jobId, kind: 'round', sectionId: input.sectionId, takeIds: input.takeIds, title },
        },
        createdAt: assistantAt,
      },
    ])
    const nextTitle = chatRow.title === DEFAULT_CHAT_TITLE ? title : chatRow.title
    const [updated] = await tx
      .update(boardChats)
      .set({ title: nextTitle, updatedAt: assistantAt })
      .where(eq(boardChats.id, chatRow.id))
      .returning()
    const messages = await loadMessages(tx, chatRow.id)
    return { chat: toChatSummary(updated ?? chatRow, messages.length), messages }
  })
}

async function verifyWorkspaceJob(db: Db, workspaceId: string, jobId: string): Promise<void> {
  const [row] = await db
    .select({ id: aiJobs.id })
    .from(aiJobs)
    .where(and(eq(aiJobs.id, jobId), eq(aiJobs.workspaceId, workspaceId)))
    .limit(1)
  if (!row) throw new BoardRefusal(404, 'No such AI job')
}

async function runRouter(
  deps: BoardChatDeps,
  starter: Starter,
  routerInput: Parameters<typeof chatRouterCall>[0],
): Promise<ChatRouterAnswer> {
  if (!deps.chatCall) throw new ChatCallRefused(503, 'Chat AI is not available here')
  const callInput = chatRouterCall(routerInput)
  if (callInput.kind !== 'text') throw new Error('chat-router must build a text call')
  const result = await deps.chatCall({
    workspace: starter.workspace,
    member: starter.member,
    fn: 'chat-router',
    input: callInput,
  })
  const parsed = ChatRouterAnswer.safeParse(result.json)
  if (!parsed.success) throw new ChatCallRefused(503, 'Chat router gave an unreadable answer. Try again.')
  return parsed.data
}

async function loadBrandContext(
  db: Db,
  workspaceId: string,
  brandId: string,
  brandName: string,
  projectId: string | null,
) {
  const kit = await getBrandKit(db, workspaceId, brandId)
  const [kitRow] = await db
    .select({ profile: brandKits.profile })
    .from(brandKits)
    .where(and(eq(brandKits.brandId, brandId), eq(brandKits.workspaceId, workspaceId)))
  const [project] = projectId
    ? await db
        .select({ name: projects.name, brief: projects.brief })
        .from(projects)
        .where(and(eq(projects.id, projectId), eq(projects.workspaceId, workspaceId), eq(projects.brandId, brandId)))
    : []
  const [productsFeed] = await db
    .select({ id: feeds.id })
    .from(feeds)
    .where(and(eq(feeds.workspaceId, workspaceId), eq(feeds.brandId, brandId), eq(feeds.fromScan, true)))
    .limit(1)
  const facts: BrandFacts = {
    name: brandName,
    colors: (kit?.colors ?? []).map((c) => `${c.name} ${c.value}`),
    fonts: (kit?.fonts ?? []).map((f) => `${f.name}: ${f.family}`),
    voice: kit?.voice ?? '',
  }
  return {
    profile: kitRow?.profile ?? null,
    facts,
    projectBrief: project?.brief.trim() || null,
    projectName: project?.name ?? null,
    hasProductsFeed: Boolean(productsFeed),
  }
}

async function ensureActiveChat(tx: Tx, scope: BoardScope, userId: string, defaultTitle: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`board-chats:${scope.boardId}`}))`)
  const [existing] = await tx
    .select()
    .from(boardChats)
    .where(boardWhere(scope))
    .orderBy(desc(boardChats.updatedAt), desc(boardChats.createdAt))
    .limit(1)
  if (existing) return existing
  const [created] = await tx
    .insert(boardChats)
    .values({ id: newId(), ...scope, title: defaultTitle, createdBy: userId })
    .returning()
  if (!created) throw new BoardRefusal(400, 'Could not create board chat')
  return created
}

function boardWhere(scope: BoardScope) {
  return and(
    eq(boardChats.boardId, scope.boardId),
    eq(boardChats.workspaceId, scope.workspaceId),
    eq(boardChats.brandId, scope.brandId),
  )
}

async function findChatRow(db: Db | Tx, scope: BoardScope, chatId: string) {
  const [row] = await db
    .select()
    .from(boardChats)
    .where(and(eq(boardChats.id, chatId), boardWhere(scope)))
    .limit(1)
  return row ?? null
}

async function loadMessages(db: Db | Tx, chatId: string): Promise<BoardChatMessageView[]> {
  const rows = await db
    .select()
    .from(boardChatMessages)
    .where(eq(boardChatMessages.chatId, chatId))
    .orderBy(asc(boardChatMessages.createdAt), asc(boardChatMessages.id))
  return rows.map(toMessageView)
}

async function messageCounts(db: Db, chatIds: string[]): Promise<Map<string, number>> {
  if (chatIds.length === 0) return new Map()
  const rows = await db
    .select({ chatId: boardChatMessages.chatId, total: count() })
    .from(boardChatMessages)
    .where(inArray(boardChatMessages.chatId, chatIds))
    .groupBy(boardChatMessages.chatId)
  return new Map(rows.map((r) => [r.chatId, Number(r.total)]))
}

function toChatSummary(row: typeof boardChats.$inferSelect, messageCount: number): BoardChatSummary {
  return {
    id: row.id,
    boardId: row.boardId,
    title: row.title,
    messageCount,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

function toMessageView(row: typeof boardChatMessages.$inferSelect): BoardChatMessageView {
  return {
    id: row.id,
    chatId: row.chatId,
    role: row.role,
    authorId: row.authorId,
    authorName: row.authorName,
    text: row.text,
    payload: row.payload,
    createdAt: row.createdAt.toISOString(),
  }
}
