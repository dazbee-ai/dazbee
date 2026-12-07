'use client'

// Full-screen Board stage (`mocks/04-board`): mounts `@dazbee/editor/board` CanvasKit WebGL
// canvas and `openBoardLink` real-time sync via `useBoardController`, rendering the top bar,
// 7-tool rail, the panels that stay HTML, bottom-end Board Pages pill/panel, and drag-drop upload zone.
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

import { AiNote } from '@/components/ui/ai-note.tsx'
import { Button } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { CameraIcon, WarningCircleIcon } from '@/components/ui/icons.tsx'
import { takeArrivalPercent } from '@/lib/board/board-ai-poll.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { AddPicturePanel } from './add-picture-panel.tsx'
import { BoardContextMenu } from './board-context-menu.tsx'
import { BoardOverlays } from './board-overlays.tsx'
import { BoardPagesPill } from './board-pages-panel.tsx'
import { pictureFiles } from './board-paste.ts'
import { BoardProgressPill } from './board-progress-pill.tsx'
import { BoardShortcutsList } from './board-shortcuts-list.tsx'
import { BoardToolRail } from './board-tool-rail.tsx'
import { BoardTopBar } from './board-top-bar.tsx'
import { MakeEditableDialog } from './make-editable-dialog.tsx'
import { NewRoundBar } from './new-round-bar.tsx'
import { RefineOverlay } from './refine-overlay.tsx'
import { ResizePanel } from './resize-panel.tsx'
import { useBoardAi } from './use-board-ai.ts'
import { useBoardController, withRemotePreviews } from './use-board-controller.ts'

