'use client'

// Orchestrates BoardStage <-> BoardChat interactions (Spec B #491): Refine painting state +
// marks PNG upload, Idea "Make 4" and "Put on board" sticky note creation, More like this and
// Try again action logging, and quick prompts.
import { useState } from 'react'

import {
  AssetSummary,
  type BoardContent,
  type BoardPageId,
  type ChatContextItem,
  type ChatNextStep,
  type IdeaAngle,
  type PickedFeedProduct,
  type Point,
} from '@dazbee/schema'

import { countBrushMarks, exportMarksPng, type RefineStroke } from '@/lib/board/refine-marks.ts'
import { brandPath, readJson } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import type { ChatComposerSubmit } from './chat-composer.tsx'
import { useBoardChat } from './use-board-chat.ts'

export function useBoardStageChat({
  workspaceId,
  brandId,
  boardId,
  projectHasBrief,
  activePageId,
  activeContent,
  viewMiddle,
  addStickyNoteAt,
  onJobStarted,
  onMoreLikeThisStart,
  onTryAgainStart,
}: {
  workspaceId: string
  brandId: string
  boardId: string
  projectHasBrief: boolean
  activePageId: BoardPageId
  activeContent: BoardContent
  viewMiddle: () => Point
  addStickyNoteAt: (text: string, at: Point) => string | null
  onJobStarted: (sectionId?: string) => void
  onMoreLikeThisStart: (
    takeId: string,
  ) => Promise<{ jobId: string; sectionId: string; takeIds: string[]; takeName: string } | null>
  onTryAgainStart: (takeId: string) => Promise<void>
}) {
  const b = useMessages().board
  const [chatOpen, setChatOpen] = useState(true)
  const [refineTakeId, setRefineTakeId] = useState<string | null>(null)
  const [refineStrokes, setRefineStrokes] = useState<RefineStroke[]>([])

  const chat = useBoardChat({ workspaceId, brandId, boardId, onJobStarted })
  const refineTake = refineTakeId ? activeContent.pictures[refineTakeId] : undefined

  const closeRefine = () => {
    setRefineTakeId(null)
    setRefineStrokes([])
  }

  const handleOpenRefine = (takeId: string) => {
    const pic = activeContent.pictures[takeId]
    setRefineTakeId(takeId)
    setRefineStrokes([])
    setChatOpen(true)
    void chat.logAction({
      action: 'refine_opened',
      text: format(b.chat.logRefineOpened, { name: pic?.name || 'Take' }),
      meta: { takeId },
    })
  }

  const handleMoreLikeThis = async (takeId: string) => {
    setChatOpen(true)
    const started = await onMoreLikeThisStart(takeId)
    if (!started) return
    void chat.logAction({
      action: 'more_like_this',
      text: format(b.chat.logMoreLikeThis, { name: started.takeName || 'Take' }),
      job: {
        jobId: started.jobId,
        kind: 'more-like-this',
        sectionId: started.sectionId,
        takeId,
        takeIds: started.takeIds,
        title: `More like ${started.takeName || 'Take'}`,
      },
      meta: { takeId, sectionId: started.sectionId },
    })
  }

  const handleTryAgain = (takeId: string) => {
    const pic = activeContent.pictures[takeId]
    void chat.logAction({
      action: 'try_again',
      text: format(b.chat.logTryAgain, { name: pic?.name || 'Take' }),
      meta: { takeId },
    })
    void onTryAgainStart(takeId)
  }

  const handleChatSend = async ({ text, size, context, pictures, product }: ChatComposerSubmit): Promise<boolean> => {
    const finalContext: ChatContextItem[] = [...context]
    if (refineTakeId && refineTake) {
      if (countBrushMarks(refineStrokes) > 0) {
        const png = await exportMarksPng(refineStrokes, refineTake.width, refineTake.height)
        if (png) {
          const uploadRes = await fetch(brandPath(workspaceId, brandId, 'ai', 'parts'), {
            method: 'POST',
            headers: { 'content-type': 'image/png' },
            body: png,
          })
          const uploaded = AssetSummary.parse(await readJson(uploadRes))
          finalContext.unshift({
            kind: 'marks',
            takeId: refineTakeId,
            marksAssetId: uploaded.id,
            label: format(b.chat.paintedArea, { name: refineTake.name }),
          })
        }
      } else {
        finalContext.unshift({
          kind: 'take',
          id: refineTakeId,
          label: refineTake.name,
          ...(refineTake.assetId ? { assetId: refineTake.assetId } : {}),
          width: refineTake.width,
          height: refineTake.height,
        })
      }
    }

    const res = await chat.sendMessage({
      text,
      size,
      context: finalContext,
      pictures,
      ...(product ? { product } : {}),
      pageId: activePageId,
    })
    if (res && refineTakeId) closeRefine()
    return Boolean(res)
  }

  const handleMakeFromIdea = async (angle: IdeaAngle, product?: PickedFeedProduct) => {
    await chat.sendMessage({
      text: format(b.chat.logPickedIdea, { title: angle.title }),
      pageId: activePageId,
      ...(product ? { product } : {}),
      directAction: { kind: 'make_takes', words: angle.title, angle },
    })
  }

  const handlePutIdeaOnBoard = (angle: IdeaAngle) => {
    const lines = [
      angle.title,
      angle.audience ? `${b.chat.forLabel}: ${angle.audience}` : '',
      angle.pain ? `${b.chat.painLabel}: ${angle.pain}` : '',
      angle.hook ? `${b.chat.hookLabel}: “${angle.hook}”` : '',
      angle.offer ? `${b.chat.offerLabel}: ${angle.offer}` : '',
    ].filter(Boolean)
    const noteId = addStickyNoteAt(lines.join('\n'), viewMiddle())
    void chat.logAction({
      action: 'put_on_board',
      text: format(b.chat.logPutOnBoard, { title: angle.title }),
      meta: { ...(noteId ? { noteId } : {}), ideaTitle: angle.title },
    })
  }

  const handleIdeasFromBrief = () => {
    void chat.sendMessage({
      text: projectHasBrief ? b.chat.ideasFromBrief : b.chat.getSixIdeas,
      pageId: activePageId,
      directAction: { kind: 'write_ideas', words: projectHasBrief ? '' : 'Write 6 ad angles for this brand' },
    })
  }

  const handleQuickPrompt = (prompt: string, step?: ChatNextStep, product?: PickedFeedProduct) => {
    void chat.sendMessage({
      text: prompt,
      pageId: activePageId,
      ...(product ? { product } : {}),
      ...(step?.tool === 'write_ideas' ? { directAction: { kind: 'write_ideas', words: prompt } } : {}),
    })
  }

  const logMakeEditable = (ids: string[]) => {
    const first = ids[0] ? activeContent.pictures[ids[0]] : undefined
    void chat.logAction({
      action: 'make_editable',
      text: format(b.chat.logMakeEditable, { name: first?.name || 'Take' }),
      meta: { ...(ids[0] ? { takeId: ids[0] } : {}) },
    })
  }

  const refineChip =
    refineTakeId && refineTake
      ? { takeId: refineTakeId, takeName: refineTake.name, markCount: countBrushMarks(refineStrokes) }
      : null

  return {
    chat,
    chatOpen,
    setChatOpen,
    refineTakeId,
    refineTake,
    refineStrokes,
    setRefineStrokes,
    refineChip,
    closeRefine,
    handleOpenRefine,
    handleMoreLikeThis,
    handleTryAgain,
    handleChatSend,
    handleMakeFromIdea,
    handlePutIdeaOnBoard,
    handleIdeasFromBrief,
    handleQuickPrompt,
    logMakeEditable,
  }
}
