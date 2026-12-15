'use client'

// Full-screen Board stage (`mocks/04-board`, Spec B #491): mounts `@dazbee/editor/board` CanvasKit
// WebGL canvas beside the right-docked `360px` Board Chat panel (or centred chat on an empty board),
// with canvas-only Refine painting and full action logging into the chat thread.
import { useRouter } from 'next/navigation'
import { type DragEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  commentPlace,
  connectableWorldBoxes,
  hitTestBoard,
  itemsOnPage,
  sectionBoxes,
  sectionNameAt,
} from '@dazbee/editor/board'
import { toWorld } from '@dazbee/editor/camera'
import { type Access, type BoardContent, type BoardPageId, defaultBoardPageId, type Point } from '@dazbee/schema'

import { BoardChatEmpty } from '@/components/board/chat/board-chat-empty.tsx'
import { BoardChatCollapsedPill, BoardChatPanel } from '@/components/board/chat/board-chat-panel.tsx'
import { useBoardStageChat } from '@/components/board/chat/use-board-stage-chat.ts'
import { useBrandProducts } from '@/components/board/chat/use-brand-products.ts'
import { AiNote } from '@/components/ui/ai-note.tsx'
import { takeArrivalPercent } from '@/lib/board/board-ai-poll.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { AddPicturePanel } from './add-picture-panel.tsx'
import { BoardContextMenu } from './board-context-menu.tsx'
import { BoardOffscreenMarkers } from './board-offscreen-markers.tsx'
import { BoardOverlays } from './board-overlays.tsx'
import { BoardPagesPill } from './board-pages-panel.tsx'
import { pictureFiles } from './board-paste.ts'
import { BoardShortcutsList } from './board-shortcuts-list.tsx'
import { BoardStatusBanners } from './board-status-banners.tsx'
import { BoardToolRail } from './board-tool-rail.tsx'
import { BoardTopBar } from './board-top-bar.tsx'
import { MakeEditableDialog } from './make-editable-dialog.tsx'
import { RefineOverlay } from './refine-overlay.tsx'
import { useBoardAi } from './use-board-ai.ts'
import { useBoardController, withRemotePreviews } from './use-board-controller.ts'

