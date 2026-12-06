'use client'

// Comments on the Board's DOM overlay (`mocks/04-board`): each thread is a pin with its author's
// initials beside a card showing who, when, the words and how many replies; pressed, the card opens
// in place into the whole thread, with every reply, a reply box, Resolve as a tick, a `⋯` menu with
// Delete, and Close. A resolved thread shows its pin alone, with a tick. A new comment is written in
// a card at the place it was dropped.
import { type FormEvent, useEffect, useState } from 'react'

import { type Camera, toScreen } from '@dazbee/editor/camera'
import type { BoardComment, Point } from '@dazbee/schema'

import { Avatar } from '@/components/ui/avatar.tsx'
import { Button, buttonStyles } from '@/components/ui/button.tsx'
import { CheckIcon, DotsThreeIcon, XIcon } from '@/components/ui/icons.tsx'
import { Menu, MenuItem } from '@/components/ui/menu.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, dirOf } from '@/lib/i18n/index.ts'
import { initialsOf } from '@/lib/initials.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'

/** A thread's card: a white card with a hairline edge, beside its pin. */
const CARD =
  'pop-in pointer-events-auto absolute start-14.5 flex flex-col rounded-2xl border border-line-strong bg-bg text-ctl-sm text-text'
/** A small square button in a card's header. */
const HEADER_BUTTON = cn(buttonStyles({ variant: 'ghost', size: 'sm' }), 'size-7 px-0')

function Pin({ author, resolved, onPress }: { author: string; resolved: boolean; onPress?: () => void }) {
  return (
    <button
      type="button"
      aria-label={author}
      onClick={(event) => {
        event.stopPropagation()
        onPress?.()
      }}
      className={cn(
        'pointer-events-auto absolute bottom-0 inset-s-0 grid size-7.5 cursor-pointer place-items-center rounded-[50%_50%_50%_0.25rem] border-2 border-bg text-micro font-semibold transition-transform duration-[var(--chrome-fast)] ease-[var(--ease-out)] hover:scale-105 rtl:rounded-[50%_50%_0.25rem_50%]',
        resolved ? 'bg-surface text-muted' : 'bg-text text-bg',
      )}
    >
      {resolved ? <CheckIcon size={12} weight="bold" aria-hidden /> : initialsOf(author)}
    </button>
  )
}

function Who({ comment, locale }: { comment: BoardComment; locale: ReturnType<typeof useLocale> }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Avatar name={comment.author} size="xs" className="bg-surface text-text" />
      <span className="truncate font-semibold">{comment.author}</span>
      <span className="shrink-0 text-caption text-muted">{formatRelativeTime(locale, comment.createdAt)}</span>
    </div>
  )
}

