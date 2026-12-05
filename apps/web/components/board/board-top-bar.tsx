'use client'

// Floating top chrome on the Board canvas (`mocks/04-board`): back button, breadcrumb pill with
// live sync status, active collaborator avatars, Share copy-link button, and Zoom menu pill.
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

import type { RemoteBoardPresence } from '@dazbee/doc/board-sync'
import { zoomPercent } from '@dazbee/editor/camera'
import { type Access, type BoardContent, orderedBoardPages, PEOPLE_COLOURS } from '@dazbee/schema'

import { CaretDownIcon, CaretLeftIcon, CheckIcon, FolderIcon, ShareFatIcon } from '@/components/ui/icons.tsx'
import { Menu, MenuDivider, MenuItem } from '@/components/ui/menu.tsx'
import type { BoardLinkStatus } from '@/lib/board/board-link.ts'
import { projectPath, projectsPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { initialsOf } from '@/lib/initials.ts'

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
  zoom,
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

  const zoomText = `${zoomPercent(zoom)}%`

  return (
    <header className="pointer-events-none absolute inset-x-4 top-4 z-20 flex items-center justify-between gap-3">
      {/* Start: Back + Breadcrumb pill */}
      <div className="pointer-events-auto flex min-w-0 items-center gap-2">
        <Link
          href={backHref}
          aria-label={projectId ? b.backToProject : b.backToProjects}
          data-testid="board-back-link"
          className="grid size-9 shrink-0 place-items-center rounded-full border border-line bg-bg/92 text-text shadow-panel backdrop-blur-md transition-colors hover:border-line-strong hover:bg-hover"
        >
          <CaretLeftIcon size={15} weight="bold" aria-hidden className="rtl:-scale-x-100" />
        </Link>

        <div className="flex h-9 min-w-0 items-center gap-2 rounded-full border border-line bg-bg/92 px-3.5 text-small shadow-panel backdrop-blur-md">
          <FolderIcon size={14} aria-hidden className="shrink-0 text-muted" />
          {projectName ? (
            <>
              <Link
                href={backHref}
                className="max-w-[12rem] truncate font-medium text-muted transition-colors hover:text-text"
              >
                {projectName}
              </Link>
              <span aria-hidden className="text-subtle">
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
              'shrink-0 ps-1 font-mono text-caption',
              status === 'reconnecting' ? 'text-danger' : 'text-subtle',
            )}
          >
            {statusLabel}
          </span>
        </div>
      </div>

      {/* End: Collaborators + Share + Zoom pill */}
      <div className="pointer-events-auto flex items-center gap-2">
        {presences.length > 0 && (
          <div className="flex items-center -space-x-1.5 pe-1" data-testid="board-collaborators">
            {presences.slice(0, 5).map((person) => {
              const pageName = person.presence.pageId ? pagesById.get(person.presence.pageId) : undefined
              const tip = pageName ? `${person.name} (${pageName})` : person.name
              return (
                <span
                  key={person.tabId}
                  title={tip}
                  className="grid size-8 place-items-center rounded-full border-2 border-bg font-mono text-[11px] font-semibold text-white shadow-sm"
                  style={{ backgroundColor: collaboratorColour(person.colour) }}
                >
                  {initialsOf(person.name)}
                </span>
              )
            })}
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleShare()}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line-strong bg-bg/92 px-3.5 text-small font-medium text-text shadow-panel backdrop-blur-md transition-colors hover:border-text hover:bg-hover"
        >
          {copied ? <CheckIcon size={14} aria-hidden /> : <ShareFatIcon size={14} aria-hidden />}
          <span>{copied ? b.copied : b.share}</span>
        </button>

        <Menu
          open={zoomMenuOpen}
          onOpenChange={setZoomMenuOpen}
          label={b.zoom.label}
          place={{ side: 'bottom', align: 'end', sideOffset: 6 }}
          trigger={
            <button
              type="button"
              data-testid="board-zoom-pill"
              className="inline-flex h-9 min-w-[4.5rem] cursor-pointer items-center justify-center gap-1 rounded-full border border-line bg-bg/92 px-3 font-mono text-small text-text shadow-panel backdrop-blur-md transition-colors hover:border-line-strong hover:bg-hover tabular-nums"
            >
              <span>{zoomText}</span>
              <CaretDownIcon size={11} aria-hidden className="text-subtle" />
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