export function BoardStage({
  workspaceId,
  brandId,
  boardId,
  boardName,
  projectId,
  projectName,
  initialContent,
  initialAccess,
  syncUrl,
  userName,
  initialSectionId,
  fromHome = false,
  rail,
}: {
  workspaceId: string
  brandId: string
  boardId: string
  boardName: string
  projectId: string | null
  projectName: string | null
  initialContent: BoardContent
  initialAccess: Access
  syncUrl: string
  userName: string
  initialSectionId?: string | undefined
  /** Whether it was opened by sending a round from Home, which its progress pill says. */
  fromHome?: boolean
  rail: ReactNode
}) {
  const t = useMessages()
  const b = t.board
  const router = useRouter()

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [addPictureOpen, setAddPictureOpen] = useState(false)

  const [dragOver, setDragOver] = useState(false)
  const [aiNotice, setAiNotice] = useState<string | null>(null)
  const [refineTakeId, setRefineTakeId] = useState<string | null>(null)
  const [resizeTakeId, setResizeTakeId] = useState<string | null>(null)
  const [makeEditableIds, setMakeEditableIds] = useState<string[] | null>(null)
  const [arrivedSnapshot, setArrivedSnapshot] = useState<{ takeId: string; pageId: string } | null>(null)
  const seenSnapshotsRef = useRef<Set<string>>(new Set(Object.keys(initialContent.pictures)))
  const snapshotTimerRef = useRef<number | null>(null)
  const aiNoticeTimerRef = useRef<number | null>(null)

  const aiRef = useRef<ReturnType<typeof useBoardAi> | null>(null)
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
    onTryAgain: (takeId) => void aiRef.current?.handleTryAgain(takeId),
    onOpenDesign: (designId) => router.push(brandPath(workspaceId, brandId, 'designs', designId)),
  })

  const { linkState, engineSnap, engineRef, linkRef, canEdit, actions } = ctrl
  const activeContent = useMemo(
    () => withRemotePreviews(linkState.content, linkState.remotePreviews),
    [linkState.content, linkState.remotePreviews],
  )
  const ai = useBoardAi({ ...boardScope, content: activeContent, activePageId: engineSnap.pageId, linkRef, engineRef })
  aiRef.current = ai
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
  const onlyPicked = engineSnap.selectedIds.length === 1 ? engineSnap.selectedIds[0] : undefined
  const pickedSectionId = onlyPicked && activeContent.sections[onlyPicked] ? onlyPicked : null

  // What the canvas shows beside the board's content: other people, each take's progress, what is open, and its words.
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
  const refineTake = refineTakeId ? activeContent.pictures[refineTakeId] : undefined
  const resizeTake = resizeTakeId ? activeContent.pictures[resizeTakeId] : undefined

  // Detect live snapshots arriving from the Editor while this board is open (new ready takes linked to a design).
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
  const refiningActive = Boolean(
    refineTakeId &&
    ai.boardAi?.refines.some(
      (ref) => ref.takeId === refineTakeId && !ref.resultAssetId && ai.activeJobs.some((j) => j.jobId === ref.jobId),
    ),
  )
  const pageEmpty =
    activePageItems.pictures.length === 0 &&
    activePageItems.notes.length === 0 &&
    activePageItems.sections.length === 0 &&
    !activePageItems.comments.some(([, c]) => !c.parentId && !c.resolved)

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragOver(false)
    const files = pictureFiles(event.dataTransfer)
    if (!canEdit || files.length === 0) return
    const world = engineRef.current?.worldFromClient(event.clientX, event.clientY) ?? { x: 160, y: 160 }
    void actions.uploadPicturesAt(files, world)
  }

  /** The middle of the view, in world units: where the Add picture panel puts a picture. */
  const viewMiddle = (): Point => {
    const shown = engineRef.current?.snapshot()
    return shown
      ? toWorld(shown.camera, { x: shown.viewport.width / 2, y: shown.viewport.height / 2 })
      : { x: 160, y: 160 }
  }

  // The picture tool, by the toolbar or I, opens the Add picture panel; the canvas goes back to Select.
  useEffect(() => {
    if (engineSnap.tool !== 'picture') return
    setAddPictureOpen(true)
    engineRef.current?.setTool('select')
  }, [engineSnap.tool, engineRef])

  /** Pans to a comment's pin (switching page if needed) and opens its anchored thread popover. */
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

  /** Toggles resolve on a comment, closing its open thread popover when resolving so the pin clears. */
  const handleToggleResolveComment = (commentId: string, resolved: boolean) => {
    actions.toggleResolve(commentId, resolved)
    if (resolved && ctrl.openCommentId === commentId) ctrl.setOpenCommentId(null)
  }

  return (
    <div className="relative flex h-dvh w-full overflow-hidden bg-bg text-text">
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
        {/* The canvas alone in its box: a note's typing field goes beside it, and a press here keeps that field's focus. */}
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
          onMoreLikeThis={(id) => void ai.handleMoreLikeThis(id)}
          onOpenRefine={(id) => {
            setResizeTakeId(null)
            setRefineTakeId(id)
          }}
          onOpenResize={(id) => {
            setRefineTakeId(null)
            setResizeTakeId(id)
          }}
          onMakeEditable={(ids) => {
            setRefineTakeId(null)
            setResizeTakeId(null)
            setMakeEditableIds(ids)
          }}
          onSelectVersion={ai.handleSelectVersion}
          dragging={engineSnap.dragOffset !== null}
          run={(action) => ctrl.commandsRef.current?.run(action)}
          onSectionColour={actions.sectionColour}
          onFitSection={actions.fitSection}
          onNoteSettings={actions.noteSettings}
          onConnectorSettings={actions.connectorSettings}
        />

        {pageEmpty && !linkState.endReason && (
          <div
            role="status"
            data-testid="board-empty-page"
            className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 pb-28"
          >
            <EmptyState art="board" title={b.empty.title} line={canEdit ? b.empty.line : b.empty.reviewerLine} />
          </div>
        )}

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

        <BoardProgressPill jobs={ai.activeJobs} canEdit={canEdit} fromHome={fromHome} onStop={ai.handleStopJob} />

        {canEdit && (engineSnap.selectedIds.length === 0 || pickedSectionId) && !refineTakeId && !resizeTakeId && (
          <NewRoundBar
            {...boardScope}
            activePageId={engineSnap.pageId}
            pickedSection={
              pickedSectionId
                ? { id: pickedSectionId, title: activeContent.sections[pickedSectionId]?.title ?? '' }
                : null
            }
            onRoundStarted={(sectionId) => ai.kick(sectionId)}
          />
        )}

        {canEdit && refineTakeId && refineTake && (
          <RefineOverlay
            {...boardScope}
            takeId={refineTakeId}
            take={refineTake}
            generating={refiningActive}
            onSelectVersion={(assetId) => ai.handleSelectVersion(refineTakeId, assetId)}
            onMakeNewTake={(assetId, versionNumber) => {
              actions.makeNewTakeFromVersion(refineTakeId, assetId, versionNumber)
              setRefineTakeId(null)
            }}
            onRefineStarted={() => ai.kick()}
            onClose={() => setRefineTakeId(null)}
          />
        )}

        {canEdit && resizeTakeId && resizeTake && (
          <ResizePanel
            {...boardScope}
            activePageId={engineSnap.pageId}
            takeId={resizeTakeId}
            take={resizeTake}
            onResizeStarted={(sectionId) => ai.kick(sectionId)}
            onClose={() => setResizeTakeId(null)}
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

        {arrivedSnapshot && (
          <div
            role="status"
            data-testid="board-snapshot-arrived"
            className="toast-in absolute inset-x-0 top-17 z-30 mx-auto flex w-fit items-center gap-2.5 rounded-full border border-line-strong bg-bg py-1.5 ps-3 pe-1.5 text-[0.78125rem] text-text"
          >
            <CameraIcon size={14} aria-hidden className="text-accent-text" />
            <span>{b.makeEditable.snapshotArrived}</span>
            <button
              type="button"
              onClick={() => {
                const tk = activeContent.pictures[arrivedSnapshot.takeId]
                engineRef.current?.setPage(arrivedSnapshot.pageId)
                engineRef.current?.setSelected([arrivedSnapshot.takeId])
                if (tk?.sectionId) engineRef.current?.fitSection(tk.sectionId)
                setArrivedSnapshot(null)
              }}
              className="studio-btn inline-flex h-6.5 cursor-pointer items-center rounded-full bg-accent-solid px-2.5 text-[0.71875rem] font-semibold text-on-accent hovered:bg-accent-solid-hover"
            >
              {b.makeEditable.showSnapshot}
            </button>
          </div>
        )}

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

        {linkState.endReason && (
          <div
            role="alert"
            className="absolute inset-x-0 top-16 z-30 mx-auto flex w-fit items-center gap-3 rounded-full border border-danger/40 bg-bg px-4 py-2 text-small text-text"
          >
            <WarningCircleIcon size={16} aria-hidden className="text-danger" />
            <span>{b.ended[linkState.endReason]}</span>
            <Button
              variant="secondary"
              size="md"
              className="h-7 rounded-full px-3 text-caption"
              onClick={() => window.location.reload()}
            >
              {b.ended.reload}
            </Button>
          </div>
        )}

        {(ctrl.toastError || ai.aiError) && (
          <div
            role="alert"
            className="absolute inset-x-0 bottom-20 z-30 mx-auto w-fit rounded-full border border-danger/40 bg-bg px-4 py-1.5 text-small text-danger"
          >
            {ctrl.toastError ?? ai.aiError}
          </div>
        )}

        {aiNotice && (
          <div
            role="status"
            className="absolute inset-x-0 top-16 z-30 mx-auto w-fit rounded-full border border-line-strong bg-bg px-4 py-1.5 text-small text-text"
          >
            {aiNotice}
          </div>
        )}

        <BoardShortcutsList open={ctrl.shortcutsOpen} onClose={() => ctrl.setShortcutsOpen(false)} canEdit={canEdit} />

        <AiNote openBoardId={boardId} tell={tellAiNotice} />
      </div>
    </div>
  )
}
