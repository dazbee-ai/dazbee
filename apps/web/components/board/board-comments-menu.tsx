'use client'

// Top-bar Comments button and Open / Resolved popover for the Board canvas: lists all root comment
// threads across the board's pages, switches between Open and Resolved tabs, lets editors resolve
// or reopen threads inline, and pans/opens any selected thread anchored beside its pin.
import { useEffect, useRef, useState } from 'react'

import {
  type BoardComment,
  type BoardContent,
  type BoardPageId,
  defaultBoardPageId,
  orderedBoardPages,
} from '@dazbee/schema'

import { ChatBubbleIcon, CheckIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, dirOf } from '@/lib/i18n/index.ts'
import { initialsOf } from '@/lib/initials.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'

export interface BoardCommentThread {
  id: string
  comment: BoardComment
  pageId: BoardPageId
  pageName: string
  replyCount: number
}

/** Collects root comment threads across all pages of `content`, split into open and resolved lists (newest first). */
export function boardCommentThreads(content: BoardContent): {
  open: BoardCommentThread[]
  resolved: BoardCommentThread[]
  pageCount: number
} {
  const pages = orderedBoardPages(content)
  const fallbackPageId = defaultBoardPageId(content)
  const pageNames = new Map(pages.map((p) => [p.id, p.page.name]))

  const replyCounts = new Map<string, number>()
  for (const comment of Object.values(content.comments)) {
    if (comment.parentId) replyCounts.set(comment.parentId, (replyCounts.get(comment.parentId) ?? 0) + 1)
  }

  const open: BoardCommentThread[] = []
  const resolved: BoardCommentThread[] = []
  for (const [id, comment] of Object.entries(content.comments)) {
    if (comment.parentId) continue
    const pageId = comment.pageId ?? fallbackPageId
    const entry: BoardCommentThread = {
      id,
      comment,
      pageId,
      pageName: pageNames.get(pageId) ?? '',
      replyCount: replyCounts.get(id) ?? 0,
    }
    if (comment.resolved) resolved.push(entry)
    else open.push(entry)
  }

  const newestFirst = (a: BoardCommentThread, b: BoardCommentThread) =>
    b.comment.createdAt.localeCompare(a.comment.createdAt) || b.id.localeCompare(a.id)
  open.sort(newestFirst)
  resolved.sort(newestFirst)

  return { open, resolved, pageCount: pages.length }
}

