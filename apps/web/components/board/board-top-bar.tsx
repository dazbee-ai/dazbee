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
    <header className="pointer-events-none absolute inset-x-4 top-[16px] z-20 flex items-center justify-between gap-3 sm:inset-x-[20px] md:inset-s-[28px] md:inset-e-[20px] md:top-[20px]">
      {/* Start: Back + Breadcrumb pill */}
      <div className="pointer-events-auto flex min-w-0 items-center gap-[6px]">
        <Link
          href={backHref}
          aria-label={projectId ? b.backToProject : b.backToProjects}
          data-testid="board-back-link"
          className="studio-ghost grid size-[36px] shrink-0 place-items-center rounded-full border border-line bg-bg text-text"
        >
          <CaretLeftIcon size={16} aria-hidden className="rtl:-scale-x-100" />
        </Link>

        <div className="flex h-[36px] min-w-0 items-center gap-[7px] rounded-full border border-line bg-bg ps-[12px] pe-[14px] text-[12.5px]">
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
              'ms-[5px] shrink-0 font-mono text-[10.5px]',
              status === 'reconnecting' ? 'text-danger' : 'text-muted',
            )}
          >
            {statusLabel}
          </span>
        </div>
      </div>

      {/* End: Collaborators + Share + Zoom pill */}
      <div className="pointer-events-auto flex items-center gap-[6px]">
        {presences.length > 0 && (
          <div className="flex items-center -space-x-[5px] pe-[4px]" data-testid="board-collaborators">
            {presences.slice(0, 5).map((person) => {
              const pageName = person.presence.pageId ? pagesById.get(person.presence.pageId) : undefined
              const tip = pageName ? `${person.name} (${pageName})` : person.name
              return (
                <span
                  key={person.tabId}
                  title={tip}
                  className="grid size-[28px] place-items-center rounded-full border border-text text-[11px] font-semibold text-white ring-2 ring-bg"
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
          className="studio-btn inline-flex h-[36px] cursor-pointer items-center gap-[6px] rounded-full border-[1.5px] border-text bg-bg ps-[12px] pe-[14px] text-[13px] font-semibold whitespace-nowrap text-text"
        >
          {copied ? <CheckIcon size={15} aria-hidden /> : <ShareFatIcon size={15} aria-hidden />}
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
              className="studio-ghost inline-flex h-[36px] cursor-pointer items-center justify-center gap-[5px] rounded-full border border-line bg-bg ps-[12px] pe-[10px] font-mono text-[11.5px] text-text tabular-nums"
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
