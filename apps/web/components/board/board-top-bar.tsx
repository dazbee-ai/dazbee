'use client'

// Floating top chrome on the Board canvas (`mocks/04-board`): back button, breadcrumb pill with
// live sync status, active collaborator avatars, Comments menu, and Share copy-link button.
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

import type { RemoteBoardPresence } from '@dazbee/doc/board-sync'
import { type Access, type BoardContent, type BoardPageId, orderedBoardPages, PEOPLE_COLOURS } from '@dazbee/schema'

import { CaretLeftIcon, CheckIcon, FolderIcon, ShareFatIcon } from '@/components/ui/icons.tsx'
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
    <header className="pointer-events-none absolute inset-x-4 top-4 z-20 flex items-center justify-between gap-3 sm:inset-x-5 md:inset-s-7 md:inset-e-5 md:top-5">
      {/* Start: Back + Breadcrumb pill */}
      <div className="pointer-events-auto flex min-w-0 items-center gap-1.5">
        <Link
          href={backHref}
          aria-label={projectId ? b.backToProject : b.backToProjects}
          data-testid="board-back-link"
          className="studio-ghost grid size-9 shrink-0 place-items-center rounded-full border border-line bg-bg text-text"
        >
          <CaretLeftIcon size={16} aria-hidden className="rtl:-scale-x-100" />
        </Link>

        <div className="flex h-9 min-w-0 items-center gap-1.75 rounded-full border border-line bg-bg ps-3 pe-3.5 text-[0.78125rem]">
          <FolderIcon size={14} aria-hidden className="shrink-0 text-text" />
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
              'ms-1.25 shrink-0 font-mono text-[0.65625rem]',
              status === 'reconnecting' ? 'text-danger' : 'text-muted',
            )}
          >
            {statusLabel}
          </span>
        </div>
      </div>

      {/* End: Collaborators + Comments + Share */}
      <div className="pointer-events-auto flex items-center gap-1.5">
        {presences.length > 0 && (
          <div className="flex items-center -space-x-1.25 pe-1" data-testid="board-collaborators">
            {presences.slice(0, 5).map((person) => {
              const pageName = person.presence.pageId ? pagesById.get(person.presence.pageId) : undefined
              const tip = pageName ? `${person.name} (${pageName})` : person.name
              return (
                <span
                  key={person.tabId}
                  title={tip}
                  className="grid size-7 place-items-center rounded-full border border-text text-[0.6875rem] font-semibold text-white ring-2 ring-bg"
                  style={{ backgroundColor: collaboratorColour(person.colour) }}
                >
                  {initialsOf(person.name)}
                </span>
              )
            })}
          </div>
        )}

        <BoardCommentsMenu
          content={content}
          openCommentId={openCommentId}
          canEdit={canEdit}
          onSelectComment={onSelectComment}
          onToggleResolve={onToggleResolveComment}
        />

        <button
          type="button"
          onClick={() => void handleShare()}
          className="studio-btn inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-accent-soft ps-3 pe-3.5 text-[0.8125rem] font-semibold whitespace-nowrap text-accent-text"
        >
          {copied ? <CheckIcon size={15} aria-hidden /> : <ShareFatIcon size={15} aria-hidden />}
          <span>{copied ? b.copied : b.share}</span>
        </button>
      </div>
    </header>
  )
}
