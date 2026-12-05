'use client'

// Floating action bar below a selected Take on the Board (`mocks/04-board` & `mocks/06-resize`):
// `More like this`, `Refine`, `Resize`, `Make editable`, `vN of M` version dropdown, and `⋯`
// overflow menu (`Star`, `Download`, `Group in section`, `Move to page`, `Delete`).
import * as Popover from '@radix-ui/react-popover'
import { useState } from 'react'

import type { BoardPage, BoardPageId, BoardTake } from '@dazbee/schema'

import {
  CaretDownIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  CornersOutIcon,
  DotsThreeIcon,
  DownloadSimpleIcon,
  FilesIcon,
  FrameCornersIcon,
  MagicWandIcon,
  StackIcon,
  StarIcon,
  TrashIcon,
} from '@/components/ui/icons.tsx'
import { Menu, MenuDivider, MenuItem, MenuSub } from '@/components/ui/menu.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export function TakeActionBar({
  workspaceId,
  brandId,
  takeId,
  take,
  otherPages,
  busy,
  onMoreLikeThis,
  onOpenRefine,
  onOpenResize,
  onMakeEditable,
  onSelectVersion,
  onToggleStar,
  onGroupInSection,
  onMoveToPage,
  onDelete,
}: {
  workspaceId: string
  brandId: string
  takeId: string
  take: BoardTake
  otherPages: readonly { id: BoardPageId; page: BoardPage }[]
  busy?: boolean
  onMoreLikeThis: (takeId: string) => void
  onOpenRefine: (takeId: string) => void
  onOpenResize: (takeId: string) => void
  onMakeEditable: (takeIds: string[]) => void
  onSelectVersion: (takeId: string, assetId: string) => void
  onToggleStar: (takeId: string) => void
  onGroupInSection: () => void
  onMoveToPage: (targetPageId: BoardPageId) => void
  onDelete: () => void
}) {
  const t = useMessages()
  const a = t.board.ai
  const sel = t.board.selection
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)

  const versions = take.versions ?? []
  const hasPicture = Boolean(take.assetId) && take.state === 'ready'
  const activeVersionIdx = versions.findIndex((v) => v.assetId === take.assetId)
  const shownVersionNum = activeVersionIdx >= 0 ? activeVersionIdx + 1 : versions.length

  return (
    <div
      dir="auto"
      data-testid="board-take-action-bar"
      onPointerDown={(event) => event.stopPropagation()}
      className="pointer-events-auto absolute bottom-[64px] start-1/2 z-20 flex max-w-[calc(100%-32px)] -translate-x-1/2 flex-wrap items-center justify-center gap-[2px] rounded-full border border-line-strong bg-bg p-[3px] lg:bottom-[20px]"
    >
      {hasPicture && (
        <>
          <button
            type="button"
            disabled={busy}
            data-testid="take-action-more-like-this"
            onClick={() => onMoreLikeThis(takeId)}
            className="studio-ghost inline-flex h-[32px] cursor-pointer items-center gap-[6px] rounded-full ps-[10px] pe-[12px] text-[12.5px] font-medium whitespace-nowrap text-text disabled:opacity-50"
          >
            <CopyIcon size={14} aria-hidden />
            <span>{a.moreLikeThis}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            data-testid="take-action-refine"
            onClick={() => onOpenRefine(takeId)}
            className="studio-ghost inline-flex h-[32px] cursor-pointer items-center gap-[6px] rounded-full ps-[10px] pe-[12px] text-[12.5px] font-medium whitespace-nowrap text-text disabled:opacity-50"
          >
            <MagicWandIcon size={14} aria-hidden />
            <span>{a.refine}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            data-testid="take-action-resize"
            onClick={() => onOpenResize(takeId)}
            className="studio-ghost inline-flex h-[32px] cursor-pointer items-center gap-[6px] rounded-full ps-[10px] pe-[12px] text-[12.5px] font-medium whitespace-nowrap text-text disabled:opacity-50"
          >
            <CornersOutIcon size={14} aria-hidden />
            <span>{a.resize}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            data-testid="take-action-make-editable"
            onClick={() => onMakeEditable([takeId])}
            className="studio-ghost inline-flex h-[32px] cursor-pointer items-center gap-[6px] rounded-full ps-[10px] pe-[12px] text-[12.5px] font-medium whitespace-nowrap text-text disabled:opacity-50"
          >
            <StackIcon size={14} aria-hidden />
            <span>{a.makeEditable}</span>
          </button>
        </>
      )}

      {versions.length > 1 && (
        <>
          <span aria-hidden className="mx-[3px] h-[18px] w-px bg-line" />
          <Popover.Root open={versionsOpen} onOpenChange={setVersionsOpen}>
            <Popover.Trigger asChild>
              <button
                type="button"
                data-testid="take-action-versions"
                className="studio-ghost inline-flex h-[32px] cursor-pointer items-center gap-[6px] rounded-full bg-surface ps-[10px] pe-[8px] font-mono text-[11.5px] font-medium whitespace-nowrap text-text tabular-nums"
              >
                <ClockIcon size={14} aria-hidden />
                <span>{format(a.versions, { n: shownVersionNum, total: versions.length })}</span>
                <CaretDownIcon size={12} aria-hidden className="text-muted" />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                side="top"
                align="center"
                sideOffset={8}
                className="pop-in z-40 max-h-72 w-64 overflow-y-auto rounded-[14px] border border-line-strong bg-bg p-1.5 shadow-popover outline-none"
              >
                {[...versions].reverse().map((ver, revIdx) => {
                  const num = versions.length - revIdx
                  const active = ver.assetId === take.assetId
                  return (
                    <button
                      key={`${ver.assetId}-${num}`}
                      type="button"
                      onClick={() => {
                        onSelectVersion(takeId, ver.assetId)
                        setVersionsOpen(false)
                      }}
                      className="flex w-full cursor-pointer items-center gap-2.5 rounded-row px-2 py-1.5 text-start text-small text-text hover:bg-hover"
                    >
                      <span className="size-8 shrink-0 overflow-hidden rounded-[6px] border border-line bg-raised">
                        <img
                          src={brandPath(workspaceId, brandId, 'assets', ver.assetId, 'thumbnail')}
                          alt=""
                          className="size-full object-cover"
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-mono text-caption font-semibold text-text">
                          {format(a.versionLabel, { n: num })}
                        </span>
                        <span className="block truncate text-caption text-muted">
                          {ver.message || t.board.refine.firstTake}
                        </span>
                      </span>
                      {active && <CheckIcon size={14} aria-hidden className="shrink-0 text-accent-text" />}
                    </button>
                  )
                })}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </>
      )}

      <Menu
        open={moreOpen}
        onOpenChange={setMoreOpen}
        label={a.moreActions}
        place={{ side: 'top', align: 'end', sideOffset: 8 }}
        trigger={
          <button
            type="button"
            aria-label={a.moreActions}
            data-testid="take-action-more"
            className="grid size-8 cursor-pointer place-items-center rounded-full text-muted transition-colors hover:bg-hover hover:text-text"
          >
            <DotsThreeIcon size={16} />
          </button>
        }
      >
        <MenuItem label={take.starred ? sel.unstar : sel.star} onSelect={() => onToggleStar(takeId)}>
          <span className="flex items-center gap-2">
            <StarIcon
              size={14}
              weight={take.starred ? 'fill' : 'regular'}
              aria-hidden
              className={take.starred ? 'text-accent-text' : 'text-muted'}
            />
            <span>{take.starred ? sel.unstar : sel.star}</span>
          </span>
        </MenuItem>

        {take.assetId && (
          <MenuItem
            label={a.download}
            onSelect={() => {
              const link = document.createElement('a')
              link.href = brandPath(workspaceId, brandId, 'assets', take.assetId ?? '')
              link.download = `${take.name || 'take'}.png`
              link.click()
            }}
          >
            <span className="flex items-center gap-2">
              <DownloadSimpleIcon size={14} aria-hidden className="text-muted" />
              <span>{a.download}</span>
            </span>
          </MenuItem>
        )}

        <MenuItem label={sel.groupSection} onSelect={onGroupInSection}>
          <span className="flex items-center gap-2">
            <FrameCornersIcon size={14} aria-hidden className="text-muted" />
            <span>{sel.groupSection}</span>
          </span>
        </MenuItem>

        {otherPages.length > 0 && (
          <MenuSub label={sel.moveToPage} testId="take-move-page-sub">
            {otherPages.map((target) => (
              <MenuItem key={target.id} label={target.page.name} onSelect={() => onMoveToPage(target.id)}>
                <span className="flex items-center gap-2">
                  <FilesIcon size={13} aria-hidden className="text-muted" />
                  <span>{target.page.name}</span>
                </span>
              </MenuItem>
            ))}
          </MenuSub>
        )}

        <MenuDivider />

        <MenuItem label={sel.delete} danger onSelect={onDelete}>
          <span className="flex items-center gap-2">
            <TrashIcon size={14} aria-hidden />
            <span>{sel.delete}</span>
          </span>
        </MenuItem>
      </Menu>
    </div>
  )
}
