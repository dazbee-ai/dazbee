'use client'

// The Board's anchored comment cards, placed beside their pins on the canvas: both the inline
// composer when pinning a new comment and the open thread card for an existing pin. Positions
// anchored comments via `commentPlace` (respecting item offsets), clamps inside the stage viewport
// without elevation shadows, and closes the thread immediately when resolved so the pin clears.
import { type FormEvent, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { commentPlace, connectableWorldBoxes, type PageItems } from '@dazbee/editor/board'
import { toScreen } from '@dazbee/editor/camera'
import type { BoardComment, Point } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { CheckIcon, TrashIcon, XIcon } from '@/components/ui/icons.tsx'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, dirOf } from '@/lib/i18n/index.ts'
import { initialsOf } from '@/lib/initials.ts'
import { formatRelativeTime, relativeTimeChangesIn } from '@/lib/relative-time.ts'

import { type BoardCameraStore, useBoardCamera } from './use-board-camera.ts'

/** The pin's radius on screen, as the board painter draws it, and the gap beside it. */
const PIN_RADIUS = 14
const CARD_GAP = 10
/** Minimum room kept from the stage edges, and below the floating top bar. */
const EDGE_PADDING = 16
const TOP_PADDING = 72
/** Fallback card dimensions before the first layout measurement. */
const DEFAULT_CARD_SIZE = { width: 288, height: 156 }
/** The shortest wait between two updates of the times shown. */
const LEAST_WAIT = 1000

/**
 * Places a comment popover beside `pinScreen` inside `stage`, preferring the right side of the pin,
 * flipping to the left near the right edge, and clamping inside the stage below the top bar.
 */
export function placeCommentCard(
  pinScreen: Point,
  card: { width: number; height: number },
  stage: { width: number; height: number },
): Point {
  const rightX = pinScreen.x + PIN_RADIUS + CARD_GAP
  const leftX = pinScreen.x - PIN_RADIUS - CARD_GAP - card.width
  const fitsRight = rightX + card.width <= stage.width - EDGE_PADDING
  const rawX = fitsRight ? rightX : leftX
  const maxX = Math.max(EDGE_PADDING, stage.width - card.width - EDGE_PADDING)
  const x = Math.min(maxX, Math.max(EDGE_PADDING, rawX))

  const maxY = Math.max(TOP_PADDING, stage.height - card.height - EDGE_PADDING)
  const y = Math.min(maxY, Math.max(TOP_PADDING, pinScreen.y - 24))
  return { x: Math.round(x), y: Math.round(y) }
}

/**
 * The time now, taken as a thread opens and renewed as the first of its times' labels changes, so
 * each reads right while it is shown. `times` is their ISO strings joined by spaces.
 */
function useNowFor(openId: string | null, times: string): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    setNow(Date.now())
  }, [openId])
  useEffect(() => {
    const waits = times
      .split(' ')
      .map((iso) => relativeTimeChangesIn(iso, now))
      .filter((wait) => wait !== null)
    if (waits.length === 0) return undefined
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(LEAST_WAIT, Math.min(...waits)))
    return () => window.clearTimeout(timer)
  }, [times, now])
  return now
}

