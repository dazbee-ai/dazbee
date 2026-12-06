'use client'

// The Board's DOM overlay, kept in step with the CanvasKit camera (`mocks/04-board`): each section's
// name and round details above it and its brief inside the top; the takes' names, states and badges;
// reference names; sticky notes' words and their editor; comment threads; other people's cursors with
// their name pills; and the bar under what is picked.
import { useRef, useState } from 'react'

import type { RemoteBoardPresence } from '@dazbee/doc/board-sync'
import { itemsOnPage, sectionBoxes } from '@dazbee/editor/board'
import { type Camera, toScreen, type Viewport } from '@dazbee/editor/camera'
import {
  type BoardAi,
  type BoardContent,
  type BoardPageId,
  MAX_SECTION_TITLE,
  orderedBoardPages,
  type Point,
  type Rect,
} from '@dazbee/schema'

import { HashIcon, TextLinesIcon } from '@/components/ui/icons.tsx'
import { RenameField } from '@/components/ui/rename-field.tsx'
import { barPlace, unionRect } from '@/lib/board/selection-anchor.ts'
import { labelFits, noteInk, worldBoxStyle } from '@/lib/board/world-box.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { BoardCommentsOverlay } from './board-comments-overlay.tsx'
import { BoardTakeOverlays } from './board-take-overlays.tsx'
import { SelectionBar, TakeActionBar } from './take-action-bar.tsx'

/** Below this zoom the overlay draws no names, as the canvas shows the pictures alone. */
const LABEL_ZOOM = 0.28
/** How far under a picked take its bar sits, past the take's name and line, in screen pixels. */
const BAR_BELOW_TAKE = 66
const BAR_BELOW_ITEM = 12
/** The least a section is drawn tall, in screen pixels, to carry its brief inside its top. */
const BRIEF_MIN_HEIGHT = 120

