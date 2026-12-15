'use client'

// Top row of the Export modal: Sizes selector card + Variants batch toggle & selector card.
import type { DesignVariants, FeedVariable, Frame, MergedVariantRow } from '@dazbee/schema'
import { variantLabel } from '@dazbee/schema'

import { FrameCornersIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { ExportSelection } from './export-selection.tsx'

export function ExportScopeCards({
  container,
  pageFrames,
  activeFrameCount,
  excludedFrames,
  onExcludedFramesChange,
  batchEnabled,
  onToggleBatch,
  rows,
  activeRowCount,
  variables,
  dv,
  excludedRows,
  onExcludedRowsChange,
}: {
  container: HTMLElement | null
  pageFrames: readonly [string, Frame][]
  activeFrameCount: number
  excludedFrames: Set<string>
  onExcludedFramesChange: (next: Set<string>) => void
  batchEnabled: boolean
  onToggleBatch: () => void
  rows: readonly MergedVariantRow[]
  activeRowCount: number
  variables: readonly FeedVariable[]
  dv: DesignVariants | undefined
  excludedRows: Set<string>
  onExcludedRowsChange: (next: Set<string>) => void
}) {
  const v = useMessages().editor.variantsUi
  return (
    <div className="grid grid-cols-1 gap-3 min-[1040px]:grid-cols-2">
      {/* Sizes card */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-side/60 px-3.5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <FrameCornersIcon size={16} className="shrink-0 text-muted" aria-hidden />
          <div className="min-w-0 leading-tight">
            <div className="text-label font-semibold text-text">{v.sizesHeading}</div>
            <div className="truncate text-tiny text-muted">
              {format(activeFrameCount === 1 ? v.sizeCountOne : v.sizeCountMany, {
                count: activeFrameCount,
              })}
            </div>
          </div>
        </div>
        <ExportSelection
          container={container}
          label={v.selectSizes}
          options={pageFrames.map(([id, frame]) => ({
            id,
            name: frame.name,
            detail: format(v.dimensions, { w: frame.width, h: frame.height }),
          }))}
          excluded={excludedFrames}
          onChange={onExcludedFramesChange}
        />
      </div>

      {/* Variants toggle card */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-side/60 px-3.5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            role="switch"
            aria-checked={batchEnabled}
            aria-label={v.variantsHeading}
            onClick={onToggleBatch}
            className={cn(
              'relative inline-flex h-5.5 w-9.5 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150',
              batchEnabled ? 'border-accent bg-accent' : 'border-line-strong bg-field',
              FOCUS_RING,
            )}
          >
            <span
              className={cn(
                'size-3.5 rounded-full bg-white shadow-xs transition-transform duration-150',
                batchEnabled ? 'translate-x-4.5 rtl:-translate-x-4.5' : 'translate-x-0.5 rtl:-translate-x-0.5',
              )}
            />
          </button>
          <div className="min-w-0 leading-tight">
            <div className="text-label font-semibold text-text">{v.variantsHeading}</div>
            <div className="truncate text-tiny text-muted">
              {batchEnabled
                ? format(activeRowCount === 1 ? v.variantCountOne : v.variantCountMany, {
                    count: activeRowCount,
                  })
                : v.currentVariantOnly}
            </div>
          </div>
        </div>

        {batchEnabled && (
          <ExportSelection
            container={container}
            label={v.manageVariants}
            options={rows.map((row, idx) => ({
              id: row.id,
              name: variantLabel(row, variables, idx, dv?.designOverrides?.[row.id]),
            }))}
            excluded={excludedRows}
            onChange={onExcludedRowsChange}
          />
        )}
      </div>
    </div>
  )
}
