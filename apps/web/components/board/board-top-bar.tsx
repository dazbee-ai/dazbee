'use client'

// Floating top chrome on the Board canvas (`mocks/04-board`): back button, breadcrumb pill with
// live sync status, active collaborator avatars, Comments menu, and Share copy-link button.
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

import type { RemoteBoardPresence } from '@dazbee/doc/board-sync'
import { type Access, type BoardContent, type BoardPageId, orderedBoardPages, PEOPLE_COLOURS } from '@dazbee/schema'

import { CaretLeftIcon, CheckIcon, FolderIcon, ShareFatIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import type { BoardLinkStatus } from '@/lib/board/board-link.ts'
import { projectPath, projectsPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { initialsOf } from '@/lib/initials.ts'

import { BoardCommentsMenu } from './board-comments-menu.tsx'

export function collaboratorColour(colourIndex: number): string {
  return PEOPLE_COLOURS[Math.abs(colourIndex) % PEOPLE_COLOURS.length] ?? PEOPLE_COLOURS[0]
}

export function BoardTopBar({
  workspaceId,
  brandId,
  projectId,
  projectName,
  boardName,
  content,
  status,
  access,
  pendingCount,
  presences,
  openCommentId,
  canEdit,
  onSelectComment,
  onToggleResolveComment,
}: {
  workspaceId: string
  brandId: string
  projectId: string | null
  projectName: string | null
  boardName: string
  content: BoardContent
  status: BoardLinkStatus
  access: Access
  pendingCount: number
  presences: readonly RemoteBoardPresence[]
  openCommentId: string | null
  canEdit: boolean
  onSelectComment: (commentId: string, pageId: BoardPageId) => void
  onToggleResolveComment: (commentId: string, resolved: boolean) => void
}) {
  const t = useMessages()
  const b = t.board
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current)
    }
  }, [])

  const backHref = projectId ? projectPath(workspaceId, brandId, projectId) : projectsPath(workspaceId, brandId)

  const statusLabel =
    access === 'view'
      ? b.status.viewOnly
      : status === 'connecting'
        ? b.status.connecting
        : status === 'reconnecting'
          ? b.status.reconnecting
          : pendingCount > 0
            ? b.status.saving
            : b.status.saved

  const pagesById = new Map(orderedBoardPages(content).map((p) => [p.id, p.page.name]))

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current)
      copiedTimer.current = window.setTimeout(() => {
        setCopied(false)
        copiedTimer.current = null
      }, 1800)
    } catch {
      // Clipboard may be unavailable outside secure origins.
    }
  }

  return (
    <header className="pointer-events-none absolute inset-x-5 top-4 z-20 flex items-center justify-between gap-3 md:inset-s-7 md:inset-e-5 md:top-5">
      {/* Start: Unified Back + Breadcrumb + Sync pill */}
      <div className="pointer-events-auto flex h-9 min-w-0 items-center gap-2 rounded-[0.625rem] border border-line bg-side ps-1.5 pe-3 text-small shadow-panel">
        <Link
          href={backHref}
          aria-label={projectId ? b.backToProject : b.backToProjects}
          data-testid="board-back-link"
          className={cn(
            'grid size-6.5 shrink-0 place-items-center rounded-md text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text active:bg-pressed',
            FOCUS_RING,
          )}
        >
          <CaretLeftIcon size={14} aria-hidden className="rtl:-scale-x-100" />
        </Link>

        <span aria-hidden className="h-4 w-px shrink-0 bg-line" />

        <div className="flex min-w-0 items-center gap-1.5">
          <FolderIcon size={14} aria-hidden className="shrink-0 text-muted" />
          {projectName ? (
            <>
              <Link
                href={backHref}
                className="max-w-[12rem] truncate font-medium text-text transition-colors hover:text-accent-text"
              >
                {projectName}
              </Link>
              <span aria-hidden className="text-muted">
                /
              </span>
              <span className="shrink-0 font-semibold text-text">{b.title}</span>
            </>
          ) : (
            <span className="max-w-[14rem] truncate font-semibold text-text">{boardName}</span>
          )}
          <span
            data-testid="board-sync-status"
            className={cn(
              'ms-1 shrink-0 font-mono text-micro',
              status === 'reconnecting' ? 'text-danger' : 'text-muted',
            )}
          >
            {statusLabel}
          </span>
        </div>
      </div>

      {/* End: Unified Collaborators + Comments + Share bar */}
      <div className="pointer-events-auto flex h-9 items-center gap-1.5 rounded-[0.625rem] border border-line bg-side px-1.5 shadow-panel">
        {presences.length > 0 && (
          <>
            <div className="flex items-center -space-x-1.25 ps-1" data-testid="board-collaborators">
              {presences.slice(0, 5).map((person) => {
                const pageName = person.presence.pageId ? pagesById.get(person.presence.pageId) : undefined
                const tip = pageName ? `${person.name} (${pageName})` : person.name
                return (
                  <span
                    key={person.tabId}
                    title={tip}
                    className="grid size-6 place-items-center rounded-full text-micro font-semibold text-white ring-2 ring-side"
                    style={{ backgroundColor: collaboratorColour(person.colour) }}
                  >
                    {initialsOf(person.name)}
                  </span>
                )
              })}
            </div>
            <span aria-hidden className="h-4 w-px shrink-0 bg-line" />
          </>
        )}

        <div className="[&_[data-testid=board-comments-pill]]:h-6.5 [&_[data-testid=board-comments-pill]]:rounded-md [&_[data-testid=board-comments-pill]]:border-transparent [&_[data-testid=board-comments-pill]]:px-2.5 [&_[data-testid=board-comments-pill]]:text-caption [&_[data-testid=board-comments-pill][aria-expanded=false]]:bg-surface [&_[data-testid=board-comments-pill][aria-expanded=false]]:hover:bg-hover">
          <BoardCommentsMenu
            content={content}
            openCommentId={openCommentId}
            canEdit={canEdit}
            onSelectComment={onSelectComment}
            onToggleResolve={onToggleResolveComment}
          />
        </div>

        <button
          type="button"
          onClick={() => void handleShare()}
          className={cn(
            'inline-flex h-6.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-caption font-medium whitespace-nowrap transition-colors duration-[var(--chrome-fast)] active:bg-pressed',
            copied ? 'bg-accent-soft text-accent-text' : 'bg-surface text-text hover:bg-hover',
            FOCUS_RING,
          )}
        >
          {copied ? <CheckIcon size={14} aria-hidden /> : <ShareFatIcon size={14} aria-hidden />}
          <span>{copied ? b.copied : b.share}</span>
        </button>
      </div>
    </header>
  )
}
