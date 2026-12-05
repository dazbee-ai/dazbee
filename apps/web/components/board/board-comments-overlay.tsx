'use client'

// Pinned comment pins and threaded comment popover card on the Board DOM overlay.
// Groups replies under their parent comment via `comment.parentId`, supports posting replies,
// toggling `resolved`, and deleting threads (for editors).
import { type FormEvent, useEffect, useState } from 'react'

import { type Camera, toScreen } from '@dazbee/editor/camera'
import type { BoardComment } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { CheckIcon, TrashIcon, XIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, dirOf } from '@/lib/i18n/index.ts'
import { initialsOf } from '@/lib/initials.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'

export function BoardCommentsOverlay({
  comments,
  camera,
  openCommentId,
  canEdit,
  onOpenComment,
  onCloseComment,
  onPostReply,
  onToggleResolve,
  onDeleteComment,
}: {
  comments: readonly [string, BoardComment][]
  camera: Camera
  openCommentId: string | null
  canEdit: boolean
  onOpenComment: (id: string) => void
  onCloseComment: () => void
  onPostReply: (parentId: string, text: string) => void
  onToggleResolve: (commentId: string, resolved: boolean) => void
  onDeleteComment: (commentId: string) => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const items = t.board.items
  const [replyDraft, setReplyDraft] = useState('')

  useEffect(() => {
    setReplyDraft('')
  }, [openCommentId])

  const roots = comments.filter(([, c]) => !c.parentId)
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

  return (
    <>
      {roots.map(([id, comment]) => {
        const pos = toScreen(camera, { x: comment.x, y: comment.y })
        const replies = repliesByParent.get(id) ?? []
        const isOpen = openCommentId === id
        return (
          <div
            key={id}
            style={{ transform: `translate3d(${Math.round(pos.x)}px, ${Math.round(pos.y)}px, 0)` }}
            className={cn('pointer-events-none absolute inset-s-0 top-0', isOpen ? 'z-30' : 'z-10')}
          >
            <button
              type="button"
              data-testid={`board-comment-pin-${id}`}
              aria-label={comment.author}
              onClick={(event) => {
                event.stopPropagation()
                if (isOpen) onCloseComment()
                else onOpenComment(id)
              }}
              className={cn(
                'pointer-events-auto -translate-x-1/2 -translate-y-1/2 grid size-7 cursor-pointer place-items-center rounded-full border-2 border-bg font-mono text-[0.625rem] font-semibold shadow-panel transition-transform hover:scale-110',
                comment.resolved
                  ? 'bg-surface text-muted'
                  : isOpen
                    ? 'bg-accent-solid text-on-accent'
                    : 'bg-text text-bg',
              )}
            >
              {comment.resolved ? <CheckIcon size={12} weight="bold" aria-hidden /> : initialsOf(comment.author)}
            </button>

            {isOpen && (
              <div
                dir={dirOf(locale)}
                data-testid={`board-comment-thread-${id}`}
                onPointerDown={(event) => event.stopPropagation()}
                className="pointer-events-auto mt-2 w-72 rounded-[0.875rem] border border-line-strong bg-bg p-3 shadow-popover"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-cur font-mono text-[0.625rem] font-semibold text-text">
                      {initialsOf(comment.author)}
                    </span>
                    <div className="min-w-0">
                      <span className="block truncate text-small font-semibold text-text">{comment.author}</span>
                      <span className="block font-mono text-[0.625rem] text-subtle">
                        {formatRelativeTime(locale, comment.createdAt)}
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
                            {formatRelativeTime(locale, reply.createdAt)}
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
            )}
          </div>
        )
      })}
    </>
  )
}
