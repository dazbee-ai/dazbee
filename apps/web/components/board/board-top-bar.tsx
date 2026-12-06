'use client'

// The Board's top bar (`mocks/04-board`): Back, the breadcrumb with the sync state, the Pages pill
// beside it; then who is here as avatars, Share (copies the board's link) and the zoom menu.
import Link from 'next/link'
import { type ReactNode, useEffect, useRef, useState } from 'react'

import type { RemoteBoardPresence } from '@dazbee/doc/board-sync'
import { zoomPercent } from '@dazbee/editor/camera'
import { type Access, type BoardContent, orderedBoardPages } from '@dazbee/schema'

import { Avatar } from '@/components/ui/avatar.tsx'
import { Button, buttonStyles } from '@/components/ui/button.tsx'
import { CaretDownIcon, CaretLeftIcon, CheckIcon, FolderIcon, ShareFatIcon } from '@/components/ui/icons.tsx'
import { Menu, MenuDivider, MenuItem } from '@/components/ui/menu.tsx'
import type { BoardLinkStatus } from '@/lib/board/board-link.ts'
import { projectPath, projectsPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

/** How many people the top bar shows as avatars before it stops. */
const MAX_AVATARS = 5
/** The looks the mocks give the people here, in turn: cobalt, ink, then quiet. */
const PERSON_LOOKS = ['', 'bg-text text-bg', 'bg-surface text-text'] as const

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
  zoom,
  pagesPill,
  onZoomIn,
  onZoomOut,
  onZoomFit,
  onZoomHundred,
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
  zoom: number
  /** The Pages pill, beside the breadcrumb. */
  pagesPill: ReactNode
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomFit: () => void
  onZoomHundred: () => void
}) {
  const t = useMessages()
  const b = t.board
  const [copied, setCopied] = useState(false)
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false)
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

  const zoomText = `${zoomPercent(zoom)}%`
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
    <header className="pointer-events-none absolute inset-x-4 top-4 z-20 flex items-center justify-between gap-3 md:inset-s-10 md:inset-e-6 md:top-9">
      <div className="pointer-events-auto flex min-w-0 items-center gap-2">
        <Link
          href={backHref}
          aria-label={projectId ? b.backToProject : b.backToProjects}
          data-testid="board-back-link"
          className={cn(buttonStyles({ variant: 'secondary', size: 'lg' }), 'size-11 bg-bg px-0')}
        >
          <CaretLeftIcon size={16} aria-hidden className="rtl:-scale-x-100" />
        </Link>

        <div className="flex h-11 min-w-0 items-center gap-2 rounded-full border border-line bg-bg ps-3.5 pe-4 text-ctl-sm">
          <FolderIcon size={15} aria-hidden className="shrink-0 text-text" />
          {projectName ? (
            <>
              <Link
                href={backHref}
                className="max-w-48 truncate font-medium text-text transition-colors duration-[var(--chrome-fast)] hover:text-accent-text"
              >
                {projectName}
              </Link>
              <span aria-hidden className="text-muted">
                /
              </span>
              <span className="shrink-0 font-semibold text-text">{b.title}</span>
            </>
          ) : (
            <span className="max-w-56 truncate font-semibold text-text">{boardName}</span>
          )}
          <span
            data-testid="board-sync-status"
            className={cn(
              'ms-1.5 shrink-0 font-mono text-micro',
              status === 'reconnecting' ? 'text-danger' : 'text-muted',
            )}
          >
            {statusLabel}
          </span>
        </div>

        {pagesPill}
      </div>

      <div className="pointer-events-auto flex items-center gap-2">
        {presences.length > 0 && (
          <div className="flex items-center pe-1.5" data-testid="board-collaborators">
            {presences.slice(0, MAX_AVATARS).map((person, index) => {
              const pageName = person.presence.pageId ? pagesById.get(person.presence.pageId) : undefined
              return (
                <span
                  key={person.tabId}
                  title={pageName ? `${person.name} (${pageName})` : person.name}
                  className="-me-1.5 rounded-full ring-2 ring-bg last:me-0"
                >
                  <Avatar name={person.name} size="md" className={PERSON_LOOKS[index % PERSON_LOOKS.length] ?? ''} />
                </span>
              )
            })}
          </div>
        )}

        <Button variant="outline" size="lg" onClick={() => void handleShare()} className="ps-3.5 text-body">
          {copied ? <CheckIcon size={16} aria-hidden /> : <ShareFatIcon size={16} aria-hidden />}
          <span>{copied ? b.copied : b.share}</span>
        </Button>

        <Menu
          open={zoomMenuOpen}
          onOpenChange={setZoomMenuOpen}
          label={b.zoom.label}
          place={{ side: 'bottom', align: 'end', sideOffset: 6 }}
          trigger={
            <button
              type="button"
              data-testid="board-zoom-pill"
              className={cn(
                buttonStyles({ variant: 'secondary', size: 'lg' }),
                'gap-1.5 bg-bg ps-3.5 pe-3 font-mono text-ctl-xs font-normal tabular-nums',
              )}
            >
              <span>{zoomText}</span>
              <CaretDownIcon size={12} aria-hidden className="text-muted" />
            </button>
          }
        >
          <MenuItem label={b.zoom.in} onSelect={onZoomIn} />
          <MenuItem label={b.zoom.out} onSelect={onZoomOut} />
          <MenuDivider />
          <MenuItem label={b.zoom.fit} onSelect={onZoomFit} />
          <MenuItem label={b.zoom.hundred} onSelect={onZoomHundred} />
        </Menu>
      </div>
    </header>
  )
}