export function BoardStage({
  workspaceId,
  brandId,
  brandName,
  boardId,
  boardName,
  projectId,
  projectName,
  projectHasBrief = false,
  initialContent,
  initialAccess,
  syncUrl,
  userName,
  initialSectionId,
  rail,
}: {
  workspaceId: string
  brandId: string
  brandName: string
  boardId: string
  boardName: string
  projectId: string | null
  projectName: string | null
  projectHasBrief?: boolean
  initialContent: BoardContent
  initialAccess: Access
  syncUrl: string
  userName: string
  initialSectionId?: string | undefined
  rail: ReactNode
}) {
  const b = useMessages().board
  const router = useRouter()

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [addPictureOpen, setAddPictureOpen] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [aiNotice, setAiNotice] = useState<string | null>(null)
  const [makeEditableIds, setMakeEditableIds] = useState<string[] | null>(null)
  const [arrivedSnapshot, setArrivedSnapshot] = useState<{ takeId: string; pageId: string } | null>(null)
  const [boardHoveredSectionId, setBoardHoveredSectionId] = useState<string | null>(null)
  const seenSnapshotsRef = useRef<Set<string>>(new Set(Object.keys(initialContent.pictures)))
  const snapshotTimerRef = useRef<number | null>(null)
  const aiNoticeTimerRef = useRef<number | null>(null)
  const tryAgainRef = useRef<(takeId: string) => void>(() => {})

  const boardScope = { workspaceId, brandId, boardId }

  const ctrl = useBoardController({
    ...boardScope,
    projectId,
    initialContent,
    initialAccess,
    syncUrl,
    userName,
    initialSectionId,
    canvasRef,
    onTryAgain: (takeId) => tryAgainRef.current(takeId),
    onOpenDesign: (designId) => router.push(brandPath(workspaceId, brandId, 'designs', designId)),
    onHoverSection: setBoardHoveredSectionId,
  })

  const { linkState, engineSnap, engineRef, linkRef, canEdit, actions } = ctrl
  const activeContent = useMemo(
    () => withRemotePreviews(linkState.content, linkState.remotePreviews),
    [linkState.content, linkState.remotePreviews],
  )
  const ai = useBoardAi({ ...boardScope, content: activeContent, activePageId: engineSnap.pageId, linkRef, engineRef })

  const viewMiddle = (): Point => {
    const shown = engineRef.current?.snapshot()
    return shown
      ? toWorld(shown.camera, { x: shown.viewport.width / 2, y: shown.viewport.height / 2 })
      : { x: 160, y: 160 }
  }

  const brandProducts = useBrandProducts({ workspaceId, brandId })

  const stageChat = useBoardStageChat({
    ...boardScope,
    projectHasBrief,
    activePageId: engineSnap.pageId,
    activeContent,
    viewMiddle,
    addStickyNoteAt: actions.addStickyNoteAt,
    onJobStarted: (sectionId) => ai.kick(sectionId),
    onMoreLikeThisStart: ai.handleMoreLikeThis,
    onTryAgainStart: ai.handleTryAgain,
  })
  tryAgainRef.current = stageChat.handleTryAgain

  const activePageItems = useMemo(
    () => itemsOnPage(activeContent, engineSnap.pageId),
    [activeContent, engineSnap.pageId],
  )

  const tellAiNotice = useCallback((message: string) => {
    setAiNotice(message)
    if (aiNoticeTimerRef.current !== null) window.clearTimeout(aiNoticeTimerRef.current)
    aiNoticeTimerRef.current = window.setTimeout(() => {
      aiNoticeTimerRef.current = null
      setAiNotice((prev) => (prev === message ? null : prev))
    }, 4000)
  }, [])

  useEffect(
    () => () => {
      if (snapshotTimerRef.current !== null) window.clearTimeout(snapshotTimerRef.current)
      if (aiNoticeTimerRef.current !== null) window.clearTimeout(aiNoticeTimerRef.current)
    },
    [],
  )

  useEffect(() => {
    const arrivals = new Map<string, number>()
    for (const id of Object.keys(linkState.content.pictures)) {
      const percent = takeArrivalPercent(ai.boardAi, id)
      if (percent !== null) arrivals.set(id, percent)
    }
    engineRef.current?.setShown({
      presences: linkState.presences,
      arrivals,
      retryingTakeId: ai.retryingTakeId,
      openCommentId: ctrl.openCommentId,
      pendingCommentAt: ctrl.pendingCommentAt,
      canEdit,
      words: {
        waiting: b.items.waiting,
        failed: b.items.failed,
        tryAgain: b.ai.tryAgain,
        retrying: b.ai.retrying,
        openDesign: b.items.openDesign,
        newNote: b.items.newNotePlaceholder,
        newText: b.items.newTextPlaceholder,
        version: (n) => format(b.ai.versionLabel, { n }),
      },
    })
  }, [
    engineRef,
    linkState.presences,
    linkState.content,
    ai.boardAi,
    ai.retryingTakeId,
    ctrl.openCommentId,
    ctrl.pendingCommentAt,
    canEdit,
    b,
  ])

  useEffect(() => {
    for (const [id, tk] of Object.entries(linkState.content.pictures)) {
      if (seenSnapshotsRef.current.has(id)) continue
      seenSnapshotsRef.current.add(id)
      if (!tk.ai?.designId || tk.ai.state !== 'ready') continue
      const pageId = tk.pageId ?? defaultBoardPageId(linkState.content)
      setArrivedSnapshot({ takeId: id, pageId })
      if (snapshotTimerRef.current !== null) window.clearTimeout(snapshotTimerRef.current)
      snapshotTimerRef.current = window.setTimeout(() => {
        snapshotTimerRef.current = null
        setArrivedSnapshot((prev) => (prev?.takeId === id ? null : prev))
      }, 7000)
      break
    }
  }, [linkState.content])

  useEffect(() => {
    if (engineSnap.tool !== 'picture') return
    setAddPictureOpen(true)
    engineRef.current?.setTool('select')
  }, [engineSnap.tool, engineRef])

  const refiningActive = Boolean(
    stageChat.refineTakeId &&
    ai.boardAi?.refines.some(
      (ref) =>
        ref.takeId === stageChat.refineTakeId && !ref.resultAssetId && ai.activeJobs.some((j) => j.jobId === ref.jobId),
    ),
  )

  const pageEmpty =
    activePageItems.pictures.length === 0 &&
    activePageItems.notes.length === 0 &&
    activePageItems.sections.length === 0 &&
    !activePageItems.comments.some(([, c]) => !c.parentId && !c.resolved)

  const showCentredChat =
    pageEmpty &&
    stageChat.chat.loaded &&
    stageChat.chat.messages.length === 0 &&
    !addPictureOpen &&
    !linkState.endReason
  const showDockedChat = !showCentredChat && stageChat.chatOpen

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragOver(false)
    const files = pictureFiles(event.dataTransfer)
    if (!canEdit || files.length === 0) return
    const world = engineRef.current?.worldFromClient(event.clientX, event.clientY) ?? { x: 160, y: 160 }
    void actions.uploadPicturesAt(files, world)
  }

  const handleSelectComment = (commentId: string, pageId: BoardPageId) => {
    const comment = activeContent.comments[commentId]
    const engine = engineRef.current
    if (!comment || !engine) return
    if (pageId !== engine.snapshot().pageId) engine.setPage(pageId)
    const targetPage = itemsOnPage(activeContent, pageId)
    const pinWorld = commentPlace(comment, connectableWorldBoxes(targetPage))
    const { camera, viewport } = engine.snapshot()
    const zoom = Math.max(camera.zoom, 0.75)
    engine.setCamera({
      zoom,
      x: viewport.width * 0.42 - pinWorld.x * zoom,
      y: viewport.height * 0.48 - pinWorld.y * zoom,
    })
    ctrl.setPendingCommentAt(null)
    ctrl.setOpenCommentId(commentId)
  }

  const handleToggleResolveComment = (commentId: string, resolved: boolean) => {
    actions.toggleResolve(commentId, resolved)
    if (resolved && ctrl.openCommentId === commentId) ctrl.setOpenCommentId(null)
  }

  return (
    <div className="studio-workspace relative flex h-dvh w-full overflow-hidden bg-bg text-text">
      {rail}

      <div
        className="relative min-w-0 flex-1 overflow-hidden bg-bg"
        onDragOver={(event) => {
          if (!canEdit || !event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false)
        }}
        onDrop={handleDrop}
      >
        <div className="size-full">
          <BoardContextMenu
            engineRef={engineRef}
            commands={ctrl.commandsRef}
            content={activeContent}
            pageId={engineSnap.pageId}
            canEdit={canEdit}
            onMoveToPage={actions.moveSelectionToPage}
          >
            <canvas
              ref={canvasRef}
              data-testid="board-canvas"
              onDoubleClick={(event) => {
                if (!canEdit || !engineRef.current) return
                const world = engineRef.current.worldFromClient(event.clientX, event.clientY)
                const rect = event.currentTarget.getBoundingClientRect()
                const screen = { x: event.clientX - rect.left, y: event.clientY - rect.top }
                const sections = sectionBoxes(activePageItems)
                const { camera } = engineRef.current.snapshot()
                const named = sectionNameAt(sections, camera, screen)
                if (named) {
                  ctrl.setRenamingSectionId(named)
                  return
                }
                const hit = hitTestBoard(activePageItems, world, screen, camera, sections, ctrl.openCommentId)
                if (hit?.kind === 'note') engineRef.current.editNote(hit.id, { x: event.clientX, y: event.clientY })
              }}
              className="block size-full touch-none select-none"
            />
          </BoardContextMenu>
        </div>

        <BoardOverlays
          workspaceId={workspaceId}
          brandId={brandId}
          content={activeContent}
          activePageId={engineSnap.pageId}
          cameraStore={ctrl.cameraStore}
          selectedIds={engineSnap.selectedIds}
          canEdit={canEdit}
          renamingSectionId={ctrl.renamingSectionId}
          openCommentId={ctrl.openCommentId}
          pendingCommentAt={ctrl.pendingCommentAt}
          onSelectIds={(ids) => engineRef.current?.setSelected(ids)}
          onRenameSection={actions.renameSection}
          onRenamingSection={ctrl.setRenamingSectionId}
          onCloseComment={() => ctrl.setOpenCommentId(null)}
          onCancelPendingComment={() => ctrl.setPendingCommentAt(null)}
          onPostComment={actions.postComment}
          onPostReply={actions.postReply}
          onToggleResolve={handleToggleResolveComment}
          onDeleteComment={actions.deleteComment}
          onGroupInSection={actions.groupInSection}
          onMoveSelectionToPage={actions.moveSelectionToPage}
          onToggleStar={actions.toggleStar}
          onPullColours={(id) => void actions.pullColours(id)}
          onRereadLink={(id) => void actions.rereadLink(id)}
          onReplacePicture={(id, file) => void actions.replacePicture(id, file)}
          freshSwatchId={ctrl.freshSwatchId}
          onFreshSwatchShown={ctrl.clearFreshSwatch}
          aiBusy={ai.aiBusy}
          onMoreLikeThis={(id) => void stageChat.handleMoreLikeThis(id)}
          onOpenRefine={stageChat.handleOpenRefine}
          onMakeEditable={(ids) => {
            stageChat.closeRefine()
            setMakeEditableIds(ids)
            stageChat.logMakeEditable(ids)
          }}
          onSelectVersion={ai.handleSelectVersion}
          dragging={engineSnap.dragOffset !== null}
          run={(action) => ctrl.commandsRef.current?.run(action)}
          onSectionColour={actions.sectionColour}
          onFitSection={actions.fitSection}
          onNoteSettings={actions.noteSettings}
          onConnectorSettings={actions.connectorSettings}
        />

        {showCentredChat && (
          <BoardChatEmpty
            workspaceId={workspaceId}
            brandId={brandId}
            brandName={brandName}
            boardId={boardId}
            projectName={projectName}
            projectHasBrief={projectHasBrief}
            canEdit={canEdit}
            content={activeContent}
            sending={stageChat.chat.sending}
            error={stageChat.chat.error}
            products={brandProducts.products}
            extraMentionOptions={brandProducts.mentionOptions}
            onSendMessage={stageChat.handleChatSend}
            onIdeasFromBrief={stageChat.handleIdeasFromBrief}
            onAddPicture={() => setAddPictureOpen(true)}
            onAddNote={() => engineRef.current?.setTool('note')}
          />
        )}

        {!showCentredChat && !showDockedChat && <BoardChatCollapsedPill onOpen={() => stageChat.setChatOpen(true)} />}

        <BoardOffscreenMarkers
          content={activeContent}
          pageId={engineSnap.pageId}
          cameraStore={ctrl.cameraStore}
          viewport={engineRef.current?.snapshot().viewport ?? { width: 1200, height: 800 }}
          sectionIds={ai.offscreenSectionIds}
          onFocusSection={(sectionId) => {
            ai.dismissOffscreenSection(sectionId)
            engineRef.current?.focusSection(sectionId, { reason: 'user' })
          }}
          onDismiss={ai.dismissOffscreenSection}
        />

        {dragOver && (
          <div className="pointer-events-none absolute inset-4 z-30 grid place-items-center rounded-[1.25rem] border-2 border-dashed border-accent bg-accent-soft/60 backdrop-blur-[2px]">
            <p className="rounded-full bg-bg px-4 py-2 text-small font-semibold text-accent-text shadow-panel">
              {b.items.dropHint}
            </p>
          </div>
        )}

        <BoardTopBar
          workspaceId={workspaceId}
          brandId={brandId}
          projectId={projectId}
          projectName={projectName}
          boardName={boardName}
          content={activeContent}
          status={linkState.status}
          access={linkState.access}
          pendingCount={linkState.pendingCount}
          presences={linkState.presences}
          openCommentId={ctrl.openCommentId}
          canEdit={canEdit}
          onSelectComment={handleSelectComment}
          onToggleResolveComment={handleToggleResolveComment}
        />

        {addPictureOpen && canEdit && (
          <AddPicturePanel
            {...boardScope}
            projectId={projectId}
            onAdd={(asset) => actions.addAssetAt(asset, viewMiddle())}
            onClose={() => setAddPictureOpen(false)}
          />
        )}

        <BoardToolRail
          tool={addPictureOpen ? 'picture' : engineSnap.tool}
          canEdit={canEdit}
          onPick={(next) => engineRef.current?.setTool(next)}
        />

        {canEdit && stageChat.refineTakeId && stageChat.refineTake && (
          <RefineOverlay
            workspaceId={workspaceId}
            brandId={brandId}
            take={stageChat.refineTake}
            strokes={stageChat.refineStrokes}
            generating={refiningActive}
            onStrokesChange={stageChat.setRefineStrokes}
            onSelectVersion={(assetId) => ai.handleSelectVersion(stageChat.refineTakeId ?? '', assetId)}
            onMakeNewTake={(assetId, versionNumber) => {
              if (stageChat.refineTakeId) actions.makeNewTakeFromVersion(stageChat.refineTakeId, assetId, versionNumber)
              stageChat.closeRefine()
            }}
            onClose={stageChat.closeRefine}
          />
        )}

        {canEdit && makeEditableIds && makeEditableIds.length > 0 && (
          <MakeEditableDialog
            {...boardScope}
            projectName={projectName}
            content={activeContent}
            takeIds={makeEditableIds}
            onClose={() => setMakeEditableIds(null)}
          />
        )}

        <BoardStatusBanners
          arrivedSnapshot={arrivedSnapshot}
          onShowSnapshot={() => {
            if (!arrivedSnapshot) return
            const tk = activeContent.pictures[arrivedSnapshot.takeId]
            engineRef.current?.setPage(arrivedSnapshot.pageId)
            engineRef.current?.setSelected([arrivedSnapshot.takeId])
            if (tk?.sectionId) engineRef.current?.fitSection(tk.sectionId)
            setArrivedSnapshot(null)
          }}
          endReason={linkState.endReason}
          error={ctrl.toastError ?? ai.aiError}
          aiNotice={aiNotice}
        />

        <BoardPagesPill
          workspaceId={workspaceId}
          brandId={brandId}
          content={activeContent}
          activePageId={engineSnap.pageId}
          presences={linkState.presences}
          canEdit={canEdit}
          onSelectPage={(pageId) => engineRef.current?.setPage(pageId)}
          onAddPage={actions.addPage}
          onRenamePage={actions.renamePage}
          onDuplicatePage={actions.duplicatePage}
          onReorderPage={actions.reorderPage}
          onDeletePage={actions.deletePage}
          onJumpSection={(sectionId) => engineRef.current?.fitSection(sectionId)}
          cameraStore={ctrl.cameraStore}
          onZoomIn={() => engineRef.current?.zoomIn()}
          onZoomOut={() => engineRef.current?.zoomOut()}
          onZoomFit={() => engineRef.current?.fitPage()}
          onZoomHundred={() => engineRef.current?.zoomTo(1)}
        />

        <BoardShortcutsList open={ctrl.shortcutsOpen} onClose={() => ctrl.setShortcutsOpen(false)} canEdit={canEdit} />

        <AiNote openBoardId={boardId} tell={tellAiNotice} />
      </div>

      {showDockedChat && (
        <BoardChatPanel
          workspaceId={workspaceId}
          brandId={brandId}
          brandName={brandName}
          boardId={boardId}
          projectName={projectName}
          canEdit={canEdit}
          content={activeContent}
          boardAi={ai.boardAi}
          selectedIds={engineSnap.selectedIds}
          chats={stageChat.chat.chats}
          activeChatId={stageChat.chat.activeChatId}
          messages={stageChat.chat.messages}
          sending={stageChat.chat.sending}
          error={stageChat.chat.error}
          retryingTakeId={ai.retryingTakeId}
          refineChip={stageChat.refineChip}
          products={brandProducts.products}
          extraMentionOptions={brandProducts.mentionOptions}
          highlightedSectionId={boardHoveredSectionId}
          onCollapse={() => stageChat.setChatOpen(false)}
          onNewChat={() => void stageChat.chat.createNewChat()}
          onSelectChat={(id) => void stageChat.chat.selectChat(id)}
          onSendMessage={stageChat.handleChatSend}
          onMakeFromIdea={(angle) => void stageChat.handleMakeFromIdea(angle)}
          onPutIdeaOnBoard={stageChat.handlePutIdeaOnBoard}
          onQuickPrompt={stageChat.handleQuickPrompt}
          onTryAgain={stageChat.handleTryAgain}
          onStopJob={(jobId) => void ai.handleStopJob(jobId)}
          onClearRefine={stageChat.closeRefine}
          onFocusSection={(sectionId) => {
            ai.dismissOffscreenSection(sectionId)
            engineRef.current?.focusSection(sectionId, { reason: 'user' })
          }}
          onHoverSection={(sectionId) => engineRef.current?.setHighlightedSection(sectionId)}
        />
      )}
    </div>
  )
}
