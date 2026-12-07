'use client'

// A picked picture's settings. A picture with an AI part (`mood-take-picked`): its versions, More like
// this, Refine and Resize, Pull colours, a More menu with Copy as PNG, Download, Star, Group in
// section, Move to page, lock and Delete, and Make editable. Any other picture (`mood-picture-picked`):
// Pull colours, Replace, Copy as PNG, Download, lock and Delete.
import * as Popover from '@radix-ui/react-popover'
import { type ReactNode, useRef, useState } from 'react'

import type { BoardAction } from '@dazbee/editor/board'
import type { BoardPage, BoardPageId, BoardPicture } from '@dazbee/schema'

import {
  ArrowsClockwiseIcon,
  CaretDownIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  CornersOutIcon,
  DotsThreeIcon,
  DownloadSimpleIcon,
  EyedropperIcon,
  FilesIcon,
  FrameCornersIcon,
  ImageIcon,
  LockSimpleIcon,
  MagicWandIcon,
  StackIcon,
  StarIcon,
  TrashIcon,
} from '@/components/ui/icons.tsx'
import { Menu, MenuDivider, MenuItem, MenuSub } from '@/components/ui/menu.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { downloadName } from './download-name.ts'
import { BarButton, BarDivider } from './settings-bar.tsx'

/** A More menu row: its icon and words. */
function Row({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <span className="flex items-center gap-2">
      {icon}
      <span>{label}</span>
    </span>
  )
}

