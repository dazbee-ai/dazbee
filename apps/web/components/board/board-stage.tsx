'use client'

// Full-screen Board stage (`mocks/04-board`): mounts `@dazbee/editor/board` CanvasKit WebGL
// canvas and `openBoardLink` real-time sync via `useBoardController`, rendering the top bar,
// 7-tool rail, the panels that stay HTML, bottom-end Board Pages pill/panel, and drag-drop upload zone.
import { useRouter } from 'next/navigation'
import { type DragEvent, type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'

import { hitTestBoard, itemsOnPage, sectionBoxes, sectionNameAt } from '@dazbee/editor/board'
import { toWorld } from '@dazbee/editor/camera'
import { type Access, type BoardContent, defaultBoardPageId, type Point } from '@dazbee/schema'

import { AiNote } from '@/components/ui/ai-note.tsx'
import { Button } from '@/components/ui/button.tsx'
import { CameraIcon, WarningCircleIcon } from '@/components/ui/icons.tsx'
import { DIALOG_BACKDROP } from '@/components/ui/looks.ts'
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

  const [commentDraft, setCommentDraft] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [aiNotice, setAiNotice] = useState<string | null>(null)
  const [refineTakeId, setRefineTakeId] = useState<string | null>(null)
  const [resizeTakeId, setResizeTakeId] = useState<string | null>(null)
  const [makeEditableIds, setMakeEditableIds] = useState<string[] | null>(null)
  const [arrivedSnapshot, setArrivedSnapshot] = useState<{ takeId: string; pageId: string } | null>(null)
  const seenSnapshotsRef = useRef<Set<string>>(new Set(Object.keys(initialContent.pictures)))

  const aiRef = useRef<ReturnType<typeof useBoardAi> | null>(null)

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
    onTryAgain: (takeId) => void aiRef.current?.handleTryAgain(takeId),
    onOpenDesign: (designId) => router.push(brandPath(workspaceId, brandId, 'designs', designId)),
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
  aiRef.current = ai
  const activePageItems = itemsOnPage(activeContent, engineSnap.pageId)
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
  }, [engineRef, linkState.presences, linkState.content, ai.boardAi, ai.retryingTakeId, ctrl.openCommentId, canEdit, b])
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
      const timer = window.setTimeout(() => {
        setArrivedSnapshot((prev) => (prev?.takeId === id ? null : prev))
      }, 7000)
      return () => window.clearTimeout(timer)
    }
    return undefined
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
    activePageItems.comments.length === 0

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

  const handlePostNewComment = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = commentDraft.trim()
    if (!trimmed || !ctrl.pendingCommentAt || !canEdit) return
    actions.postComment(ctrl.pendingCommentAt, trimmed)
    setCommentDraft('')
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
                const hit = hitTestBoard(activePageItems, world, screen, camera, sections)
                if (hit?.kind === 'note') engineRef.current.editNote(hit.id, { x: event.clientX, y: event.clientY })
              }}
              className="block size-full touch-none select-none"
              style={{
                cursor: engineSnap.tool === 'hand' ? 'grab' : engineSnap.tool === 'select' ? 'default' : 'crosshair',
              }}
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
          onSelectIds={(ids) => engineRef.current?.setSelected(ids)}
          onRenameSection={actions.renameSection}
          onRenamingSection={ctrl.setRenamingSectionId}
          onCloseComment={() => ctrl.setOpenCommentId(null)}
          onPostReply={actions.postReply}
          onToggleResolve={actions.toggleResolve}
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

        {ctrl.pendingCommentAt && canEdit && (
          <div className={`absolute inset-0 z-30 grid place-items-center p-4 ${DIALOG_BACKDROP}`}>
            <form
              onSubmit={handlePostNewComment}
              className="w-full max-w-sm rounded-[1rem] border border-line-strong bg-bg p-4"
            >
              <textarea
                id="board-new-comment"
                name="new-comment"
                rows={3}
                maxLength={4000}
                autoFocus
                value={commentDraft}
                onChange={(event) => setCommentDraft(event.target.value)}
                placeholder={b.items.commentPlaceholder}
                className="w-full resize-none rounded-[0.625rem] border border-line-strong bg-surface p-2.5 text-small text-text placeholder:text-subtle focus:border-accent focus:outline-none"
              />
              <div className="mt-3 flex justify-end gap-2">
                <Button
                  variant="ghost"
                  size="md"
                  className="rounded-full"
                  onClick={() => ctrl.setPendingCommentAt(null)}
                >
                  {b.items.close}
                </Button>
                <Button type="submit" variant="primary" size="md" className="rounded-full">
                  {b.items.post}
                </Button>
              </div>
            </form>
          </div>
        )}

        {pageEmpty && !linkState.endReason && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center p-6 text-center">
            <div className="flex max-w-sm flex-col gap-1 rounded-[1rem] border border-dashed border-line-strong bg-bg/75 px-6 py-5 backdrop-blur-sm">
              <p className="text-label font-semibold text-text">{b.empty.title}</p>
              <p className="text-small text-muted">{canEdit ? b.empty.line : b.empty.reviewerLine}</p>
            </div>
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
          cameraStore={ctrl.cameraStore}
          onZoomIn={() => engineRef.current?.zoomIn()}
          onZoomOut={() => engineRef.current?.zoomOut()}
          onZoomFit={() => engineRef.current?.fitPage()}
          onZoomHundred={() => engineRef.current?.zoomTo(1)}
        />

        {addPictureOpen && canEdit && (
          <AddPicturePanel
            workspaceId={workspaceId}
            brandId={brandId}
            onAdd={(asset) => actions.addAssetAt(asset, viewMiddle())}
            onUpload={(files) => void actions.uploadPicturesAt(files, viewMiddle())}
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
            workspaceId={workspaceId}
            brandId={brandId}
            boardId={boardId}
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
              className="studio-btn inline-flex h-6.5 cursor-pointer items-center rounded-full bg-text px-2.5 text-[0.71875rem] font-semibold text-bg"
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
