'use client'

// Thin DOM overlay synced 1:1 with the CanvasKit Board camera: section headers (inline rename),
// take/ref eyebrows & captions & "Open design" badges, sticky note text & inline textarea editor,
// threaded comments, live collaborator cursors scoped to the active page, and selection action bar.
import { useRef, useState } from 'react'

import type { RemoteBoardPresence } from '@dazbee/doc/board-sync'
import { itemsOnPage, sectionBoxes } from '@dazbee/editor/board'
import { type Camera, toScreen } from '@dazbee/editor/camera'
import { type BoardAi, type BoardContent, type BoardPageId, MAX_SECTION_TITLE, orderedBoardPages } from '@dazbee/schema'

import { CopyIcon, FilesIcon, FrameCornersIcon, StackIcon, TrashIcon, XIcon } from '@/components/ui/icons.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { RenameField } from '@/components/ui/rename-field.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'

import { BoardCommentsOverlay } from './board-comments-overlay.tsx'
import { BoardTakeOverlays } from './board-take-overlays.tsx'
import { collaboratorColour } from './board-top-bar.tsx'
import { TakeActionBar } from './take-action-bar.tsx'

export function BoardOverlays({
  workspaceId,
  brandId,
  content,
  activePageId,
  camera,
  selectedIds,
  dragOffset,
  presences,
  canEdit,
  editingNoteId,
  openCommentId,
  onSelectIds,
  onEditNote,
  onUpdateNoteText,
  onRenameSection,
  onOpenComment,
  onCloseComment,
  onPostReply,
  onToggleResolve,
  onDeleteComment,
  onGroupInSection,
  onMoveSelectionToPage,
  onToggleStar,
  onDeleteSelection,
  boardAi,
  retryingTakeId,
  aiBusy,
  onTryAgain,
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
  dragOffset: { ids: readonly string[]; dx: number; dy: number } | null
  presences: readonly RemoteBoardPresence[]
  canEdit: boolean
  editingNoteId: string | null
  openCommentId: string | null
  onSelectIds: (ids: string[]) => void
  onEditNote: (noteId: string | null) => void
  onUpdateNoteText: (noteId: string, text: string) => void
  onRenameSection: (sectionId: string, title: string) => void
  onOpenComment: (commentId: string) => void
  onCloseComment: () => void
  onPostReply: (parentId: string, text: string) => void
  onToggleResolve: (commentId: string, resolved: boolean) => void
  onDeleteComment: (commentId: string) => void
  onGroupInSection: () => void
  onMoveSelectionToPage: (targetPageId: BoardPageId) => void
  onToggleStar: (takeId: string) => void
  onDeleteSelection: () => void
  boardAi: BoardAi | null
  retryingTakeId: string | null
  aiBusy: boolean
  onTryAgain: (takeId: string) => void
  onMoreLikeThis: (takeId: string) => void
  onOpenRefine: (takeId: string) => void
  onOpenResize: (takeId: string) => void
  onMakeEditable: (takeIds: string[]) => void
  onSelectVersion: (takeId: string, assetId: string) => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const b = t.board
  const [renamingSectionId, setRenamingSectionId] = useState<string | null>(null)
  const [moveMenuOpen, setMoveMenuOpen] = useState(false)
  const noteCommittedRef = useRef(false)

  const page = itemsOnPage(content, activePageId)
  const dragSet = dragOffset ? new Set(dragOffset.ids) : null
  const shifted = <T extends { x: number; y: number }>(id: string, item: T): T =>
    dragSet?.has(id) && dragOffset ? { ...item, x: item.x + dragOffset.dx, y: item.y + dragOffset.dy } : item

  const shiftedPage = dragSet
    ? {
        ...page,
        takes: page.takes.map(([id, tk]) => [id, shifted(id, tk)] as [string, typeof tk]),
        refs: page.refs.map(([id, rf]) => [id, shifted(id, rf)] as [string, typeof rf]),
        notes: page.notes.map(([id, nt]) => [id, shifted(id, nt)] as [string, typeof nt]),
      }
    : page

  const sections = sectionBoxes(shiftedPage)
  const pages = orderedBoardPages(content)
  const otherPages = pages.filter((p) => p.id !== activePageId)
  const showLabels = camera.zoom >= 0.28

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
      {/* Section titles */}
      {showLabels &&
        sections.map((sec) => {
          const pos = toScreen(camera, { x: sec.rect.x, y: sec.rect.y })
          const editing = canEdit && renamingSectionId === sec.id
          return (
            <div
              key={sec.id}
              dir="auto"
              style={{
                transform: `translate3d(${Math.round(pos.x)}px, ${Math.round(pos.y - 24)}px, 0)`,
              }}
              className="pointer-events-auto absolute inset-s-0 top-0 flex items-center gap-2"
            >
              {editing ? (
                <RenameField
                  name={sec.section.title}
                  label={b.pages.rename}
                  inputName="section-title"
                  maxLength={MAX_SECTION_TITLE}
                  onDone={(next) => {
                    setRenamingSectionId(null)
                    const trimmed = next?.trim()
                    if (trimmed && trimmed !== sec.section.title) onRenameSection(sec.id, trimmed)
                  }}
                  className="h-6 rounded-[6px] border border-accent bg-bg px-2 font-mono text-caption font-semibold text-text focus:outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation()
                    onSelectIds([sec.id])
                  }}
                  onDoubleClick={(event) => {
                    event.stopPropagation()
                    if (canEdit) setRenamingSectionId(sec.id)
                  }}
                  className="cursor-pointer rounded-[6px] px-1.5 py-0.5 font-mono text-caption font-semibold text-text transition-colors hover:bg-hover"
                >
                  {format(t.projects.hub.sectionPrefix, { title: sec.section.title })}
                </button>
              )}
            </div>
          )
        })}

      {/* Take labels, version badges, waiting/arriving/failed overlays & "Open design" badges */}
      {showLabels && (
        <BoardTakeOverlays
          workspaceId={workspaceId}
          brandId={brandId}
          takes={shiftedPage.takes}
          camera={camera}
          selectedIds={selectedIds}
          boardAi={boardAi}
          canEdit={canEdit}
          retryingTakeId={retryingTakeId}
          onTryAgain={onTryAgain}
        />
      )}

      {/* Ref labels */}
      {showLabels &&
        shiftedPage.refs.map(([id, ref]) => {
          const tl = toScreen(camera, { x: ref.x, y: ref.y })
          const sw = ref.width * camera.zoom
          const sh = ref.height * camera.zoom
          return (
            <div
              key={id}
              style={{
                transform: `translate3d(${Math.round(tl.x)}px, ${Math.round(tl.y)}px, 0)`,
                width: Math.max(40, Math.round(sw)),
              }}
              className="pointer-events-none absolute inset-s-0 top-0"
            >
              <span dir="auto" className="absolute -top-5 inset-s-0 truncate font-mono text-[11px] text-muted">
                {b.items.refEyebrow}
              </span>
              <div
                dir="auto"
                style={{ marginTop: Math.round(sh) + 6 }}
                className="truncate text-caption font-semibold text-text"
              >
                {ref.name}
              </div>
            </div>
          )
        })}

      {/* Sticky notes text & inline editor */}
      {shiftedPage.notes.map(([id, note]) => {
        const tl = toScreen(camera, { x: note.x, y: note.y })
        const sw = Math.max(60, Math.round(note.width * camera.zoom))
        const sh = Math.max(48, Math.round(note.height * camera.zoom))
        const isEditing = canEdit && editingNoteId === id
        return (
          <div
            key={id}
            dir="auto"
            style={{
              transform: `translate3d(${Math.round(tl.x)}px, ${Math.round(tl.y)}px, 0)`,
              width: sw,
              height: sh,
            }}
            onDoubleClick={(event) => {
              if (!canEdit) return
              event.stopPropagation()
              onEditNote(id)
            }}
            className={cn(
              'absolute inset-s-0 top-0 flex flex-col justify-between p-3 text-text',
              isEditing ? 'pointer-events-auto z-20' : 'pointer-events-none',
            )}
          >
            {isEditing ? (
              <textarea
                id={`board-note-${id}`}
                name="note-text"
                maxLength={4000}
                autoFocus
                defaultValue={note.text}
                placeholder={b.items.newNotePlaceholder}
                onFocus={() => {
                  noteCommittedRef.current = false
                }}
                onPointerDown={(event) => event.stopPropagation()}
                onBlur={(event) => {
                  if (noteCommittedRef.current) return
                  noteCommittedRef.current = true
                  if (event.target.value !== note.text) onUpdateNoteText(id, event.target.value)
                  onEditNote(null)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    noteCommittedRef.current = true
                    if (event.currentTarget.value !== note.text) {
                      onUpdateNoteText(id, event.currentTarget.value)
                    }
                    onEditNote(null)
                  }
                }}
                className="size-full resize-none bg-transparent text-small leading-snug text-text placeholder:text-muted focus:outline-none"
              />
            ) : (
              <>
                <p className="line-clamp-6 overflow-hidden whitespace-pre-wrap text-small leading-snug text-text">
                  {note.text || b.items.newNotePlaceholder}
                </p>
                {note.author && <span className="truncate font-mono text-[10px] text-muted">{note.author}</span>}
              </>
            )}
          </div>
        )
      })}

      {/* Pinned comments & threaded replies */}
      <BoardCommentsOverlay
        comments={shiftedPage.comments}
        camera={camera}
        openCommentId={openCommentId}
        canEdit={canEdit}
        onOpenComment={onOpenComment}
        onCloseComment={onCloseComment}
        onPostReply={onPostReply}
        onToggleResolve={onToggleResolve}
        onDeleteComment={onDeleteComment}
      />

      {/* Live collaborator cursors scoped to active page */}
      {presences
        .filter((p) => p.presence.pointer !== null && (!p.presence.pageId || p.presence.pageId === activePageId))
        .map((person) => {
          const pt = person.presence.pointer
          if (!pt) return null
          const pos = toScreen(camera, { x: pt[0], y: pt[1] })
          const colour = collaboratorColour(person.colour)
          return (
            <div
              key={person.tabId}
              style={{ transform: `translate3d(${Math.round(pos.x)}px, ${Math.round(pos.y)}px, 0)` }}
              className="pointer-events-none absolute inset-s-0 top-0 z-30"
            >
              <svg width={16} height={16} viewBox="-1 -1 18 18" className="drop-shadow-sm">
                <path d="M0 0 L3.5 15.5 L7.5 8.5 L15.5 4 Z" fill={colour} stroke="#ffffff" strokeWidth={1.5} />
              </svg>
              <span
                dir="auto"
                style={{ backgroundColor: colour }}
                className="ms-3 -mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold text-white shadow-sm"
              >
                {person.name}
              </span>
            </div>
          )
        })}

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
            className="pointer-events-auto absolute bottom-[64px] start-1/2 z-20 flex max-w-[calc(100%-32px)] -translate-x-1/2 flex-wrap items-center justify-center gap-[2px] rounded-full border border-line-strong bg-bg p-[4px] shadow-popover lg:bottom-[20px]"
          >
            <span className="inline-flex h-[32px] items-center px-[10px] text-[12.5px] font-semibold whitespace-nowrap text-text tabular-nums">
              {selectedReadyTakeIds.length > 0 && selectedReadyTakeIds.length === selectedIds.length
                ? counted(locale, b.makeEditable.multiCount, selectedReadyTakeIds.length)
                : format(b.selection.count, { n: selectedIds.length })}
            </span>

            <span aria-hidden className="mx-[3px] h-[18px] w-px bg-line" />

            {selectedReadyTakeIds.length > 0 && (
              <button
                type="button"
                disabled={aiBusy}
                data-testid="selection-make-editable"
                onClick={() => onMakeEditable(selectedReadyTakeIds)}
                className="studio-btn inline-flex h-[32px] cursor-pointer items-center gap-[6px] rounded-full bg-text ps-[10px] pe-[12px] text-[12.5px] font-semibold whitespace-nowrap text-bg disabled:opacity-50"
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
                className="studio-ghost inline-flex h-[32px] cursor-pointer items-center gap-[6px] rounded-full px-[10px] text-[12.5px] font-medium whitespace-nowrap text-text disabled:opacity-50"
              >
                <CopyIcon size={14} aria-hidden />
                <span>{b.ai.moreLikeThis}</span>
              </button>
            )}

            {hasMovableSelection && (
              <button
                type="button"
                onClick={onGroupInSection}
                className="studio-ghost inline-flex h-[32px] cursor-pointer items-center gap-[6px] rounded-full px-[10px] text-[12.5px] font-medium whitespace-nowrap text-text"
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
                    className="studio-ghost inline-flex h-[32px] cursor-pointer items-center gap-[6px] rounded-full px-[10px] text-[12.5px] font-medium whitespace-nowrap text-text"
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
              className="studio-ghost inline-flex h-[32px] cursor-pointer items-center gap-[6px] rounded-full px-[10px] text-[12.5px] font-medium whitespace-nowrap text-danger"
            >
              <TrashIcon size={14} aria-hidden />
              <span>{b.selection.delete}</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectIds([])}
              className="studio-ghost inline-flex h-[32px] cursor-pointer items-center gap-[5px] rounded-full px-[10px] text-[12.5px] font-medium whitespace-nowrap text-muted"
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