export function BoardCommentsOverlay({
  comments,
  camera,
  openCommentId,
  canEdit,
  pendingAt,
  onOpenComment,
  onCloseComment,
  onPostComment,
  onCancelComment,
  onPostReply,
  onToggleResolve,
  onDeleteComment,
}: {
  comments: readonly [string, BoardComment][]
  camera: Camera
  openCommentId: string | null
  canEdit: boolean
  /** Where a new comment is being written, or null. */
  pendingAt: Point | null
  onOpenComment: (id: string) => void
  onCloseComment: () => void
  onPostComment: (at: Point, text: string) => void
  onCancelComment: () => void
  onPostReply: (parentId: string, text: string) => void
  onToggleResolve: (commentId: string, resolved: boolean) => void
  onDeleteComment: (commentId: string) => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const items = t.board.items
  const [replyDraft, setReplyDraft] = useState('')
  const [newDraft, setNewDraft] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    setReplyDraft('')
    setMenuOpen(false)
  }, [openCommentId])

  useEffect(() => {
    setNewDraft('')
  }, [pendingAt])

  const roots = comments.filter(([, c]) => !c.parentId)
  const repliesByParent = new Map<string, [string, BoardComment][]>()
  for (const entry of comments) {
    const parentId = entry[1].parentId
    if (!parentId) continue
    const list = repliesByParent.get(parentId) ?? []
    list.push(entry)
    repliesByParent.set(parentId, list)
  }

  const handleReply = (event: FormEvent, parentId: string) => {
    event.preventDefault()
    const trimmed = replyDraft.trim()
    if (!trimmed) return
    onPostReply(parentId, trimmed)
    setReplyDraft('')
  }

  const handleNew = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = newDraft.trim()
    if (!trimmed || !pendingAt) return
    onPostComment(pendingAt, trimmed)
    setNewDraft('')
  }

  const pendingPos = pendingAt ? toScreen(camera, pendingAt) : null

  return (
    <>
      {roots.map(([id, comment]) => {
        const pos = toScreen(camera, { x: comment.x, y: comment.y })
        const replies = repliesByParent.get(id) ?? []
        const isOpen = openCommentId === id
        const resolved = Boolean(comment.resolved)
        return (
          <div
            key={id}
            dir={dirOf(locale)}
            data-testid={`board-comment-pin-${id}`}
            style={{ transform: `translate3d(${Math.round(pos.x)}px, ${Math.round(pos.y)}px, 0)` }}
            className={cn('pointer-events-none absolute top-0 left-0', isOpen ? 'z-30' : 'z-10')}
          >
            <Pin
              author={comment.author}
              resolved={resolved}
              onPress={() => (isOpen ? onCloseComment() : onOpenComment(id))}
            />

            {isOpen ? (
              <div
                data-testid={`board-comment-thread-${id}`}
                onPointerDown={(event) => event.stopPropagation()}
                className={cn(CARD, '-top-8 w-75 gap-3 p-3.5')}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-body font-semibold">{items.comment}</span>
                  <span className="flex items-center gap-1 text-muted">
                    {canEdit && (
                      <button
                        type="button"
                        aria-label={resolved ? items.reopen : items.resolve}
                        aria-pressed={resolved}
                        onClick={() => onToggleResolve(id, !resolved)}
                        className={cn(HEADER_BUTTON, resolved && 'text-accent-text')}
                      >
                        <CheckIcon size={14} aria-hidden />
                      </button>
                    )}
                    {canEdit && (
                      <Menu
                        open={menuOpen}
                        onOpenChange={setMenuOpen}
                        label={items.moreForComment}
                        place={{ side: 'bottom', align: 'end', sideOffset: 6 }}
                        trigger={
                          <button type="button" aria-label={items.moreForComment} className={HEADER_BUTTON}>
                            <DotsThreeIcon size={14} aria-hidden />
                          </button>
                        }
                      >
                        <MenuItem
                          label={items.delete}
                          danger
                          onSelect={() => {
                            onDeleteComment(id)
                            onCloseComment()
                          }}
                        />
                      </Menu>
                    )}
                    <button type="button" aria-label={items.close} onClick={onCloseComment} className={HEADER_BUTTON}>
                      <XIcon size={14} aria-hidden />
                    </button>
                  </span>
                </div>

                {[[id, comment] as const, ...replies].map(([entryId, entry]) => (
                  <div key={entryId} className="flex flex-col gap-1.5">
                    <Who comment={entry} locale={locale} />
                    <p dir="auto" className="ps-8 leading-[1.4] whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {entry.text}
                    </p>
                  </div>
                ))}

                {canEdit && (
                  <form
                    onSubmit={(event) => handleReply(event, id)}
                    className="flex items-center gap-2 rounded-xl border-[1.5px] border-accent py-1.5 ps-3 pe-1.5"
                  >
                    <label htmlFor={`board-reply-${id}`} className="sr-only">
                      {items.replyPlaceholder}
                    </label>
                    <input
                      id={`board-reply-${id}`}
                      name="reply"
                      type="text"
                      maxLength={4000}
                      autoFocus
                      value={replyDraft}
                      onChange={(event) => setReplyDraft(event.target.value)}
                      placeholder={items.replyPlaceholder}
                      className="h-8 min-w-0 flex-1 bg-transparent text-text placeholder:text-muted focus:outline-none"
                    />
                    <Button type="submit" variant="primary" size="sm" disabled={!replyDraft.trim()}>
                      {items.reply}
                    </Button>
                  </form>
                )}
              </div>
            ) : (
              !resolved && (
                <button
                  type="button"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation()
                    onOpenComment(id)
                  }}
                  className={cn(
                    CARD,
                    '-top-8 w-55 cursor-pointer gap-2 p-3 text-start transition-colors duration-[var(--chrome-fast)] hover:border-text',
                  )}
                >
                  <Who comment={comment} locale={locale} />
                  <span dir="auto" className="line-clamp-3 leading-[1.4] [overflow-wrap:anywhere]">
                    {comment.text}
                  </span>
                  <span className="flex items-center justify-between text-caption">
                    <span className="text-muted">
                      {replies.length > 0 ? counted(locale, items.replyCount, replies.length) : ''}
                    </span>
                    {canEdit && <span className="font-semibold">{items.reply}</span>}
                  </span>
                </button>
              )
            )}
          </div>
        )
      })}

      {pendingPos && canEdit && (
        <div
          dir={dirOf(locale)}
          style={{ transform: `translate3d(${Math.round(pendingPos.x)}px, ${Math.round(pendingPos.y)}px, 0)` }}
          className="pointer-events-none absolute top-0 left-0 z-30"
        >
          <Pin author={t.board.items.comment} resolved={false} />
          <form
            onSubmit={handleNew}
            onPointerDown={(event) => event.stopPropagation()}
            data-testid="board-new-comment"
            className={cn(CARD, '-top-8 w-75 gap-3 p-3.5')}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-body font-semibold">{items.comment}</span>
              <button type="button" aria-label={items.close} onClick={onCancelComment} className={HEADER_BUTTON}>
                <XIcon size={14} aria-hidden />
              </button>
            </div>
            <div className="flex items-end gap-2 rounded-xl border-[1.5px] border-accent py-1.5 ps-3 pe-1.5">
              <label htmlFor="board-new-comment-text" className="sr-only">
                {items.commentPlaceholder}
              </label>
              <textarea
                id="board-new-comment-text"
                name="new-comment"
                rows={2}
                maxLength={4000}
                autoFocus
                value={newDraft}
                onChange={(event) => setNewDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') onCancelComment()
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    event.currentTarget.form?.requestSubmit()
                  }
                }}
                placeholder={items.commentPlaceholder}
                className="min-w-0 flex-1 resize-none bg-transparent py-1 leading-[1.4] text-text placeholder:text-muted focus:outline-none"
              />
              <Button type="submit" variant="primary" size="sm" disabled={!newDraft.trim()}>
                {items.post}
              </Button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}
