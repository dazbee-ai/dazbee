'use client'

// Full-width Brand Feeds listing table: clean horizontal rows with Feed, Count, Columns, Edited,
// inline rename, and a Studio row actions menu (Edit, Rename, Clone, Delete).
import { useState } from 'react'

import type { FeedSummary } from '@dazbee/schema'

import { Avatar } from '@/components/ui/avatar.tsx'
import {
  ArrowsClockwiseIcon,
  CopyIcon,
  DotsThreeIcon,
  PencilSimpleIcon,
  TextAaIcon,
  TrashIcon,
} from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Menu, MenuDivider, MenuItem } from '@/components/ui/menu.tsx'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { type Locale } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'

const DAY_MS = 24 * 60 * 60 * 1000

function EditedStamp({ iso, locale }: { iso: string; locale: Locale }) {
  const then = Date.parse(iso)
  if (!Number.isFinite(then)) return null
  const age = Date.now() - then
  if (age >= 0 && age < DAY_MS) {
    return <span className="text-small text-muted">{formatRelativeTime(locale, iso)}</span>
  }
  const date = new Intl.DateTimeFormat(locale, { month: 'short', day: '2-digit', year: 'numeric' }).format(then)
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(then)
  return (
    <span className="flex flex-col leading-snug">
      <span className="text-small text-text">{date}</span>
      <span className="text-micro text-muted tabular-nums">{time}</span>
    </span>
  )
}

function FeedRowActions({
  feed,
  canEdit,
  disabled,
  onEdit,
  onRename,
  onClone,
  onDelete,
}: {
  feed: FeedSummary
  canEdit: boolean
  disabled: boolean
  onEdit: () => void
  onRename: () => void
  onClone: () => void
  onDelete: () => void
}) {
  const v = useMessages().editor.variantsUi
  const [open, setOpen] = useState(false)
  return (
    <Menu
      open={open}
      onOpenChange={setOpen}
      label={v.feedActions}
      place={{ side: 'bottom', align: 'end', sideOffset: 6 }}
      className="w-44"
      trigger={
        <button
          type="button"
          disabled={disabled}
          aria-label={v.feedActions}
          data-testid={`feed-actions-${feed.id}`}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            'grid size-8 cursor-pointer place-items-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-text disabled:opacity-40',
            FOCUS_RING,
          )}
        >
          <DotsThreeIcon size={16} className="rotate-90" aria-hidden />
        </button>
      }
    >
      <MenuItem label={v.openTable} onSelect={onEdit}>
        <span className="flex items-center gap-2.5">
          <PencilSimpleIcon size={15} className="text-muted" aria-hidden />
          <span>{v.openTable}</span>
        </span>
      </MenuItem>
      {canEdit && (
        <>
          <MenuItem label={v.renameAction} onSelect={onRename}>
            <span className="flex items-center gap-2.5">
              <TextAaIcon size={15} className="text-muted" aria-hidden />
              <span>{v.renameAction}</span>
            </span>
          </MenuItem>
          <MenuItem label={v.cloneAction} onSelect={onClone}>
            <span className="flex items-center gap-2.5">
              <CopyIcon size={15} className="text-muted" aria-hidden />
              <span>{v.cloneAction}</span>
            </span>
          </MenuItem>
          <MenuDivider />
          <MenuItem label={v.deleteShort} danger onSelect={onDelete}>
            <span className="flex items-center gap-2.5">
              <TrashIcon size={15} aria-hidden />
              <span>{v.deleteShort}</span>
            </span>
          </MenuItem>
        </>
      )}
    </Menu>
  )
}

