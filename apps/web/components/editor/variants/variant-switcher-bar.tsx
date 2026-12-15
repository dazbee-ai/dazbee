'use client'

import * as Popover from '@radix-ui/react-popover'
import { useMemo, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { hasDesignVariants, mergedVariantRows, mergedVariantVariables, variantLabel } from '@dazbee/schema'

import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { Button } from '@/components/ui/button.tsx'
import {
  CaretDownIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CheckIcon,
  DownloadSimpleIcon,
  RowsIcon,
  SquaresFourIcon,
  WarningCircleIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useFeedDetail, useFeedIssue } from '@/lib/feeds-client.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { setActiveVariantId, setVariantExportOpen, setVariantViewMode, useVariantsUi } from './variants-store.ts'

export function VariantSwitcherBar({
  editor,
  workspaceId,
  brandId,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
}) {
  const v = useMessages().editor.variantsUi
  const { design } = useLiveDesign(editor, 'held places')
  const { activeVariantId, viewMode } = useVariantsUi()
  const dv = design.meta.variants
  const feedIssue = useFeedIssue(brandId, dv?.feedId)
  const feed = useFeedDetail(workspaceId, brandId, dv?.feedId)
  const [listOpen, setListOpen] = useState(false)

  const variables = useMemo(() => mergedVariantVariables(feed?.variables, dv), [feed?.variables, dv])
  const rows = useMemo(() => mergedVariantRows(feed?.rows, dv), [feed?.rows, dv])
  if (viewMode !== 'frames' || !hasDesignVariants(dv)) return null

  const activeIdx = Math.max(
    0,
    rows.findIndex((r) => r.id === activeVariantId),
  )
  const activeRow = rows[activeIdx]
  const activeName = activeRow
    ? variantLabel(activeRow, variables, activeIdx, dv?.designOverrides?.[activeRow.id])
    : v.noVariants

  const stepVariant = (delta: number) => {
    if (rows.length === 0) return
    const nextIdx = (activeIdx + delta + rows.length) % rows.length
    const next = rows[nextIdx]
    if (next) setActiveVariantId(next.id)
  }

  return (
    <div
      data-testid="variant-switcher-bar"
      className="pointer-events-auto flex h-9 max-w-full items-center gap-0.5 rounded-row border border-line-strong bg-card px-1 text-text shadow-panel"
    >
      <Tooltip label={v.viewGrid}>
        <button
          type="button"
          aria-label={v.viewGrid}
          onClick={() => setVariantViewMode('grid')}
          className={cn(
            'grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:bg-hover hover:text-text',
            FOCUS_RING,
          )}
        >
          <SquaresFourIcon size={14} aria-hidden />
        </button>
      </Tooltip>
      <Tooltip label={v.openSheet}>
        <button
          type="button"
          aria-label={v.openSheet}
          onClick={() => setVariantViewMode('sheet')}
          className={cn(
            'grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:bg-hover hover:text-text',
            FOCUS_RING,
          )}
        >
          <RowsIcon size={14} aria-hidden />
        </button>
      </Tooltip>
      <span aria-hidden className="mx-0.5 h-3.5 w-px bg-line" />
      {feedIssue && rows.length === 0 ? (
        <button
          type="button"
          data-testid="switcher-feed-removed"
          onClick={() => setVariantViewMode('sheet')}
          className={cn(
            'flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-danger/35 bg-danger/10 px-2 text-tiny font-medium text-danger transition-colors hover:bg-danger/15',
            FOCUS_RING,
          )}
        >
          <WarningCircleIcon size={13} className="shrink-0" aria-hidden />
          <span>{feedIssue === 'missing' ? v.feedRemovedShort : v.missingFeed}</span>
        </button>
      ) : (
        <>
          <button
            type="button"
            aria-label={v.prevVariant}
            disabled={rows.length <= 1}
            onClick={() => stepVariant(-1)}
            className={cn(
              'grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-hover hover:text-text disabled:opacity-35',
              FOCUS_RING,
            )}
          >
            <CaretLeftIcon size={12} className="rtl:rotate-180" aria-hidden />
          </button>

          <Popover.Root open={listOpen && rows.length > 0} onOpenChange={setListOpen}>
            <Popover.Trigger asChild>
              <button
                type="button"
                disabled={!rows.length}
                className={cn(
                  'flex h-7 max-w-44 min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-tiny font-medium text-text hover:bg-hover tabular-nums',
                  FOCUS_RING,
                )}
              >
                <span className="shrink-0 text-muted">
                  {rows.length ? activeIdx + 1 : 0}/{rows.length}
                </span>
                <span aria-hidden className="text-subtle">
                  ·
                </span>
                <span className="min-w-0 truncate text-start" title={activeName}>
                  {activeName}
                </span>
                <CaretDownIcon size={11} className="shrink-0 text-muted" aria-hidden />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                side="bottom"
                align="start"
                sideOffset={6}
                className={cn(POPOVER, 'z-50 w-56 p-1.5 text-label')}
              >
                <div ref={overlayScroll} className="flex max-h-60 flex-col gap-0.5 overflow-y-auto">
                  {rows.map((row, idx) => {
                    const label = variantLabel(row, variables, idx, dv?.designOverrides?.[row.id])
                    const selected = row.id === activeRow?.id
                    return (
                      <button
                        key={row.id}
                        aria-pressed={selected}
                        type="button"
                        onClick={() => {
                          setActiveVariantId(row.id)
                          setListOpen(false)
                        }}
                        className={cn(
                          'flex h-8 shrink-0 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-start',
                          selected ? 'bg-accent/18 text-text' : 'text-text hover:bg-hover',
                        )}
                      >
                        <span className="w-5 font-mono text-micro text-muted">{idx + 1}</span>
                        <span className="min-w-0 flex-1 truncate">{label}</span>
                        {dv?.feedId && row.source === 'local' && (
                          <span className="text-micro text-muted">{v.localOnly}</span>
                        )}
                        {selected && <CheckIcon size={13} className="shrink-0 text-accent-text" aria-hidden />}
                      </button>
                    )
                  })}
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>

          <button
            type="button"
            aria-label={v.nextVariant}
            disabled={rows.length <= 1}
            onClick={() => stepVariant(1)}
            className={cn(
              'grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-hover hover:text-text disabled:opacity-35',
              FOCUS_RING,
            )}
          >
            <CaretRightIcon size={12} className="rtl:rotate-180" aria-hidden />
          </button>
        </>
      )}
    </div>
  )
}

export function VariantWorkspaceHeader() {
  const v = useMessages().editor.variantsUi
  const { viewMode } = useVariantsUi()
  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-side px-4 py-2.5">
      <Button
        variant="ghost"
        size="sm"
        aria-label={v.close}
        onClick={() => setVariantViewMode('frames')}
        className="gap-1.5 px-2 text-muted hover:text-text"
      >
        <XIcon size={14} className="shrink-0" aria-hidden />
        <span>{v.close}</span>
      </Button>
      <div
        className="flex items-center gap-1 rounded-lg border border-line bg-bg p-0.5"
        role="group"
        aria-label={v.variantsHeading}
      >
        {(['sheet', 'grid'] as const).map((mode) => (
          <Button
            key={mode}
            size="sm"
            variant="ghost"
            aria-pressed={mode === viewMode}
            onClick={() => setVariantViewMode(mode)}
            className="h-7 gap-1.5 rounded-md aria-pressed:bg-field aria-pressed:text-text aria-pressed:shadow-sm"
          >
            {mode === 'sheet' ? <RowsIcon size={14} aria-hidden /> : <SquaresFourIcon size={14} aria-hidden />}
            {mode === 'sheet' ? v.table : v.grid}
          </Button>
        ))}
      </div>
      <Button size="sm" variant="accent" onClick={() => setVariantExportOpen(true)}>
        <DownloadSimpleIcon size={14} aria-hidden />
        {v.exportWord}
      </Button>
    </header>
  )
}
