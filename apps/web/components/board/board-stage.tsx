'use client'

// Full-screen Board stage (`mocks/04-board`): mounts `@dazbee/editor/board` CanvasKit WebGL
// canvas and `openBoardLink` real-time sync via `useBoardController`, rendering the top bar with
// its Pages pill, the 7-tool rail, the thin DOM overlay, the empty board, and the drag-drop upload zone.
import { type DragEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'

import { hitTestBoard, itemsOnPage, sectionBoxes } from '@dazbee/editor/board'
import { toWorld } from '@dazbee/editor/camera'
import { type Access, type BoardContent, defaultBoardPageId, type Point } from '@dazbee/schema'

import { AiNote } from '@/components/ui/ai-note.tsx'
import { Button } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { ArrowRightIcon, CameraIcon, WarningCircleIcon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'
import { IMAGE_ACCEPT } from '@/lib/upload-asset.ts'

import { BoardOverlays } from './board-overlays.tsx'
import { BoardPagesPill } from './board-pages-panel.tsx'
import { BoardProgressPill } from './board-progress-pill.tsx'
import { BoardToolRail } from './board-tool-rail.tsx'
import { BoardTopBar } from './board-top-bar.tsx'
import { MakeEditableDialog } from './make-editable-dialog.tsx'
import { NewRoundBar } from './new-round-bar.tsx'
import { RefineOverlay } from './refine-overlay.tsx'
import { ResizePanel } from './resize-panel.tsx'
import { useBoardAi } from './use-board-ai.ts'
import { useBoardController, withRemotePreviews } from './use-board-controller.ts'

/** How long the toast for a snapshot that arrived from the editor stays up. */
const SNAPSHOT_TOAST_MS = 7000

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

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const refDropWorldRef = useRef<Point>({ x: 160, y: 160 })

  const [dragOver, setDragOver] = useState(false)
  const [aiNotice, setAiNotice] = useState<string | null>(null)
  const [refineTakeId, setRefineTakeId] = useState<string | null>(null)
  const [resizeTakeId, setResizeTakeId] = useState<string | null>(null)
  const [makeEditableIds, setMakeEditableIds] = useState<string[] | null>(null)
  const [arrivedSnapshot, setArrivedSnapshot] = useState<{ takeId: string; pageId: string } | null>(null)
  const seenSnapshotsRef = useRef<Set<string>>(new Set(Object.keys(initialContent.takes)))

  const handleRequestRefPicker = useCallback((world: Point) => {
    refDropWorldRef.current = world
    fileInputRef.current?.click()
  }, [])

  const ctrl = useBoardController({
    workspaceId,
    brandId,
    boardId,
    initialContent,
    initialAccess,
    syncUrl,
    userName,
    initialSectionId,
    canvasRef,
    onRequestRefPicker: handleRequestRefPicker,
  })

  const { linkState, engineSnap, engineRef, linkRef, canEdit, actions } = ctrl
  const activeContent = withRemotePreviews(linkState.content, linkState.remotePreviews)
  const ai = useBoardAi({
    workspaceId,
    brandId,
    boardId,
    content: activeContent,
    activePageId: engineSnap.pageId,
    linkRef,
    engineRef,
  })
  const activePageItems = itemsOnPage(activeContent, engineSnap.pageId)
  const refineTake = refineTakeId ? activeContent.takes[refineTakeId] : undefined
  const resizeTake = resizeTakeId ? activeContent.takes[resizeTakeId] : undefined

  // Detect live snapshots arriving from the Editor while this board is open (new ready takes linked to a design).
  useEffect(() => {
    for (const [id, tk] of Object.entries(linkState.content.takes)) {
      if (seenSnapshotsRef.current.has(id)) continue
      seenSnapshotsRef.current.add(id)
      if (!tk.designId || tk.state !== 'ready') continue
      const pageId = tk.pageId ?? defaultBoardPageId(linkState.content)
      setArrivedSnapshot({ takeId: id, pageId })
      return
    }
  }, [linkState.content])
  // The toast hides 7 s after its snapshot arrives, however the board changes meanwhile.
  const arrivedTakeId = arrivedSnapshot?.takeId
  useEffect(() => {
    if (!arrivedTakeId) return
    const timer = window.setTimeout(() => {
      setArrivedSnapshot((prev) => (prev?.takeId === arrivedTakeId ? null : prev))
    }, SNAPSHOT_TOAST_MS)
    return () => window.clearTimeout(timer)
  }, [arrivedTakeId])
  const refiningActive = Boolean(
    refineTakeId &&
    ai.boardAi?.refines.some(
      (ref) => ref.takeId === refineTakeId && !ref.resultAssetId && ai.activeJobs.some((j) => j.jobId === ref.jobId),
    ),
  )
  const pageEmpty =
    activePageItems.takes.length === 0 &&
    activePageItems.refs.length === 0 &&
    activePageItems.notes.length === 0 &&
    activePageItems.sections.length === 0 &&
    activePageItems.comments.length === 0

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragOver(false)
    if (!canEdit || !event.dataTransfer.files.length) return
    const world = engineRef.current?.worldFromClient(event.clientX, event.clientY) ?? { x: 160, y: 160 }
    void actions.uploadRefsAt(event.dataTransfer.files, world)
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
        <canvas
          ref={canvasRef}
          data-testid="board-canvas"
          onDoubleClick={(event) => {
            if (!canEdit || !engineRef.current) return
            const world = engineRef.current.worldFromClient(event.clientX, event.clientY)
            const rect = event.currentTarget.getBoundingClientRect()
            const screen = { x: event.clientX - rect.left, y: event.clientY - rect.top }
            const hit = hitTestBoard(activePageItems, world, screen, engineSnap.camera, sectionBoxes(activePageItems))
            if (hit?.kind === 'note') ctrl.setEditingNoteId(hit.id)
          }}
          className="block size-full touch-none select-none"
          style={{
            cursor: engineSnap.tool === 'hand' ? 'grab' : engineSnap.tool === 'select' ? 'default' : 'crosshair',
          }}
        />

        <input
          ref={fileInputRef}
          id="board-ref-upload"
          name="board-ref-upload"
          type="file"
          accept={IMAGE_ACCEPT}
          multiple
          onChange={(event) => {
            void actions.uploadRefsAt(event.target.files, refDropWorldRef.current).finally(() => {
              if (fileInputRef.current) fileInputRef.current.value = ''
            })
          }}
          className="sr-only"
        />

        <BoardOverlays
          workspaceId={workspaceId}
          brandId={brandId}
          content={activeContent}
          activePageId={engineSnap.pageId}
          camera={engineSnap.camera}
          viewport={engineSnap.viewport}
          selectedIds={engineSnap.selectedIds}
          dragOffset={engineSnap.dragOffset}
          presences={linkState.presences}
          canEdit={canEdit}
          editingNoteId={ctrl.editingNoteId}
          openCommentId={ctrl.openCommentId}
          pendingCommentAt={ctrl.pendingCommentAt}
          onSelectIds={(ids) => engineRef.current?.setSelected(ids)}
          onEditNote={ctrl.setEditingNoteId}
          onUpdateNoteText={actions.updateNoteText}
          onRenameSection={actions.renameSection}
          onOpenComment={(id) => {
            ctrl.setPendingCommentAt(null)
            ctrl.setOpenCommentId(id)
          }}
          onCloseComment={() => ctrl.setOpenCommentId(null)}
          onPostComment={actions.postComment}
          onCancelComment={() => ctrl.setPendingCommentAt(null)}
          onPostReply={actions.postReply}
          onToggleResolve={actions.toggleResolve}
          onDeleteComment={actions.deleteComment}
          onGroupInSection={actions.groupInSection}
          onMoveSelectionToPage={actions.moveSelectionToPage}
          onToggleStar={actions.toggleStar}
          onStarSelection={actions.starSelection}
          onDeleteSelection={actions.deleteSelection}
          boardAi={ai.boardAi}
          retryingTakeId={ai.retryingTakeId}
          aiBusy={ai.aiBusy}
          onTryAgain={(id) => void ai.handleTryAgain(id)}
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
        />

        {pageEmpty && !linkState.endReason && (
          <div className="pointer-events-none absolute inset-x-0 top-50 flex justify-center px-6 max-md:top-24">
            <EmptyState
              art="board"
              title={b.empty.title}
              line={canEdit ? b.empty.line : b.empty.reviewerLine}
              className="h-105 w-full max-w-180 justify-center rounded-3xl border border-dashed border-line-strong bg-bg"
            />
            <p className="absolute top-12.5 inset-e-[max(1.5rem,calc(50%-37rem))] w-42.5 rotate-3 bg-[var(--note-fill)] p-3.5 text-ctl-sm leading-[1.35] text-text max-xl:hidden">
              {b.empty.note}
            </p>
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
          zoom={engineSnap.camera.zoom}
          pagesPill={
            <BoardPagesPill
              content={activeContent}
              activePageId={engineSnap.pageId}
              canEdit={canEdit}
              onSelectPage={(pageId) => engineRef.current?.setPage(pageId)}
              onAddPage={actions.addPage}
              onRenamePage={actions.renamePage}
              onDuplicatePage={actions.duplicatePage}
              onReorderPage={actions.reorderPage}
              onDeletePage={actions.deletePage}
              onJumpSection={(sectionId) => engineRef.current?.fitSection(sectionId)}
            />
          }
          onZoomIn={() => engineRef.current?.zoomIn()}
          onZoomOut={() => engineRef.current?.zoomOut()}
          onZoomFit={() => engineRef.current?.fitPage()}
          onZoomHundred={() => engineRef.current?.zoomTo(1)}
        />

        <BoardToolRail
          tool={engineSnap.tool}
          canEdit={canEdit}
          onPick={(next) => {
            if (next === 'ref') {
              const vp = engineSnap.viewport
              refDropWorldRef.current = toWorld(engineSnap.camera, {
                x: vp.width / 2,
                y: vp.height / 2,
              })
              fileInputRef.current?.click()
              return
            }
            engineRef.current?.setTool(next)
          }}
        />

        <BoardProgressPill jobs={ai.activeJobs} canEdit={canEdit} fromHome={fromHome} onStop={ai.handleStopJob} />

        {canEdit && engineSnap.selectedIds.length === 0 && !refineTakeId && !resizeTakeId && (
          <NewRoundBar
            workspaceId={workspaceId}
            brandId={brandId}
            boardId={boardId}
            activePageId={engineSnap.pageId}
            firstRound={pageEmpty}
            onRoundStarted={(sectionId) => ai.kick(sectionId)}
          />
        )}

        {canEdit && refineTakeId && refineTake && (
          <RefineOverlay
            workspaceId={workspaceId}
            brandId={brandId}
            boardId={boardId}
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
            workspaceId={workspaceId}
            brandId={brandId}
            boardId={boardId}
            activePageId={engineSnap.pageId}
            takeId={resizeTakeId}
            take={resizeTake}
            onResizeStarted={(sectionId) => ai.kick(sectionId)}
            onClose={() => setResizeTakeId(null)}
          />
        )}

        {canEdit && makeEditableIds && makeEditableIds.length > 0 && (
          <MakeEditableDialog
            workspaceId={workspaceId}
            brandId={brandId}
            boardId={boardId}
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
            className="toast-in absolute inset-x-0 top-9.5 z-30 mx-auto flex h-10 w-fit items-center gap-2.5 rounded-full bg-text ps-3.5 pe-1.5 text-ctl-sm whitespace-nowrap text-bg"
          >
            <CameraIcon size={15} aria-hidden />
            <span>{b.makeEditable.snapshotArrived}</span>
            <button
              type="button"
              onClick={() => {
                const tk = activeContent.takes[arrivedSnapshot.takeId]
                engineRef.current?.setPage(arrivedSnapshot.pageId)
                engineRef.current?.setSelected([arrivedSnapshot.takeId])
                if (tk?.sectionId) engineRef.current?.fitSection(tk.sectionId)
                setArrivedSnapshot(null)
              }}
              className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full px-3 font-semibold transition-colors duration-[var(--chrome-fast)] hover:bg-bg/15"
            >
              {b.makeEditable.showSnapshot}
              <ArrowRightIcon size={13} aria-hidden className="rtl:-scale-x-100" />
            </button>
          </div>
        )}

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

        <AiNote
          openBoardId={boardId}
          tell={(message) => {
            setAiNotice(message)
            window.setTimeout(() => setAiNotice((prev) => (prev === message ? null : prev)), 4000)
          }}
        />
      </div>
    </div>
  )
}
