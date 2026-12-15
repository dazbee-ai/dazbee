// Server-only API calls for Board chats (Spec B, #489). Every response is parsed through `@dazbee/schema`.
import 'server-only'

import {
  type AiJobRefusal,
  AiJobRefused,
  BoardChatDetail,
  BoardChatListResponse,
  BoardChatMessageView,
  BoardChatSummary,
  type CreateBoardChat,
  type LogBoardChatAction,
  type SeedBoardChatFromHome,
  type SendBoardChatMessage,
  SendBoardChatMessageResponse,
} from '@dazbee/schema'

import { ApiFailure, brandRoot, call, type CallOptions } from './api.ts'

/** Result of sending a chat message: the saved pair or a structured AI refusal. */
export type BoardChatSendResult =
  | { ok: true; data: SendBoardChatMessageResponse }
  | { ok: false; status: number; error: string; refusal: AiJobRefusal | null }

export const listBoardChats = (
  workspaceId: string,
  brandId: string,
  boardId: string,
  options: CallOptions = { signIn: false },
) => call(BoardChatListResponse, chatsApiPath(workspaceId, brandId, boardId), undefined, options)

export const createBoardChat = (
  workspaceId: string,
  brandId: string,
  boardId: string,
  input: CreateBoardChat = {},
  options: CallOptions = { signIn: false },
) => call(BoardChatSummary, chatsApiPath(workspaceId, brandId, boardId), { method: 'POST', body: input }, options)

export const getBoardChat = (
  workspaceId: string,
  brandId: string,
  boardId: string,
  chatId: string,
  options: CallOptions = { signIn: false },
) =>
  call(
    BoardChatDetail,
    `${chatsApiPath(workspaceId, brandId, boardId)}/${encodeURIComponent(chatId)}`,
    undefined,
    options,
  )

export async function sendBoardChatMessage(
  workspaceId: string,
  brandId: string,
  boardId: string,
  chatId: string,
  input: SendBoardChatMessage,
  options: CallOptions = { signIn: false },
): Promise<BoardChatSendResult> {
  try {
    const data = await call(
      SendBoardChatMessageResponse,
      `${chatsApiPath(workspaceId, brandId, boardId)}/${encodeURIComponent(chatId)}/messages`,
      { method: 'POST', body: input },
      options,
    )
    return { ok: true, data }
  } catch (e) {
    if (!(e instanceof ApiFailure) || (e.status >= 500 && e.status !== 503)) throw e
    const refusal = AiJobRefused.safeParse(e.body).data?.refusal ?? null
    return { ok: false, status: e.status, error: e.message, refusal }
  }
}

export const logBoardChatAction = (
  workspaceId: string,
  brandId: string,
  boardId: string,
  chatId: string,
  input: LogBoardChatAction,
  options: CallOptions = { signIn: false },
) =>
  call(
    BoardChatMessageView,
    `${chatsApiPath(workspaceId, brandId, boardId)}/${encodeURIComponent(chatId)}/logs`,
    { method: 'POST', body: input },
    options,
  )

export const seedBoardChatFromHome = (
  workspaceId: string,
  brandId: string,
  boardId: string,
  input: SeedBoardChatFromHome,
  options: CallOptions = { signIn: false },
) =>
  call(
    BoardChatDetail,
    `${chatsApiPath(workspaceId, brandId, boardId)}/seed-home`,
    { method: 'POST', body: input },
    options,
  )

function chatsApiPath(workspaceId: string, brandId: string, boardId: string) {
  return `${brandRoot(workspaceId, brandId)}/boards/${encodeURIComponent(boardId)}/chats`
}