export function FeedsListTable({
  feeds,
  canEdit,
  loadingId,
  busy,
  onOpen,
  onRename,
  onClone,
  onDelete,
}: {
  feeds: readonly FeedSummary[]
  canEdit: boolean
  loadingId: string | null
  busy: boolean
  onOpen: (feedId: string) => void
  onRename: (feed: FeedSummary, nextName: string) => Promise<void>
  onClone: (feed: FeedSummary) => Promise<void>
  onDelete: (feed: FeedSummary) => void
}) {
  const v = useMessages().editor.variantsUi
  const locale = useLocale()
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')

  const startRename = (feed: FeedSummary) => {
    setRenamingId(feed.id)
    setDraftName(feed.name)
  }

  const commitRename = async (feed: FeedSummary) => {
    const trimmed = draftName.trim()
    setRenamingId(null)
    if (!trimmed || trimmed === feed.name) return
    await onRename(feed, trimmed)
  }

  return (
    <div
      ref={overlayScroll}
      data-testid="feeds-list-table"
      className="overflow-x-auto rounded-xl border border-line bg-side"
    >
      <table className="w-full min-w-[540px] border-collapse text-start">
        <thead>
          <tr className="border-b border-line text-tiny font-medium text-muted">
            <th scope="col" className="px-5 py-3 text-start font-medium">
              {v.feedColumn}
            </th>
            <th scope="col" className="w-28 px-4 py-3 text-center font-medium">
              {v.countColumn}
            </th>
            <th scope="col" className="w-28 px-4 py-3 text-center font-medium max-sm:hidden">
              {v.columnsColumn}
            </th>
            <th scope="col" className="w-28 px-4 py-3 text-center font-medium max-md:hidden">
              {v.createdByColumn}
            </th>
            <th scope="col" className="w-44 px-4 py-3 text-start font-medium">
              {v.editedColumn}
            </th>
            <th scope="col" className="w-14 px-3 py-3">
              <span className="sr-only">{v.feedActions}</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {feeds.map((feed) => {
            const isRenaming = renamingId === feed.id
            const isLoading = loadingId === feed.id
            return (
              <tr
                key={feed.id}
                onClick={() => {
                  if (!isRenaming && !busy) onOpen(feed.id)
                }}
                className={cn(
                  'group transition-colors duration-100',
                  !isRenaming && 'cursor-pointer hover:bg-hover/65',
                )}
              >
                <td className="px-5 py-3.5">
                  {isRenaming ? (
                    <input
                      type="text"
                      name={`rename-feed-${feed.id}`}
                      aria-label={v.feedName}
                      autoFocus
                      maxLength={120}
                      value={draftName}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setDraftName(e.target.value)}
                      onFocus={(e) => e.currentTarget.select()}
                      onBlur={() => void commitRename(feed)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void commitRename(feed)
                        } else if (e.key === 'Escape') {
                          e.preventDefault()
                          setRenamingId(null)
                        }
                      }}
                      className="h-8 w-full max-w-sm rounded-md border border-accent bg-field px-2.5 text-small font-medium text-text outline-none"
                    />
                  ) : (
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="truncate text-small font-medium text-text">{feed.name}</span>
                      {isLoading && (
                        <ArrowsClockwiseIcon size={14} className="shrink-0 animate-spin text-muted" aria-hidden />
                      )}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3.5 text-center text-small text-text tabular-nums">{feed.rowCount}</td>
                <td className="px-4 py-3.5 text-center text-small text-muted tabular-nums max-sm:hidden">
                  {feed.variableCount}
                </td>
                <td className="px-4 py-3.5 text-center max-md:hidden">
                  {feed.createdBy ? (
                    <span className="inline-flex justify-center">
                      <Tooltip label={feed.createdBy.name || feed.createdBy.email}>
                        <span className="inline-flex">
                          <Avatar
                            size="sm"
                            name={feed.createdBy.name || feed.createdBy.email}
                            label={feed.createdBy.name || feed.createdBy.email}
                          />
                        </span>
                      </Tooltip>
                    </span>
                  ) : (
                    <span className="text-small text-muted">{v.dash}</span>
                  )}
                </td>
                <td className="px-4 py-3.5">
                  <EditedStamp iso={feed.updatedAt} locale={locale} />
                </td>
                <td className="px-3 py-3.5 text-end" onClick={(e) => e.stopPropagation()}>
                  <FeedRowActions
                    feed={feed}
                    canEdit={canEdit}
                    disabled={busy}
                    onEdit={() => onOpen(feed.id)}
                    onRename={() => startRename(feed)}
                    onClone={() => void onClone(feed)}
                    onDelete={() => onDelete(feed)}
                  />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
