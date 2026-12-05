'use client'

// Full-screen Board stage (`mocks/04-board`): mounts `@dazbee/editor/board` CanvasKit WebGL
// canvas and `openBoardLink` real-time sync via `useBoardController`, rendering the top bar,
// 7-tool rail, thin DOM overlay, bottom-end Board Pages pill/panel, and drag-drop upload zone.
import { type DragEvent, type FormEvent, type ReactNode, useCallback, useRef, useState } from 'react'

import { hitTestBoard, itemsOnPage, sectionBoxes } from '@dazbee/editor/board'
import { toWorld } from '@dazbee/editor/camera'
import type { Access, BoardContent, Point } from '@dazbee/schema'

import { AiNote } from '@/components/ui/ai-note.tsx'
import { Button } from '@/components/ui/button.tsx'
import { WarningCircleIcon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'
import { IMAGE_ACCEPT } from '@/lib/upload-asset.ts'

import { BoardOverlays } from './board-overlays.tsx'
import { BoardPagesPill } from './board-pages-panel.tsx'
import { BoardToolRail } from './board-tool-rail.tsx'
import { BoardTopBar } from './board-top-bar.tsx'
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
  rail: ReactNode
}) {
  const t = useMessages()
  const b = t.board

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const refDropWorldRef = useRef<Point>({ x: 160, y: 160 })

  const [commentDraft, setCommentDraft] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [aiNotice, setAiNotice] = useState<string | null>(null)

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

  const { linkState, engineSnap, engineRef, canEdit, actions } = ctrl
  const activeContent = withRemotePreviews(linkState.content, linkState.remotePreviews)
  const activePageItems = itemsOnPage(activeContent, engineSnap.pageId)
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
          selectedIds={engineSnap.selectedIds}
          dragOffset={engineSnap.dragOffset}
          presences={linkState.presences}
          canEdit={canEdit}
          editingNoteId={ctrl.editingNoteId}
          openCommentId={ctrl.openCommentId}
          onSelectIds={(ids) => engineRef.current?.setSelected(ids)}
          onEditNote={ctrl.setEditingNoteId}
          onUpdateNoteText={actions.updateNoteText}
          onRenameSection={actions.renameSection}
          onOpenComment={(id) => {
            ctrl.setPendingCommentAt(null)
            ctrl.setOpenCommentId(id)
          }}
          onCloseComment={() => ctrl.setOpenCommentId(null)}
          onPostReply={actions.postReply}
          onToggleResolve={actions.toggleResolve}
          onDeleteComment={actions.deleteComment}
          onGroupInSection={actions.groupInSection}
          onMoveSelectionToPage={actions.moveSelectionToPage}
          onToggleStar={actions.toggleStar}
          onDeleteSelection={actions.deleteSelection}
        />

        {ctrl.pendingCommentAt && canEdit && (
          <div className="absolute inset-0 z-30 grid place-items-center bg-scrim/20 p-4">
            <form
              onSubmit={handlePostNewComment}
              className="w-full max-w-sm rounded-[16px] border border-line-strong bg-bg p-4 shadow-popover"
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
                className="w-full resize-none rounded-[10px] border border-line-strong bg-surface p-2.5 text-small text-text placeholder:text-subtle focus:border-accent focus:outline-none"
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
            <div className="flex max-w-sm flex-col gap-1 rounded-[16px] border border-dashed border-line-strong bg-bg/75 px-6 py-5 backdrop-blur-sm">
              <p className="text-label font-semibold text-text">{b.empty.title}</p>
              <p className="text-small text-muted">{canEdit ? b.empty.line : b.empty.reviewerLine}</p>
            </div>
          </div>
        )}

        {dragOver && (
          <div className="pointer-events-none absolute inset-4 z-30 grid place-items-center rounded-[20px] border-2 border-dashed border-accent bg-accent-soft/60 backdrop-blur-[2px]">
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
            className="absolute inset-x-0 top-16 z-30 mx-auto flex w-fit items-center gap-3 rounded-full border border-danger/40 bg-bg px-4 py-2 text-small text-text shadow-popover"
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

        {ctrl.toastError && (
          <div
            role="alert"
            className="absolute inset-x-0 bottom-20 z-30 mx-auto w-fit rounded-full border border-danger/40 bg-bg px-4 py-1.5 text-small text-danger shadow-popover"
          >
            {ctrl.toastError}
          </div>
        )}

        {aiNotice && (
          <div
            role="status"
            className="absolute inset-x-0 top-16 z-30 mx-auto w-fit rounded-full border border-line-strong bg-bg px-4 py-1.5 text-small text-text shadow-popover"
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