export function BoardCommentsOverlay({
  page,
  cameraStore,
  openCommentId,
  pendingCommentAt,
  canEdit,
  onCloseComment,
  onCancelPendingComment,
  onPostComment,
  onPostReply,
  onToggleResolve,
  onDeleteComment,
}: {
  page: PageItems
  cameraStore: BoardCameraStore
  openCommentId: string | null
  pendingCommentAt: Point | null
  canEdit: boolean
  onCloseComment: () => void
  onCancelPendingComment: () => void
  onPostComment: (at: Point, text: string) => void
  onPostReply: (parentId: string, text: string) => void
  onToggleResolve: (commentId: string, resolved: boolean) => void
  onDeleteComment: (commentId: string) => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const items = t.board.items
  const [commentDraft, setCommentDraft] = useState('')
  const [replyDraft, setReplyDraft] = useState('')
  const cardRef = useRef<HTMLDivElement | null>(null)
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null)
  const [metrics, setMetrics] = useState({
    card: DEFAULT_CARD_SIZE,
    stage: { width: 1200, height: 800 },
  })
  const camera = useBoardCamera(cameraStore)

  useEffect(() => {
    setReplyDraft('')
  }, [openCommentId])

  useEffect(() => {
    setCommentDraft('')
    if (!pendingCommentAt || !canEdit) return undefined
    // Focus after the canvas pointer press finishes so typing starts right away without an extra click.
    const focusInput = () => composerInputRef.current?.focus()
    focusInput()
    const raf = window.requestAnimationFrame(focusInput)
    return () => window.cancelAnimationFrame(raf)
  }, [pendingCommentAt, canEdit])

  const open = page.comments.find(([id, c]) => id === openCommentId && !c.parentId)
  const repliesByParent = new Map<string, [string, BoardComment][]>()
  for (const entry of page.comments) {
    const parentId = entry[1].parentId
    if (!parentId) continue
    const list = repliesByParent.get(parentId) ?? []
    list.push(entry)
    repliesByParent.set(parentId, list)
  }

  const replies = open ? (repliesByParent.get(open[0]) ?? []) : []
  const now = useNowFor(
    openCommentId,
    open ? [open[1].createdAt, ...replies.map(([, reply]) => reply.createdAt)].join(' ') : '',
  )

  const showingComposer = Boolean(pendingCommentAt && canEdit)
  const activeKey = showingComposer ? 'composer' : (open?.[0] ?? null)

  useLayoutEffect(() => {
    const el = cardRef.current
    if (!el) return
    const measure = () => {
      const stageEl = el.parentElement?.parentElement
      const nextCard = {
        width: el.offsetWidth || DEFAULT_CARD_SIZE.width,
        height: el.offsetHeight || DEFAULT_CARD_SIZE.height,
      }
      const nextStage = {
        width: stageEl?.clientWidth || window.innerWidth,
        height: stageEl?.clientHeight || window.innerHeight,
      }
      setMetrics((prev) =>
        prev.card.width === nextCard.width &&
        prev.card.height === nextCard.height &&
        prev.stage.width === nextStage.width &&
        prev.stage.height === nextStage.height
          ? prev
          : { card: nextCard, stage: nextStage },
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    if (el.parentElement?.parentElement) observer.observe(el.parentElement.parentElement)
    return () => observer.disconnect()
  }, [activeKey, replies.length, open?.[1].resolved])

  if (showingComposer && pendingCommentAt) {
    const pinScreen = toScreen(camera, pendingCommentAt)
    const placed = placeCommentCard(pinScreen, metrics.card, metrics.stage)

    const submitNewComment = () => {
      const trimmed = commentDraft.trim()
      if (!trimmed) return
      onPostComment(pendingCommentAt, trimmed)
      setCommentDraft('')
    }

    const handleFormSubmit = (event: FormEvent) => {
      event.preventDefault()
      submitNewComment()
    }

    const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCancelPendingComment()
        return
      }
      if (event.key === 'Enter' && (!event.shiftKey || event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        submitNewComment()
      }
    }

    return (
      <div
        style={{ transform: `translate3d(${placed.x}px, ${placed.y}px, 0)` }}
        className="pointer-events-none absolute inset-s-0 top-0 z-30"
      >
        <div
          ref={cardRef}
          dir={dirOf(locale)}
          data-testid="board-comment-composer"
          onPointerDown={(event) => event.stopPropagation()}
          className="pop-in pointer-events-auto w-72 rounded-[0.875rem] border border-line-strong bg-bg p-2.5"
        >
          <form onSubmit={handleFormSubmit}>
            <textarea
              ref={composerInputRef}
              id="board-new-comment"
              name="new-comment"
              rows={2}
              maxLength={4000}
              autoFocus
              value={commentDraft}
              onChange={(event) => setCommentDraft(event.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder={items.commentPlaceholder}
              className="block w-full resize-none rounded-[0.5rem] border border-line bg-surface p-2 text-small text-text placeholder:text-subtle focus:border-accent focus:outline-none"
            />
            <div className="mt-2 flex items-center justify-end gap-1.5">
              <Button
                variant="ghost"
                size="md"
                className="h-7 rounded-full px-2.5 text-caption"
                onClick={onCancelPendingComment}
              >
                {items.close}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={commentDraft.trim().length === 0}
                className="h-7 rounded-full px-3 text-caption"
              >
                {items.post}
              </Button>
            </div>
          </form>
        </div>
      </div>
    )
  }

  if (!open) return null
  const [id, comment] = open
  const boxes = connectableWorldBoxes(page)
  const pinScreen = toScreen(camera, commentPlace(comment, boxes))
  const placed = placeCommentCard(pinScreen, metrics.card, metrics.stage)

  const handleReplySubmit = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = replyDraft.trim()
    if (!trimmed) return
    onPostReply(id, trimmed)
    setReplyDraft('')
  }

  return (
    <div
      style={{ transform: `translate3d(${placed.x}px, ${placed.y}px, 0)` }}
      className="pointer-events-none absolute inset-s-0 top-0 z-30"
    >
      <div
        ref={cardRef}
        dir={dirOf(locale)}
        data-testid={`board-comment-thread-${id}`}
        onPointerDown={(event) => event.stopPropagation()}
        className="pop-in pointer-events-auto w-72 rounded-[0.875rem] border border-line-strong bg-bg p-3"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-cur font-mono text-[0.625rem] font-semibold text-text">
              {initialsOf(comment.author)}
            </span>
            <div className="min-w-0">
              <span className="block truncate text-small font-semibold text-text">{comment.author}</span>
              <span className="block font-mono text-[0.625rem] text-subtle">
                {formatRelativeTime(locale, comment.createdAt, now)}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {canEdit &&
              (comment.resolved ? (
                <button
                  type="button"
                  onClick={() => onToggleResolve(id, false)}
                  className="h-6 cursor-pointer rounded-full bg-accent-soft px-2 text-[0.6875rem] font-medium text-accent-text transition-colors hover:bg-accent-soft/80"
                >
                  {items.reopen}
                </button>
              ) : (
                <button
                  type="button"
                  title={items.resolve}
                  aria-label={items.resolve}
                  onClick={() => {
                    onToggleResolve(id, true)
                    onCloseComment()
                  }}
                  className="grid size-6 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-accent-soft hover:text-accent-text"
                >
                  <CheckIcon size={13} />
                </button>
              ))}
            {canEdit && (
              <button
                type="button"
                title={items.delete}
                aria-label={items.delete}
                onClick={() => {
                  onDeleteComment(id)
                  onCloseComment()
                }}
                className="grid size-6 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-danger"
              >
                <TrashIcon size={12} />
              </button>
            )}
            <button
              type="button"
              aria-label={items.close}
              onClick={onCloseComment}
              className="grid size-6 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-text"
            >
              <XIcon size={12} />
            </button>
          </div>
        </div>

        {comment.resolved && (
          <span className="mt-1.5 inline-block rounded-full bg-surface px-2 py-0.5 font-mono text-[0.625rem] text-muted">
            {items.resolvedBadge}
          </span>
        )}

        <p dir="auto" className="mt-2 whitespace-pre-wrap text-small leading-snug text-text">
          {comment.text}
        </p>

        {replies.length > 0 && (
          <div className="mt-2.5 flex max-h-48 flex-col gap-2 overflow-y-auto border-t border-line pt-2">
            <span className="font-mono text-[0.625rem] text-subtle">
              {counted(locale, items.replyCount, replies.length)}
            </span>
            {replies.map(([replyId, reply]) => (
              <div key={replyId} className="flex flex-col gap-0.5 rounded-[0.5rem] bg-surface p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-caption font-semibold text-text">{reply.author}</span>
                  <span className="shrink-0 font-mono text-[0.625rem] text-subtle">
                    {formatRelativeTime(locale, reply.createdAt, now)}
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-caption leading-snug text-text">{reply.text}</p>
              </div>
            ))}
          </div>
        )}

        {canEdit && (
          <form onSubmit={handleReplySubmit} className="mt-2.5 flex items-center gap-1.5 border-t border-line pt-2">
            <input
              id={`board-reply-${id}`}
              name="reply"
              type="text"
              maxLength={4000}
              value={replyDraft}
              onChange={(event) => setReplyDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  onCloseComment()
                }
              }}
              placeholder={items.replyPlaceholder}
              className="h-8 min-w-0 flex-1 rounded-full border border-line bg-surface px-3 text-caption text-text placeholder:text-subtle focus:border-accent focus:outline-none"
            />
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={replyDraft.trim().length === 0}
              className="h-8 rounded-full px-3 text-caption"
            >
              {items.reply}
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
