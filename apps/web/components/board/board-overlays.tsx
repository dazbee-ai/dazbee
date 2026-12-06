'use client'

// The Board's panels that stay HTML over the canvas: a section's name field while it is renamed, a
// note's typing field while it is typed in, the open comment's thread card, and the selection's action bar.
import { useRef, useState } from 'react'

import { itemsOnPage, noteInk, sectionBoxes, sectionNameBox } from '@dazbee/editor/board'
import type { Camera } from '@dazbee/editor/camera'
import { type BoardContent, type BoardPageId, MAX_SECTION_TITLE, orderedBoardPages } from '@dazbee/schema'

import { CopyIcon, FilesIcon, FrameCornersIcon, StackIcon, TrashIcon, XIcon } from '@/components/ui/icons.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { RenameField } from '@/components/ui/rename-field.tsx'
import { worldBoxStyle } from '@/lib/board/world-box.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'

import { BoardCommentsOverlay } from './board-comments-overlay.tsx'
import { TakeActionBar } from './take-action-bar.tsx'

export function BoardOverlays({
  workspaceId,
  brandId,
  content,
  activePageId,
  camera,
  selectedIds,
  canEdit,
  editingNoteId,
  renamingSectionId,
  openCommentId,
  onSelectIds,
  onEditNote,
  onUpdateNoteText,
  onRenameSection,
  onRenamingSection,
  onCloseComment,
  onPostReply,
  onToggleResolve,
  onDeleteComment,
  onGroupInSection,
  onMoveSelectionToPage,
  onToggleStar,
  onDeleteSelection,
  aiBusy,
  onMoreLikeThis,
  onOpenRefine,
  onOpenResize,
  onMakeEditable,
  onSelectVersion,
}: {
  workspaceId: string
  brandId: string
  content: BoardContent
  activePageId: BoardPageId
  camera: Camera
  selectedIds: readonly string[]
  canEdit: boolean
  editingNoteId: string | null
  renamingSectionId: string | null
  openCommentId: string | null
  onSelectIds: (ids: string[]) => void
  onEditNote: (noteId: string | null) => void
  onUpdateNoteText: (noteId: string, text: string) => void
  onRenameSection: (sectionId: string, title: string) => void
  onRenamingSection: (sectionId: string | null) => void
  onCloseComment: () => void
  onPostReply: (parentId: string, text: string) => void
  onToggleResolve: (commentId: string, resolved: boolean) => void
  onDeleteComment: (commentId: string) => void
  onGroupInSection: () => void
  onMoveSelectionToPage: (targetPageId: BoardPageId) => void
  onToggleStar: (takeId: string) => void
  onDeleteSelection: () => void
  aiBusy: boolean
  onMoreLikeThis: (takeId: string) => void
  onOpenRefine: (takeId: string) => void
  onOpenResize: (takeId: string) => void
  onMakeEditable: (takeIds: string[]) => void
  onSelectVersion: (takeId: string, assetId: string) => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const b = t.board
  const [moveMenuOpen, setMoveMenuOpen] = useState(false)
  const noteCommittedRef = useRef(false)

  const page = itemsOnPage(content, activePageId)
  const pages = orderedBoardPages(content)
  const otherPages = pages.filter((p) => p.id !== activePageId)
  const renamingBox = canEdit && renamingSectionId ? sectionBoxes(page).find((s) => s.id === renamingSectionId) : null
  const renaming = renamingBox
    ? { id: renamingBox.id, title: renamingBox.section.title, box: sectionNameBox(renamingBox.rect, camera) }
    : null
  const editingNoteRecord = canEdit && editingNoteId ? content.notes[editingNoteId] : undefined
  const editingNote = editingNoteId && editingNoteRecord ? { id: editingNoteId, note: editingNoteRecord } : null

  const singleTakeId =
    selectedIds.length === 1 && selectedIds[0] && content.takes[selectedIds[0]] ? selectedIds[0] : null
  const singleTake = singleTakeId ? content.takes[singleTakeId] : null
  const selectedReadyTakeIds = selectedIds.filter((id) => {
    const tk = content.takes[id]
    return Boolean(tk && tk.state === 'ready' && tk.assetId)
  })
  const firstReadyTakeId = selectedReadyTakeIds[0] ?? null
  const hasMovableSelection = selectedIds.some((id) =>
    Boolean(content.takes[id] || content.refs[id] || content.notes[id] || content.sections[id]),
  )

  return (
    <div dir="ltr" className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {/* A section's name field while it is renamed, over its name on the canvas */}
      {renaming && (
        <div
          dir="auto"
          style={{
            transform: `translate3d(${Math.round(renaming.box.x)}px, ${Math.round(renaming.box.y + renaming.box.height - 24)}px, 0)`,
          }}
          className="pointer-events-auto absolute inset-s-0 top-0"
        >
          <RenameField
            name={renaming.title}
            label={b.pages.rename}
            inputName="section-title"
            maxLength={MAX_SECTION_TITLE}
            onDone={(next) => {
              onRenamingSection(null)
              const trimmed = next?.trim()
              if (trimmed && trimmed !== renaming.title) onRenameSection(renaming.id, trimmed)
            }}
            className="h-6 rounded-[0.375rem] border border-accent bg-bg px-2 text-caption font-semibold text-text focus:outline-none"
          />
        </div>
      )}

      {/* A note's typing field while it is typed in, over the note on the canvas */}
      {editingNote && (
        <div
          dir="auto"
          style={{ ...worldBoxStyle(camera, editingNote.note), ...noteInk(editingNote.note.width) }}
          className="pointer-events-auto absolute inset-s-0 top-0 z-20 flex flex-col overflow-hidden text-text"
        >
          <textarea
            id={`board-note-${editingNote.id}`}
            name="note-text"
            maxLength={4000}
            autoFocus
            defaultValue={editingNote.note.text}
            placeholder={b.items.newNotePlaceholder}
            onFocus={() => {
              noteCommittedRef.current = false
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onBlur={(event) => {
              if (noteCommittedRef.current) return
              noteCommittedRef.current = true
              if (event.target.value !== editingNote.note.text) onUpdateNoteText(editingNote.id, event.target.value)
              onEditNote(null)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                noteCommittedRef.current = true
                if (event.currentTarget.value !== editingNote.note.text) {
                  onUpdateNoteText(editingNote.id, event.currentTarget.value)
                }
                onEditNote(null)
              }
            }}
            className="size-full resize-none bg-transparent text-[1em] leading-snug text-text placeholder:text-muted focus:outline-none"
          />
        </div>
      )}

      {/* Pinned comments & threaded replies */}
      <BoardCommentsOverlay
        comments={page.comments}
        camera={camera}
        openCommentId={openCommentId}
        canEdit={canEdit}
        onCloseComment={onCloseComment}
        onPostReply={onPostReply}
        onToggleResolve={onToggleResolve}
        onDeleteComment={onDeleteComment}
      />

      {/* Floating action bar: TakeActionBar for a single selected Take, else multi/item selection bar */}
      {canEdit && singleTake && singleTakeId ? (
        <TakeActionBar
          workspaceId={workspaceId}
          brandId={brandId}
          takeId={singleTakeId}
          take={singleTake}
          otherPages={otherPages}
          busy={aiBusy}
          onMoreLikeThis={onMoreLikeThis}
          onOpenRefine={onOpenRefine}
          onOpenResize={onOpenResize}
          onMakeEditable={onMakeEditable}
          onSelectVersion={onSelectVersion}
          onToggleStar={onToggleStar}
          onGroupInSection={onGroupInSection}
          onMoveToPage={onMoveSelectionToPage}
          onDelete={onDeleteSelection}
        />
      ) : (
        canEdit &&
        selectedIds.length > 0 && (
          <div
            dir="auto"
            data-testid="board-selection-bar"
            onPointerDown={(event) => event.stopPropagation()}
            className="pointer-events-auto absolute bottom-16 start-1/2 z-20 flex max-w-[calc(100%-32px)] -translate-x-1/2 flex-wrap items-center justify-center gap-0.5 rounded-full border border-line-strong bg-bg p-1 lg:bottom-5"
          >
            <span className="inline-flex h-8 items-center px-2.5 text-[0.78125rem] font-semibold whitespace-nowrap text-text tabular-nums">
              {selectedReadyTakeIds.length > 0 && selectedReadyTakeIds.length === selectedIds.length
                ? counted(locale, b.makeEditable.multiCount, selectedReadyTakeIds.length)
                : format(b.selection.count, { n: selectedIds.length })}
            </span>

            <span aria-hidden className="mx-0.75 h-4.5 w-px bg-line" />

            {selectedReadyTakeIds.length > 0 && (
              <button
                type="button"
                disabled={aiBusy}
                data-testid="selection-make-editable"
                onClick={() => onMakeEditable(selectedReadyTakeIds)}
                className="studio-btn inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-text ps-2.5 pe-3 text-[0.78125rem] font-semibold whitespace-nowrap text-bg disabled:opacity-50"
              >
                <StackIcon size={14} aria-hidden />
                <span>{b.ai.makeEditable}</span>
              </button>
            )}

            {firstReadyTakeId && (
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => onMoreLikeThis(firstReadyTakeId)}
                className="studio-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[0.78125rem] font-medium whitespace-nowrap text-text disabled:opacity-50"
              >
                <CopyIcon size={14} aria-hidden />
                <span>{b.ai.moreLikeThis}</span>
              </button>
            )}

            {hasMovableSelection && (
              <button
                type="button"
                onClick={onGroupInSection}
                className="studio-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[0.78125rem] font-medium whitespace-nowrap text-text"
              >
                <FrameCornersIcon size={14} aria-hidden className="text-muted" />
                <span>{b.selection.groupSection}</span>
              </button>
            )}

            {hasMovableSelection && otherPages.length > 0 && (
              <Menu
                open={moveMenuOpen}
                onOpenChange={setMoveMenuOpen}
                label={b.selection.moveToPage}
                place={{ side: 'top', align: 'center', sideOffset: 8 }}
                trigger={
                  <button
                    type="button"
                    data-testid="board-move-to-page"
                    className="studio-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[0.78125rem] font-medium whitespace-nowrap text-text"
                  >
                    <FilesIcon size={14} aria-hidden className="text-muted" />
                    <span>{b.selection.moveToPage}</span>
                  </button>
                }
              >
                {otherPages.map((target) => (
                  <MenuItem
                    key={target.id}
                    label={target.page.name}
                    onSelect={() => onMoveSelectionToPage(target.id)}
                  />
                ))}
              </Menu>
            )}

            <button
              type="button"
              onClick={onDeleteSelection}
              className="studio-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[0.78125rem] font-medium whitespace-nowrap text-danger"
            >
              <TrashIcon size={14} aria-hidden />
              <span>{b.selection.delete}</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectIds([])}
              className="studio-ghost inline-flex h-8 cursor-pointer items-center gap-1.25 rounded-full px-2.5 text-[0.78125rem] font-medium whitespace-nowrap text-muted"
            >
              <XIcon size={13} aria-hidden />
              <span>{b.makeEditable.clear}</span>
            </button>
          </div>
        )
      )}
    </div>
  )
}