export function PictureSettings({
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
  onPullColours,
  onReplace,
  run,
}: {
  workspaceId: string
  brandId: string
  takeId: string
  take: BoardPicture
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
  onPullColours: (pictureId: string) => void
  onReplace: (pictureId: string, file: File) => void
  run: (action: BoardAction) => void
}) {
  const t = useMessages()
  const a = t.board.ai
  const sel = t.board.selection
  const s = t.board.settings
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const versions = take.ai?.versions ?? []
  const shown = Boolean(take.assetId) && (take.ai?.state ?? 'ready') === 'ready'
  const activeVersionIdx = versions.findIndex((v) => v.assetId === take.assetId)
  const shownVersionNum = activeVersionIdx >= 0 ? activeVersionIdx + 1 : versions.length
  const locked = take.locked === true
  const download = async () => {
    const response = await fetch(brandPath(workspaceId, brandId, 'assets', take.assetId ?? ''))
    if (!response.ok) return
    const blob = await response.blob()
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = downloadName(take.name, blob.type)
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 0)
  }
  const pull = shown && (
    <BarButton
      icon={<EyedropperIcon size={14} aria-hidden />}
      label={s.pullColours}
      testId="picture-pull-colours"
      onClick={() => onPullColours(takeId)}
    />
  )

  if (!take.ai)
    return (
      <>
        {pull}
        <BarButton
          icon={<ArrowsClockwiseIcon size={14} aria-hidden />}
          label={s.replace}
          disabled={locked}
          testId="picture-replace"
          onClick={() => fileRef.current?.click()}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          name="replace-picture"
          data-testid="picture-replace-file"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) onReplace(takeId, file)
            event.target.value = ''
          }}
        />
        <BarDivider />
        {shown && (
          <>
            <BarButton
              iconOnly
              icon={<ImageIcon size={14} aria-hidden />}
              label={s.copyPng}
              testId="picture-copy-png"
              onClick={() => run('copyPng')}
            />
            <BarButton
              iconOnly
              icon={<DownloadSimpleIcon size={14} aria-hidden />}
              label={a.download}
              testId="picture-download"
              onClick={() => void download()}
            />
          </>
        )}
        <BarButton
          iconOnly
          icon={<LockSimpleIcon size={14} aria-hidden />}
          label={locked ? s.unlock : s.lock}
          pressed={locked}
          testId="picture-lock"
          onClick={() => run('lock')}
        />
        <BarButton
          iconOnly
          icon={<TrashIcon size={14} aria-hidden />}
          label={sel.delete}
          testId="picture-delete"
          onClick={() => run('delete')}
        />
      </>
    )

  return (
    <>
      {versions.length > 1 && (
        <>
          <span aria-hidden className="mx-0.75 h-4.5 w-px bg-line" />
          <Popover.Root open={versionsOpen} onOpenChange={setVersionsOpen}>
            <Popover.Trigger asChild>
              <button
                type="button"
                data-testid="take-action-versions"
                className="studio-ghost inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-surface ps-2.5 pe-2 font-mono text-[0.71875rem] font-medium whitespace-nowrap text-text tabular-nums"
              >
                <ClockIcon size={14} aria-hidden />
                <span>{format(a.versions, { n: shownVersionNum, total: versions.length })}</span>
                <CaretDownIcon size={12} aria-hidden className="text-muted" />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                side="bottom"
                align="center"
                sideOffset={8}
                className="pop-in z-40 max-h-72 w-64 overflow-y-auto rounded-[0.875rem] border border-line-strong bg-bg p-1.5 outline-none"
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
                      <span className="size-8 shrink-0 overflow-hidden rounded-[0.375rem] border border-line bg-raised">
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

      {shown && (
        <>
          <BarButton
            icon={<CopyIcon size={14} aria-hidden />}
            label={a.moreLikeThis}
            disabled={busy}
            testId="take-action-more-like-this"
            onClick={() => onMoreLikeThis(takeId)}
          />
          <BarButton
            icon={<MagicWandIcon size={14} aria-hidden />}
            label={a.refine}
            disabled={busy}
            testId="take-action-refine"
            onClick={() => onOpenRefine(takeId)}
          />
          <BarButton
            icon={<CornersOutIcon size={14} aria-hidden />}
            label={a.resize}
            disabled={busy}
            testId="take-action-resize"
            onClick={() => onOpenResize(takeId)}
          />
          <BarDivider />
          {pull}
        </>
      )}

      <Menu
        open={moreOpen}
        onOpenChange={setMoreOpen}
        label={a.moreActions}
        place={{ side: 'bottom', align: 'end', sideOffset: 8 }}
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
        {shown && (
          <MenuItem label={s.copyPng} onSelect={() => run('copyPng')}>
            <Row icon={<ImageIcon size={14} aria-hidden className="text-muted" />} label={s.copyPng} />
          </MenuItem>
        )}
        {shown && (
          <MenuItem label={a.download} onSelect={() => void download()}>
            <Row icon={<DownloadSimpleIcon size={14} aria-hidden className="text-muted" />} label={a.download} />
          </MenuItem>
        )}
        <MenuItem label={take.starred ? sel.unstar : sel.star} onSelect={() => onToggleStar(takeId)}>
          <Row
            icon={
              <StarIcon
                size={14}
                weight={take.starred ? 'fill' : 'regular'}
                aria-hidden
                className={take.starred ? 'text-accent-text' : 'text-muted'}
              />
            }
            label={take.starred ? sel.unstar : sel.star}
          />
        </MenuItem>
        <MenuItem label={sel.groupSection} onSelect={onGroupInSection}>
          <Row icon={<FrameCornersIcon size={14} aria-hidden className="text-muted" />} label={sel.groupSection} />
        </MenuItem>
        {otherPages.length > 0 && (
          <MenuSub label={sel.moveToPage} testId="take-move-page-sub">
            {otherPages.map((target) => (
              <MenuItem key={target.id} label={target.page.name} onSelect={() => onMoveToPage(target.id)}>
                <Row icon={<FilesIcon size={13} aria-hidden className="text-muted" />} label={target.page.name} />
              </MenuItem>
            ))}
          </MenuSub>
        )}
        <MenuItem label={locked ? s.unlock : s.lock} onSelect={() => run('lock')}>
          <Row
            icon={<LockSimpleIcon size={14} aria-hidden className="text-muted" />}
            label={locked ? s.unlock : s.lock}
          />
        </MenuItem>
        <MenuDivider />
        <MenuItem label={sel.delete} danger onSelect={() => run('delete')}>
          <Row icon={<TrashIcon size={14} aria-hidden />} label={sel.delete} />
        </MenuItem>
      </Menu>

      {shown && (
        <BarButton
          icon={<StackIcon size={14} aria-hidden />}
          label={a.makeEditable}
          disabled={busy}
          testId="take-action-make-editable"
          onClick={() => onMakeEditable([takeId])}
        />
      )}
    </>
  )
}
