'use client'

// Client state hook for persistent Board chats (Spec B, #491): loads chat history, switches
// threads, creates new chats, sends messages (triggering immediate Board AI job polling on
// picture tools), and appends board-side action logs.
import { useCallback, useEffect, useRef, useState } from 'react'

import {
  AiJobRefused,
  BoardChatDetail,
  BoardChatListResponse,
  BoardChatMessageView,
  BoardChatSummary,
  type LogBoardChatAction,
  type SendBoardChatMessage,
  SendBoardChatMessageResponse,
} from '@dazbee/schema'

import { aiJobStarted } from '@/lib/ai-jobs.ts'
import { boardPath, readJson } from '@/lib/brand-routes.ts'
import { refusalKey, refusedWords } from '@/lib/brief.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export function useBoardChat({
  workspaceId,
  brandId,
  boardId,
  onJobStarted,
}: {
  workspaceId: string
  brandId: string
  boardId: string
  onJobStarted: (sectionId?: string) => void
}) {
  const t = useMessages()
  const [loaded, setLoaded] = useState(false)
  const [chats, setChats] = useState<BoardChatSummary[]>([])
  const [activeChatId, setActiveChatId] = useState<string | null>(null)
  const [messages, setMessages] = useState<BoardChatMessageView[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const activeChatIdRef = useRef<string | null>(null)
  activeChatIdRef.current = activeChatId

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(boardPath(workspaceId, brandId, boardId, 'chats'))
      if (!res.ok) return
      const parsed = BoardChatListResponse.parse(await readJson(res))
      setChats(parsed.chats)
      if (parsed.activeChat) {
        setActiveChatId(parsed.activeChat.chat.id)
        setMessages(parsed.activeChat.messages)
      } else {
        setActiveChatId(null)
        setMessages([])
      }
    } finally {
      setLoaded(true)
    }
  }, [workspaceId, brandId, boardId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const createNewChat = useCallback(async (): Promise<BoardChatSummary | null> => {
    setError(null)
    try {
      const res = await fetch(boardPath(workspaceId, brandId, boardId, 'chats'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
      if (!res.ok) return null
      const created = BoardChatSummary.parse(await readJson(res))
      setChats((prev) => [created, ...prev.filter((c) => c.id !== created.id)])
      setActiveChatId(created.id)
      setMessages([])
      return created
    } catch {
      return null
    }
  }, [workspaceId, brandId, boardId])

  const selectChat = useCallback(
    async (chatId: string) => {
      setError(null)
      try {
        const res = await fetch(boardPath(workspaceId, brandId, boardId, 'chats', chatId))
        if (!res.ok) return
        const detail = BoardChatDetail.parse(await readJson(res))
        setActiveChatId(detail.chat.id)
        setMessages(detail.messages)
      } catch {
        setError(t.board.chat.sendError)
      }
    },
    [workspaceId, brandId, boardId, t],
  )

  const ensureChatId = useCallback(async (): Promise<string | null> => {
    if (activeChatIdRef.current) return activeChatIdRef.current
    const created = await createNewChat()
    return created?.id ?? null
  }, [createNewChat])

  const sendMessage = useCallback(
    async (payload: SendBoardChatMessage): Promise<SendBoardChatMessageResponse | null> => {
      if (sending) return null
      setSending(true)
      setError(null)
      try {
        const chatId = await ensureChatId()
        if (!chatId) {
          setError(t.board.chat.sendError)
          return null
        }
        const res = await fetch(boardPath(workspaceId, brandId, boardId, 'chats', chatId, 'messages'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        })
        if (!res.ok) {
          const body: unknown = await res.json().catch(() => null)
          const refusal = AiJobRefused.safeParse(body).data?.refusal ?? null
          setError(refusal ? (refusedWords(refusalKey(refusal), t) ?? t.board.chat.sendError) : t.board.chat.sendError)
          return null
        }
        const data = SendBoardChatMessageResponse.parse(await readJson(res))
        setChats((prev) => [data.chat, ...prev.filter((c) => c.id !== data.chat.id)])
        setActiveChatId(data.chat.id)
        setMessages((prev) => [...prev, data.userMessage, data.assistantMessage])
        const job = data.assistantMessage.payload.job
        if (job) {
          aiJobStarted()
          onJobStarted(job.sectionId)
        }
        return data
      } catch {
        setError(t.board.chat.sendError)
        return null
      } finally {
        setSending(false)
      }
    },
    [sending, ensureChatId, workspaceId, brandId, boardId, t, onJobStarted],
  )

  const logAction = useCallback(
    async (input: LogBoardChatAction) => {
      try {
        const targetId = activeChatIdRef.current ?? 'active'
        const res = await fetch(boardPath(workspaceId, brandId, boardId, 'chats', targetId, 'logs'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(input),
        })
        if (!res.ok) return
        const logged = BoardChatMessageView.parse(await readJson(res))
        if (!activeChatIdRef.current) {
          setActiveChatId(logged.chatId)
          void refresh()
        } else {
          setMessages((prev) => [...prev, logged])
        }
      } catch {
        // Action logs are non-blocking telemetry into the chat thread.
      }
    },
    [workspaceId, brandId, boardId, refresh],
  )

  return {
    loaded,
    chats,
    activeChatId,
    messages,
    sending,
    error,
    clearError: () => setError(null),
    refresh,
    createNewChat,
    selectChat,
    sendMessage,
    logAction,
  }
}
