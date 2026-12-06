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

import { type BoardCameraStore, useBoardCamera } from './use-board-camera.ts'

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
  cameraStore,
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
  cameraStore: BoardCameraStore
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

      {/* End: Collaborators + Share + Zoom pill */}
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

        <button
          type="button"
          onClick={() => void handleShare()}
          className="studio-btn inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] border-text bg-bg ps-3 pe-3.5 text-[0.8125rem] font-semibold whitespace-nowrap text-text"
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
              className="studio-ghost inline-flex h-9 cursor-pointer items-center justify-center gap-1.25 rounded-full border border-line bg-bg ps-3 pe-2.5 font-mono text-[0.71875rem] text-text tabular-nums"
            >
              <ZoomPercent cameraStore={cameraStore} />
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

/** The zoom in percent, alone re-rendered as the camera moves, so the menu round it is not. */
function ZoomPercent({ cameraStore }: { cameraStore: BoardCameraStore }) {
  const text = `${zoomPercent(useBoardCamera(cameraStore).zoom)}%`
  return <span>{text}</span>
}