export function BoardOverlays({
  workspaceId,
  brandId,
  content,
  activePageId,
  camera,
  viewport,
  selectedIds,
  dragOffset,
  presences,
  canEdit,
  editingNoteId,
  openCommentId,
  pendingCommentAt,
  onSelectIds,
  onEditNote,
  onUpdateNoteText,
  onRenameSection,
  onOpenComment,
  onCloseComment,
  onPostComment,
  onCancelComment,
  onPostReply,
  onToggleResolve,
  onDeleteComment,
  onGroupInSection,
  onMoveSelectionToPage,
  onToggleStar,
  onStarSelection,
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
  viewport: Viewport
  selectedIds: readonly string[]
  dragOffset: { ids: readonly string[]; dx: number; dy: number } | null
  presences: readonly RemoteBoardPresence[]
  canEdit: boolean
  editingNoteId: string | null
  openCommentId: string | null
  pendingCommentAt: Point | null
  onSelectIds: (ids: string[]) => void
  onEditNote: (noteId: string | null) => void
  onUpdateNoteText: (noteId: string, text: string) => void
  onRenameSection: (sectionId: string, title: string) => void
  onOpenComment: (commentId: string) => void
  onCloseComment: () => void
  onPostComment: (at: Point, text: string) => void
  onCancelComment: () => void
  onPostReply: (parentId: string, text: string) => void
  onToggleResolve: (commentId: string, resolved: boolean) => void
  onDeleteComment: (commentId: string) => void
  onGroupInSection: () => void
  onMoveSelectionToPage: (targetPageId: BoardPageId) => void
  onToggleStar: (takeId: string) => void
  onStarSelection: () => void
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
  const b = t.board
  const [renamingSectionId, setRenamingSectionId] = useState<string | null>(null)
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
  const otherPages = orderedBoardPages(content).filter((p) => p.id !== activePageId)
  const showLabels = camera.zoom >= LABEL_ZOOM

  // Each section's brief: its round's words, or the prompt its first take was made from.
  const briefBySection = new Map<string, string>()
  for (const brief of boardAi?.briefs ?? []) {
    if (brief.words.trim()) briefBySection.set(brief.sectionId, brief.words.trim())
  }
  const takeCounts = new Map<string, { ready: number; total: number }>()
  for (const [, take] of shiftedPage.takes) {
    if (!take.sectionId) continue
    const count = takeCounts.get(take.sectionId) ?? { ready: 0, total: 0 }
    count.total += 1
    if (take.state === 'ready') count.ready += 1
    takeCounts.set(take.sectionId, count)
    if (take.prompt && !briefBySection.has(take.sectionId)) briefBySection.set(take.sectionId, take.prompt)
  }

  // What is picked, and where its bar goes.
  const selectedSet = new Set(selectedIds)
  const pickedRects: Rect[] = []
  for (const [id, item] of [...shiftedPage.takes, ...shiftedPage.refs, ...shiftedPage.notes]) {
    if (selectedSet.has(id)) pickedRects.push(item)
  }
  for (const sec of sections) if (selectedSet.has(sec.id)) pickedRects.push(sec.rect)
  const pickedWorld = unionRect(pickedRects)
  const pickedTakeIds = selectedIds.filter((id) => content.takes[id])
  const onlySections = selectedIds.length > 0 && selectedIds.every((id) => content.sections[id])
  // Something with no box of its own (a connector) gets its bar low in the middle of the canvas.
  const pickedScreen = pickedWorld
    ? {
        ...toScreen(camera, pickedWorld),
        width: pickedWorld.width * camera.zoom,
        height: pickedWorld.height * camera.zoom,
      }
    : { x: viewport.width / 2 - 120, y: viewport.height - 140, width: 240, height: 0 }
  const place =
    selectedIds.length > 0
      ? barPlace(pickedScreen, viewport, pickedTakeIds.length > 0 && showLabels ? BAR_BELOW_TAKE : BAR_BELOW_ITEM)
      : null

  const singleTakeId = selectedIds.length === 1 && pickedTakeIds.length === 1 ? pickedTakeIds[0] : undefined
  const singleTake = singleTakeId ? content.takes[singleTakeId] : undefined
  const readyTakeIds = pickedTakeIds.filter((id) => {
    const tk = content.takes[id]
    return Boolean(tk && tk.state === 'ready' && tk.assetId)
  })

  return (
    <div dir="ltr" className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {/* Each section's name with its round details above it, and its brief inside its top */}
      {showLabels &&
        sections.map((sec) => {
          const pos = toScreen(camera, { x: sec.rect.x, y: sec.rect.y })
          const sw = Math.round(sec.rect.width * camera.zoom)
          const sh = sec.rect.height * camera.zoom
          const editing = canEdit && renamingSectionId === sec.id
          const count = takeCounts.get(sec.id)
          const brief = briefBySection.get(sec.id)
          return (
            <div
              key={sec.id}
              style={{ transform: `translate3d(${Math.round(pos.x)}px, ${Math.round(pos.y)}px, 0)`, width: sw }}
              className="absolute top-0 left-0"
            >
              <div
                dir="auto"
                className="absolute inset-x-0 -top-6 flex items-baseline justify-between gap-2 text-caption leading-[0.875rem]"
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
                    className="pointer-events-auto h-6 rounded-md border border-accent bg-bg px-2 text-caption font-semibold text-text focus:outline-none"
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
                    className={cn(
                      'pointer-events-auto inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md py-1 font-semibold transition-colors duration-[var(--chrome-fast)] hover:text-accent-text',
                      selectedSet.has(sec.id) ? 'text-accent-text' : 'text-text',
                    )}
                  >
                    <HashIcon size={12} aria-hidden className="shrink-0" />
                    <span className="truncate">{sec.section.title}</span>
                  </button>
                )}
                {count && count.ready < count.total && (
                  <span className="shrink-0 font-mono text-micro text-muted tabular-nums">
                    {format(b.ai.progressReady, count)}
                  </span>
                )}
              </div>

              {brief && sh >= BRIEF_MIN_HEIGHT && (
                <div
                  dir="auto"
                  className="absolute inset-x-5 top-3.5 flex items-center gap-2 text-ctl-sm whitespace-nowrap text-muted"
                >
                  <TextLinesIcon size={14} aria-hidden className="shrink-0" />
                  <span className="truncate">{format(b.items.briefQuote, { words: brief })}</span>
                </div>
              )}
            </div>
          )
        })}

      {/* Take names, lines, badges and states */}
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

      {/* Reference picture names */}
      {showLabels &&
        shiftedPage.refs.map(([id, ref]) => {
          if (!labelFits(camera, ref.width)) return null
          const tl = toScreen(camera, { x: ref.x, y: ref.y })
          return (
            <div
              key={id}
              style={{
                transform: `translate3d(${Math.round(tl.x)}px, ${Math.round(tl.y + ref.height * camera.zoom)}px, 0)`,
                width: Math.round(ref.width * camera.zoom),
              }}
              className="pointer-events-none absolute top-0 left-0"
            >
              <div dir="auto" className="mt-1.5 flex flex-col px-0.5 leading-[1.3]">
                <span
                  className={cn(
                    'truncate text-body font-medium',
                    selectedSet.has(id) ? 'text-accent-text' : 'text-text',
                  )}
                >
                  {ref.name}
                </span>
                <span className="truncate text-ctl-sm text-muted">{b.items.refEyebrow}</span>
              </div>
            </div>
          )
        })}

      {/* Sticky notes' words and their editor */}
      {shiftedPage.notes.map(([id, note]) => {
        const isEditing = canEdit && editingNoteId === id
        return (
          <div
            key={id}
            dir="auto"
            style={{ ...worldBoxStyle(camera, note), ...noteInk(note.width) }}
            onDoubleClick={(event) => {
              if (!canEdit) return
              event.stopPropagation()
              onEditNote(id)
            }}
            className={cn(
              'absolute top-0 left-0 flex flex-col justify-between overflow-hidden text-text',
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
                className="size-full resize-none bg-transparent text-[1em] leading-[1.35] text-text placeholder:text-muted focus:outline-none"
              />
            ) : (
              <>
                <p
                  className={cn(
                    'min-h-0 overflow-hidden text-[1em] leading-[1.35] whitespace-pre-wrap',
                    note.text ? 'text-text' : 'text-muted',
                  )}
                >
                  {note.text || b.items.newNotePlaceholder}
                </p>
                {note.author && (
                  <span className="shrink-0 truncate font-mono text-[0.85em] text-muted">{note.author}</span>
                )}
              </>
            )}
          </div>
        )
      })}

      {/* Comment threads, and a new comment where it was dropped */}
      <BoardCommentsOverlay
        comments={shiftedPage.comments}
        camera={camera}
        openCommentId={openCommentId}
        canEdit={canEdit}
        pendingAt={pendingCommentAt}
        onOpenComment={onOpenComment}
        onCloseComment={onCloseComment}
        onPostComment={onPostComment}
        onCancelComment={onCancelComment}
        onPostReply={onPostReply}
        onToggleResolve={onToggleResolve}
        onDeleteComment={onDeleteComment}
      />

      {/* Other people's cursors on this page, in ink with their name pills */}
      {presences
        .filter((p) => p.presence.pointer !== null && (!p.presence.pageId || p.presence.pageId === activePageId))
        .map((person) => {
          const pt = person.presence.pointer
          if (!pt) return null
          const pos = toScreen(camera, { x: pt[0], y: pt[1] })
          return (
            <div
              key={person.tabId}
              style={{ transform: `translate3d(${Math.round(pos.x)}px, ${Math.round(pos.y)}px, 0)` }}
              className="pointer-events-none absolute top-0 left-0 z-30"
            >
              <svg width={16} height={16} viewBox="-1 -1 18 18" aria-hidden className="fill-text stroke-bg">
                <path d="M0 0 L3.5 15.5 L7.5 8.5 L15.5 4 Z" strokeWidth={1.5} />
              </svg>
              <span
                dir="auto"
                className="absolute top-3.5 left-3 rounded-full bg-text px-1.75 py-0.5 text-micro font-semibold whitespace-nowrap text-bg"
              >
                {person.name}
              </span>
            </div>
          )
        })}

      {/* The bar under what is picked: a take's actions, or the selection bar for several things */}
      {canEdit && place && singleTake && singleTakeId ? (
        <TakeActionBar
          workspaceId={workspaceId}
          brandId={brandId}
          takeId={singleTakeId}
          take={singleTake}
          place={place}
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
        place && (
          <SelectionBar
            count={selectedIds.length}
            readyTakeIds={readyTakeIds}
            hasTakes={pickedTakeIds.length > 0}
            canGroup={!onlySections}
            allStarred={pickedTakeIds.length > 0 && pickedTakeIds.every((id) => content.takes[id]?.starred)}
            place={place}
            otherPages={otherPages}
            busy={aiBusy}
            onMakeEditable={onMakeEditable}
            onMoreLikeThis={onMoreLikeThis}
            onGroupInSection={onGroupInSection}
            onMoveToPage={onMoveSelectionToPage}
            onStar={onStarSelection}
            onDelete={onDeleteSelection}
            onClear={() => onSelectIds([])}
          />
        )
      )}
    </div>
  )
}