export function BoardCommentsMenu({
  content,
  openCommentId,
  canEdit,
  onSelectComment,
  onToggleResolve,
}: {
  content: BoardContent
  openCommentId: string | null
  canEdit: boolean
  onSelectComment: (commentId: string, pageId: BoardPageId) => void
  onToggleResolve: (commentId: string, resolved: boolean) => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const b = t.board
  const c = b.comments
  const items = b.items

  const [menuOpen, setMenuOpen] = useState(false)
  const [tab, setTab] = useState<'open' | 'resolved'>('open')
  const [now, setNow] = useState(() => Date.now())
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!menuOpen) return undefined
    setNow(Date.now())
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node | null)) setMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setMenuOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  const { open, resolved, pageCount } = boardCommentThreads(content)
  const list = tab === 'open' ? open : resolved

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid="board-comments-pill"
        aria-expanded={menuOpen}
        aria-haspopup="dialog"
        onClick={() => setMenuOpen((prev) => !prev)}
        className={cn(
          'studio-ghost inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[0.78125rem] font-medium whitespace-nowrap transition-colors',
          menuOpen
            ? 'border-transparent bg-accent-soft text-accent-text'
            : 'border-line bg-bg text-text hover:bg-hover',
        )}
      >
        <ChatBubbleIcon size={15} aria-hidden />
        <span>{c.title}</span>
        {open.length > 0 && (
          <span
            data-testid="board-comments-open-count"
            className="inline-grid h-4.5 min-w-4.5 place-items-center rounded-full bg-accent px-1 font-mono text-[0.625rem] font-semibold text-on-accent tabular-nums"
          >
            {open.length}
          </span>
        )}
      </button>

      {menuOpen && (
        <section
          dir={dirOf(locale)}
          role="dialog"
          aria-label={c.title}
          data-testid="board-comments-panel"
          onPointerDown={(event) => event.stopPropagation()}
          className="pop-in absolute inset-e-0 top-full z-30 mt-2 flex w-80 flex-col overflow-hidden rounded-[1.125rem] border border-line-strong bg-bg/96 backdrop-blur-md"
        >
          <div className="p-2 pb-1.5">
            <div
              role="tablist"
              aria-label={c.title}
              className="grid grid-cols-2 gap-1 rounded-[0.625rem] bg-surface p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'open'}
                data-testid="board-comments-tab-open"
                onClick={() => setTab('open')}
                className={cn(
                  'inline-flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-[0.4375rem] text-caption font-medium transition-colors',
                  tab === 'open' ? 'bg-bg text-text' : 'text-muted hover:text-text',
                )}
              >
                <span>{c.openTab}</span>
                <span className="font-mono text-[0.65625rem] text-subtle tabular-nums">{open.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'resolved'}
                data-testid="board-comments-tab-resolved"
                onClick={() => setTab('resolved')}
                className={cn(
                  'inline-flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-[0.4375rem] text-caption font-medium transition-colors',
                  tab === 'resolved' ? 'bg-bg text-text' : 'text-muted hover:text-text',
                )}
              >
                <span>{c.resolvedTab}</span>
                <span className="font-mono text-[0.65625rem] text-subtle tabular-nums">{resolved.length}</span>
              </button>
            </div>
          </div>

          <div className="flex max-h-[min(24rem,calc(100dvh-10rem))] flex-col gap-1 overflow-y-auto px-2 pb-2">
            {list.length === 0 ? (
              <div className="px-3 py-6 text-center">
                <p className="text-small font-medium text-text">{tab === 'open' ? c.emptyOpen : c.emptyResolved}</p>
                {tab === 'open' && canEdit && <p className="mt-1 text-caption text-muted">{c.emptyHint}</p>}
              </div>
            ) : (
              list.map((thread) => {
                const active = thread.id === openCommentId
                const meta = [
                  thread.replyCount > 0 ? counted(locale, items.replyCount, thread.replyCount) : null,
                  pageCount > 1 && thread.pageName ? thread.pageName : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
                return (
                  <div
                    key={thread.id}
                    data-testid={`board-comment-list-item-${thread.id}`}
                    className={cn(
                      'group flex flex-col gap-1.5 rounded-[0.75rem] p-2.5 transition-colors',
                      active ? 'bg-accent-soft' : 'hover:bg-hover',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectComment(thread.id, thread.pageId)
                        setMenuOpen(false)
                      }}
                      className="flex w-full cursor-pointer flex-col gap-1 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="grid size-5 shrink-0 place-items-center rounded-full bg-cur font-mono text-[0.5625rem] font-semibold text-text">
                            {initialsOf(thread.comment.author)}
                          </span>
                          <span className="truncate text-caption font-medium text-text">{thread.comment.author}</span>
                        </div>
                        <span className="shrink-0 font-mono text-[0.625rem] text-subtle">
                          {formatRelativeTime(locale, thread.comment.createdAt, now)}
                        </span>
                      </div>
                      <p dir="auto" className="line-clamp-2 text-small leading-snug text-text">
                        {thread.comment.text}
                      </p>
                    </button>

                    {(meta || canEdit) && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[0.625rem] text-subtle">{meta}</span>
                        {canEdit &&
                          (thread.comment.resolved ? (
                            <button
                              type="button"
                              onClick={() => onToggleResolve(thread.id, false)}
                              className="inline-flex h-5.5 shrink-0 cursor-pointer items-center rounded-full bg-surface px-2 text-[0.6875rem] font-medium text-text transition-colors hover:bg-accent-soft hover:text-accent-text"
                            >
                              {items.reopen}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onToggleResolve(thread.id, true)}
                              className="inline-flex h-5.5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 text-[0.6875rem] font-medium text-muted transition-colors hover:bg-accent-soft hover:text-accent-text"
                            >
                              <CheckIcon size={11} aria-hidden />
                              <span>{items.resolve}</span>
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </section>
      )}
    </div>
  )
}
