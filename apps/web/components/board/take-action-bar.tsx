'use client'

// The bars under what is picked on the Board (`mocks/04-board`). One take picked: More like this,
// Refine, Resize, Make editable, its `vN of M` versions and a `⋯` menu (Star, Download, Group in
// section, Move to page, Delete). Several things picked: the count, Make editable and More like this
// for the ready takes, then Group in section, Move to page, Star, Delete and Clear.
import { type CSSProperties, useState } from 'react'

import type { BoardPage, BoardPageId, BoardTake } from '@dazbee/schema'

import { buttonStyles } from '@/components/ui/button.tsx'
import {
  CaretDownIcon,
  CheckIcon,
  ClockBackIcon,
  CopyIcon,
  CornersOutIcon,
  DotsThreeIcon,
  DownloadSimpleIcon,
  FilesIcon,
  HashIcon,
  MagicWandIcon,
  StackIcon,
  StarIcon,
  TrashIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { MENU_ITEM } from '@/components/ui/looks.ts'
import { Menu, MenuDivider, MenuItem, MenuSub } from '@/components/ui/menu.tsx'
import { Popover } from '@/components/ui/popover.tsx'
import type { BarPlace } from '@/lib/board/selection-anchor.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

/** A bar under the picked things: a white pill with a hairline edge. */
const BAR =
  'pointer-events-auto absolute z-20 flex items-center gap-0.5 rounded-full border border-line-strong bg-bg p-1'
/** One of a bar's actions: an icon and its words, 36 px tall. */
const BAR_BUTTON = cn(buttonStyles({ variant: 'ghost', size: 'md' }), 'gap-1.75 ps-2.75 pe-3.25 text-ctl-sm text-text')
/** The thin line between a bar's groups. */
const BAR_DIVIDER = 'mx-1 h-5.5 w-px shrink-0 bg-line'
/** Where the bars' menus open: above the bar when it sits low, else below. */
const BAR_MENU_PLACE = { side: 'top', align: 'end', sideOffset: 8 } as const

function placeStyle(place: BarPlace): CSSProperties {
  return {
    top: place.top,
    ...(place.left !== null ? { left: place.left } : {}),
    ...(place.right !== null ? { right: place.right } : {}),
  }
}

export function TakeActionBar({
  workspaceId,
  brandId,
  takeId,
  take,
  place,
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
  place: BarPlace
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
      style={placeStyle(place)}
      className={BAR}
    >
      {hasPicture && (
        <>
          <button
            type="button"
            disabled={busy}
            data-testid="take-action-more-like-this"
            onClick={() => onMoreLikeThis(takeId)}
            className={BAR_BUTTON}
          >
            <CopyIcon size={14} aria-hidden />
            <span>{a.moreLikeThis}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            data-testid="take-action-refine"
            onClick={() => onOpenRefine(takeId)}
            className={BAR_BUTTON}
          >
            <MagicWandIcon size={14} aria-hidden />
            <span>{a.refine}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            data-testid="take-action-resize"
            onClick={() => onOpenResize(takeId)}
            className={BAR_BUTTON}
          >
            <CornersOutIcon size={14} aria-hidden />
            <span>{a.resize}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            data-testid="take-action-make-editable"
            onClick={() => onMakeEditable([takeId])}
            className={BAR_BUTTON}
          >
            <StackIcon size={14} aria-hidden />
            <span>{a.makeEditable}</span>
          </button>
        </>
      )}

      {versions.length > 1 && (
        <>
          <span aria-hidden className={BAR_DIVIDER} />
          <Popover
            open={versionsOpen}
            onOpenChange={setVersionsOpen}
            label={t.board.refine.versionsTitle}
            place={BAR_MENU_PLACE}
            className="flex max-h-72 w-64 flex-col gap-0.5 p-1.5"
            trigger={
              <button
                type="button"
                data-testid="take-action-versions"
                className={cn(BAR_BUTTON, 'bg-surface ps-2.75 pe-2.5')}
              >
                <ClockBackIcon size={14} aria-hidden />
                <span className="font-mono text-ctl-xs tabular-nums">
                  {format(a.versions, { n: shownVersionNum, total: versions.length })}
                </span>
                <CaretDownIcon size={12} aria-hidden className="text-muted" />
              </button>
            }
          >
            {[...versions].reverse().map((ver, revIdx) => {
              const num = versions.length - revIdx
              const active = ver.assetId === take.assetId
              return (
                <button
                  key={`${ver.assetId}-${num}`}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    onSelectVersion(takeId, ver.assetId)
                    setVersionsOpen(false)
                  }}
                  className={cn(MENU_ITEM, 'h-auto justify-start py-1.5')}
                >
                  <span className="size-8 shrink-0 overflow-hidden rounded-md border border-line bg-surface">
                    <img
                      src={brandPath(workspaceId, brandId, 'assets', ver.assetId, 'thumbnail')}
                      alt=""
                      className="size-full object-cover"
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-mono text-caption font-semibold">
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
          </Popover>
        </>
      )}

      <Menu
        open={moreOpen}
        onOpenChange={setMoreOpen}
        label={a.moreActions}
        place={BAR_MENU_PLACE}
        trigger={
          <button
            type="button"
            aria-label={a.moreActions}
            data-testid="take-action-more"
            className={buttonStyles({ variant: 'ghost', size: 'icon' })}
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
            <HashIcon size={14} aria-hidden className="text-muted" />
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

export function SelectionBar({
  count,
  readyTakeIds,
  hasTakes,
  canGroup,
  allStarred,
  place,
  otherPages,
  busy,
  onMakeEditable,
  onMoreLikeThis,
  onGroupInSection,
  onMoveToPage,
  onStar,
  onDelete,
  onClear,
}: {
  count: number
  /** The picked takes that are ready, which Make editable and More like this work on. */
  readyTakeIds: readonly string[]
  hasTakes: boolean
  /** False when only sections are picked: a section can't be grouped into a new section. */
  canGroup: boolean
  allStarred: boolean
  place: BarPlace
  otherPages: readonly { id: BoardPageId; page: BoardPage }[]
  busy: boolean
  onMakeEditable: (takeIds: string[]) => void
  onMoreLikeThis: (takeId: string) => void
  onGroupInSection: () => void
  onMoveToPage: (targetPageId: BoardPageId) => void
  onStar: () => void
  onDelete: () => void
  onClear: () => void
}) {
  const t = useMessages()
  const b = t.board
  const sel = b.selection
  const [moveOpen, setMoveOpen] = useState(false)
  const firstReady = readyTakeIds[0] ?? null

  return (
    <div
      dir="auto"
      data-testid="board-selection-bar"
      onPointerDown={(event) => event.stopPropagation()}
      style={placeStyle(place)}
      className={BAR}
    >
      <span className="ps-3.5 pe-3 font-mono text-ctl-xs whitespace-nowrap text-muted tabular-nums">
        {format(sel.count, { n: count })}
      </span>

      {firstReady && (
        <>
          <button
            type="button"
            disabled={busy}
            data-testid="selection-make-editable"
            onClick={() => onMakeEditable([...readyTakeIds])}
            className={cn(buttonStyles({ variant: 'primary', size: 'md' }), 'gap-1.75 ps-2.75 pe-3.5 text-ctl-sm')}
          >
            <StackIcon size={14} aria-hidden />
            <span>{b.ai.makeEditable}</span>
          </button>
          <button type="button" disabled={busy} onClick={() => onMoreLikeThis(firstReady)} className={BAR_BUTTON}>
            <CopyIcon size={14} aria-hidden />
            <span>{b.ai.moreLikeThis}</span>
          </button>
          <span aria-hidden className={BAR_DIVIDER} />
        </>
      )}

      {canGroup && (
        <button type="button" onClick={onGroupInSection} className={BAR_BUTTON}>
          <HashIcon size={14} aria-hidden />
          <span>{sel.groupSection}</span>
        </button>
      )}

      {otherPages.length > 0 && (
        <Menu
          open={moveOpen}
          onOpenChange={setMoveOpen}
          label={sel.moveToPage}
          place={BAR_MENU_PLACE}
          trigger={
            <button type="button" data-testid="board-move-to-page" className={BAR_BUTTON}>
              <FilesIcon size={14} aria-hidden />
              <span>{sel.moveToPage}</span>
            </button>
          }
        >
          {otherPages.map((target) => (
            <MenuItem key={target.id} label={target.page.name} onSelect={() => onMoveToPage(target.id)} />
          ))}
        </Menu>
      )}

      {hasTakes && (
        <button type="button" data-testid="selection-star" onClick={onStar} className={BAR_BUTTON}>
          <StarIcon size={14} weight={allStarred ? 'fill' : 'regular'} aria-hidden />
          <span>{allStarred ? sel.unstar : sel.star}</span>
        </button>
      )}

      <button type="button" onClick={onDelete} className={BAR_BUTTON}>
        <TrashIcon size={14} aria-hidden />
        <span>{sel.delete}</span>
      </button>

      <span aria-hidden className={BAR_DIVIDER} />

      <button
        type="button"
        aria-label={b.makeEditable.clear}
        onClick={onClear}
        className={buttonStyles({ variant: 'ghost', size: 'icon' })}
      >
        <XIcon size={14} aria-hidden />
      </button>
    </div>
  )
}
