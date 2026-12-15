'use client'

// Searchable popover for picking a Brand Feed inside the editor's Variables flyout.
import * as Popover from '@radix-ui/react-popover'
import { type ReactNode, useMemo, useState } from 'react'

import type { FeedSummary } from '@dazbee/schema'

import { CheckIcon, MagnifyingGlassIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export function FeedPickerPopover({
  open,
  onOpenChange,
  brandName,
  feeds,
  selectedFeedId,
  onSelect,
  trigger,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  brandName: string
  feeds: readonly FeedSummary[] | null
  selectedFeedId: string | undefined
  onSelect: (feedId: string) => void
  trigger: ReactNode
}) {
  const locale = useLocale()
  const v = useMessages().editor.variantsUi
  const [query, setQuery] = useState('')

  const filteredFeeds = useMemo(() => {
    const list = feeds ?? []
    const q = query.trim().toLowerCase()
    return q ? list.filter((f) => f.name.toLowerCase().includes(q)) : list
  }, [feeds, query])

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) setQuery('')
      }}
    >
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="right"
          align="start"
          sideOffset={10}
          className={cn(
            POPOVER,
            'z-50 flex w-72 flex-col gap-2.5 p-3 text-text outline-none origin-[var(--radix-popover-content-transform-origin)]',
          )}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-caption font-semibold text-text">{v.brandFeeds}</span>
            <span className="truncate text-tiny text-muted">{brandName}</span>
          </div>
          <div className="flex h-8 items-center gap-1.5 rounded-md border border-line bg-field px-2 focus-within:border-accent">
            <MagnifyingGlassIcon size={13} className="shrink-0 text-muted" aria-hidden />
            <input
              type="text"
              name="feed-search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={v.searchFeeds}
              placeholder={v.searchFeeds}
              className="w-full min-w-0 bg-transparent text-label text-text outline-none placeholder:text-subtle"
            />
          </div>
          <div ref={overlayScroll} className="flex max-h-72 flex-col gap-1 overflow-y-auto">
            {filteredFeeds.length === 0 ? (
              <p className="px-2 py-4 text-center text-tiny text-muted">
                {feeds === null ? v.loading : feeds.length ? v.noMatches : v.noBrandFeedsYet}
              </p>
            ) : (
              filteredFeeds.map((feed) => {
                const selected = selectedFeedId === feed.id
                return (
                  <button
                    key={feed.id}
                    type="button"
                    onClick={() => {
                      setQuery('')
                      onSelect(feed.id)
                    }}
                    className={cn(
                      'flex w-full cursor-pointer flex-col gap-0.5 rounded-lg px-2.5 py-2 text-start transition-colors duration-150',
                      selected ? 'bg-accent/18 text-text' : 'hover:bg-hover',
                      FOCUS_RING,
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-label font-medium text-text">{feed.name}</span>
                      {selected && <CheckIcon size={13} className="shrink-0 text-accent-text" aria-hidden />}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-micro text-muted">
                      <span>{format(v.statsSummary, { vars: feed.variableCount, rows: feed.rowCount })}</span>
                      <span>
                        {new Date(feed.updatedAt).toLocaleDateString(locale, { month: 'short', day: 'numeric' })}
                      </span>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
