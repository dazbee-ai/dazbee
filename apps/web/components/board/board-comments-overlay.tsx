'use client'

// The open comment's thread card, under its pin, which the board painter draws on the canvas.
// Groups replies under their parent comment via `comment.parentId`, supports posting replies,
// toggling `resolved`, and deleting threads (for editors). Each time it shows moves on while it is open.
import { type FormEvent, useEffect, useState } from 'react'

import { toScreen } from '@dazbee/editor/camera'
import type { BoardComment } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { CheckIcon, TrashIcon, XIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, dirOf } from '@/lib/i18n/index.ts'
import { initialsOf } from '@/lib/initials.ts'
import { formatRelativeTime, relativeTimeChangesIn } from '@/lib/relative-time.ts'

import { type BoardCameraStore, useBoardCamera } from './use-board-camera.ts'

/** The pin's radius on screen, as the board painter draws it, so the card sits under it. */
const PIN_RADIUS = 14
/** The shortest wait between two updates of the times shown. */
const LEAST_WAIT = 1000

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
  comments,
  cameraStore,
  openCommentId,
  canEdit,
  onCloseComment,
  onPostReply,
  onToggleResolve,
  onDeleteComment,
}: {
  comments: readonly [string, BoardComment][]
  cameraStore: BoardCameraStore
  openCommentId: string | null
  canEdit: boolean
  onCloseComment: () => void
  onPostReply: (parentId: string, text: string) => void
  onToggleResolve: (commentId: string, resolved: boolean) => void
  onDeleteComment: (commentId: string) => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const items = t.board.items
  const [replyDraft, setReplyDraft] = useState('')
  const camera = useBoardCamera(cameraStore)

  useEffect(() => {
    setReplyDraft('')
  }, [openCommentId])

  const open = comments.find(([id, c]) => id === openCommentId && !c.parentId)
  const repliesByParent = new Map<string, [string, BoardComment][]>()
  for (const entry of comments) {
    const parentId = entry[1].parentId
    if (!parentId) continue
    const list = repliesByParent.get(parentId) ?? []
    list.push(entry)
    repliesByParent.set(parentId, list)
  }

  const handleSubmit = (event: FormEvent, parentId: string) => {
    event.preventDefault()
    const trimmed = replyDraft.trim()
    if (!trimmed) return
    onPostReply(parentId, trimmed)
    setReplyDraft('')
  }

  const replies = open ? (repliesByParent.get(open[0]) ?? []) : []
  const now = useNowFor(
    openCommentId,
    open ? [open[1].createdAt, ...replies.map(([, reply]) => reply.createdAt)].join(' ') : '',
  )

  if (!open) return null
  const [id, comment] = open
  const pos = toScreen(camera, { x: comment.x, y: comment.y })

  return (
    <div
      style={{ transform: `translate3d(${Math.round(pos.x - PIN_RADIUS)}px, ${Math.round(pos.y + PIN_RADIUS)}px, 0)` }}
      className="pointer-events-none absolute inset-s-0 top-0 z-30"
    >
      <div
        dir={dirOf(locale)}
        data-testid={`board-comment-thread-${id}`}
        onPointerDown={(event) => event.stopPropagation()}
        className="pointer-events-auto mt-2 w-72 rounded-[0.875rem] border border-line-strong bg-bg p-3"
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
          <div className="flex items-center gap-1">
            {canEdit && (
              <>
                <button
                  type="button"
                  title={comment.resolved ? items.reopen : items.resolve}
                  aria-label={comment.resolved ? items.reopen : items.resolve}
                  onClick={() => onToggleResolve(id, !comment.resolved)}
                  className={cn(
                    'grid size-6 cursor-pointer place-items-center rounded-full transition-colors hover:bg-hover',
                    comment.resolved ? 'text-accent-text' : 'text-muted hover:text-text',
                  )}
                >
                  <CheckIcon size={13} />
                </button>
                <button
                  type="button"
                  title={items.delete}
                  aria-label={items.delete}
                  onClick={() => {
                    onDeleteComment(id)
                    onCloseComment()
                  }}
                  className="grid size-6 cursor-pointer place-items-center rounded-full text-muted hover:bg-hover hover:text-danger"
                >
                  <TrashIcon size={12} />
                </button>
              </>
            )}
            <button
              type="button"
              aria-label={items.close}
              onClick={onCloseComment}
              className="grid size-6 cursor-pointer place-items-center rounded-full text-muted hover:bg-hover hover:text-text"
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
          <div className="mt-2.5 flex flex-col gap-2 border-t border-line pt-2">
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
          <form
            onSubmit={(event) => handleSubmit(event, id)}
            className="mt-2.5 flex items-center gap-1.5 border-t border-line pt-2"
          >
            <input
              id={`board-reply-${id}`}
              name="reply"
              type="text"
              maxLength={4000}
              value={replyDraft}
              onChange={(event) => setReplyDraft(event.target.value)}
              placeholder={items.replyPlaceholder}
              className="h-8 min-w-0 flex-1 rounded-full border border-line-strong bg-surface px-3 text-caption text-text placeholder:text-subtle focus:border-accent focus:outline-none"
            />
            <Button type="submit" variant="primary" size="md" className="h-8 rounded-full px-3 text-caption">
              {items.reply}
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
