'use client'

// React hook coordinating Board AI polling (`startBoardAiPoller`), `More like this`, `Try again`,
// `Stop` cancellation, version switching, and auto-fitting newly created AI sections.
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'

import type { BoardEngine } from '@dazbee/editor/board'
import { AiJobRefused, AiJobStarted, BoardAi, type BoardContent, type BoardPageId } from '@dazbee/schema'

import { aiJobStarted } from '@/lib/ai-jobs.ts'
import { activeBoardJobs, type BoardAiPoller, startBoardAiPoller } from '@/lib/board/board-ai-poll.ts'
import type { BoardLink } from '@/lib/board/board-link.ts'
import { boardPath, brandPath, readJson } from '@/lib/brand-routes.ts'
import { refusalKey, refusedWords } from '@/lib/brief.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export function useBoardAi({
  workspaceId,
  brandId,
  boardId,
  content,
  activePageId,
  linkRef,
  engineRef,
}: {
  workspaceId: string
  brandId: string
  boardId: string
  content: BoardContent
  activePageId: BoardPageId
  linkRef: RefObject<BoardLink | null>
  engineRef: RefObject<BoardEngine | null>
}) {
  const t = useMessages()
  const a = t.board.ai

  const pollerRef = useRef<BoardAiPoller | null>(null)
  const pendingFitSectionRef = useRef<string | null>(null)

  const [boardAi, setBoardAi] = useState<BoardAi | null>(null)
  const [retryingTakeId, setRetryingTakeId] = useState<string | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState<string | null>(null)
  const [offscreenSectionIds, setOffscreenSectionIds] = useState<string[]>([])

  useEffect(() => {
    const poller = startBoardAiPoller({
      fetchBoardAi: async () => {
        const res = await fetch(boardPath(workspaceId, brandId, boardId, 'ai'))
        return BoardAi.parse(await readJson(res))
      },
      markWritten: async ({ takeId, jobId, callIndex }) => {
        const res = await fetch(boardPath(workspaceId, brandId, boardId, 'ai', 'takes', takeId, 'written'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jobId, callIndex }),
        })
        if (!res.ok) throw new Error(`written ${res.status}`)
      },
      onUpdate: setBoardAi,
      onWritten: () => {
        linkRef.current?.forceReconnect()
      },
    })
    pollerRef.current = poller
    return () => {
      poller.destroy()
      pollerRef.current = null
    }
  }, [workspaceId, brandId, boardId, linkRef])

  // Idle-gated camera glide once a newly started AI section lands in synced content (#493):
  // if the user moved/zoomed within the last 3s, defer glide and show a clickable edge marker instead.
  useEffect(() => {
    const target = pendingFitSectionRef.current
    if (!target) return
    if (content.sections[target]) {
      pendingFitSectionRef.current = null
      requestAnimationFrame(() => {
        const result = engineRef.current?.focusSection(target, { reason: 'arrival' })
        if (result === 'deferred') {
          setOffscreenSectionIds((prev) => (prev.includes(target) ? prev : [...prev, target]))
        }
      })
    }
  }, [content, engineRef])

  const dismissOffscreenSection = useCallback((sectionId: string) => {
    setOffscreenSectionIds((prev) => (prev.includes(sectionId) ? prev.filter((id) => id !== sectionId) : prev))
  }, [])

  const kick = (sectionId?: string) => {
    if (sectionId) pendingFitSectionRef.current = sectionId
    pollerRef.current?.kick()
    linkRef.current?.forceReconnect()
  }

  const handleMoreLikeThis = async (
    takeId: string,
  ): Promise<{ jobId: string; sectionId: string; takeIds: string[]; takeName: string } | null> => {
    const take = linkRef.current?.state().content.pictures[takeId]
    if (!take?.assetId || aiBusy) return null
    setAiBusy(true)
    setAiError(null)
    try {
      // Tree layout (#493): More like this always branches into a new child section to the right.
      const sectionId = crypto.randomUUID()
      const takeIds = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
      const res = await fetch(boardPath(workspaceId, brandId, boardId, 'ai', 'jobs'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'more-like-this',
          pageId: activePageId,
          sectionId,
          besideId: takeId,
          takeIds,
          likedAssetId: take.assetId,
          words: take.ai?.prompt?.trim() || take.name.trim() || a.moreLikeThis,
          pictures: [],
          size: { width: take.width, height: take.height },
        }),
      })
      if (!res.ok) {
        const body: unknown = await res.json().catch(() => null)
        const refusal = AiJobRefused.safeParse(body).data?.refusal ?? null
        setAiError(refusedWords(refusalKey(refusal), t) ?? a.startedError)
        return null
      }
      const started = AiJobStarted.safeParse(await res.json().catch(() => null))
      aiJobStarted()
      kick(sectionId)
      return started.success ? { jobId: started.data.job, sectionId, takeIds, takeName: take.name } : null
    } catch {
      setAiError(a.startedError)
      return null
    } finally {
      setAiBusy(false)
    }
  }

  const handleTryAgain = async (takeId: string) => {
    if (retryingTakeId) return
    setRetryingTakeId(takeId)
    setAiError(null)
    try {
      const res = await fetch(boardPath(workspaceId, brandId, boardId, 'ai', 'jobs'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'try-again', takeId }),
      })
      if (!res.ok) {
        const body: unknown = await res.json().catch(() => null)
        const refusal = AiJobRefused.safeParse(body).data?.refusal ?? null
        setAiError(refusedWords(refusalKey(refusal), t) ?? a.startedError)
        return
      }
      aiJobStarted()
      kick()
    } catch {
      setAiError(a.startedError)
    } finally {
      setRetryingTakeId(null)
    }
  }

  const handleStopJob = async (jobId: string) => {
    try {
      await fetch(brandPath(workspaceId, brandId, 'ai', 'jobs', jobId, 'cancel'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
      kick()
    } catch {
      setAiError(a.startedError)
    }
  }

  const handleSelectVersion = (takeId: string, assetId: string) => {
    linkRef.current?.edit([{ op: 'set', value: { part: 'picture', id: takeId, key: 'assetId' }, to: assetId }])
  }

  return {
    boardAi,
    activeJobs: boardAi ? activeBoardJobs(boardAi) : [],
    retryingTakeId,
    aiBusy,
    aiError,
    setAiError,
    offscreenSectionIds,
    dismissOffscreenSection,
    kick,
    handleMoreLikeThis,
    handleTryAgain,
    handleStopJob,
    handleSelectVersion,
  }
}
