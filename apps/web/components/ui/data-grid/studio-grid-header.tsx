'use client'

// Sticky header row for `StudioDataGrid` with column sorting and drag-to-resize handles.
import {
  columnResizingFeature,
  columnSizingFeature,
  createSortedRowModel,
  type HeaderGroup,
  type RowData,
  rowSortingFeature,
  sortFn_alphanumeric,
  tableFeatures,
} from '@tanstack/react-table'
import type { ReactNode } from 'react'

import { ArrowDownIcon, ArrowUpIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export const STUDIO_GRID_FEATURES = tableFeatures({
  columnSizingFeature,
  columnResizingFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric },
})

export type StudioGridFeatures = typeof STUDIO_GRID_FEATURES

export interface GridHeaderColumnMeta {
  id: string
  label: string
  renderHeader: () => ReactNode
}

export function StudioGridHeader<T extends RowData>({
  headerGroups,
  colMap,
  headerBgClass,
  textSize,
  hasTrailing,
  trailingHeader,
}: {
  headerGroups: readonly HeaderGroup<StudioGridFeatures, T>[]
  colMap: ReadonlyMap<string, { col: GridHeaderColumnMeta; index: number }>
  headerBgClass: string
  textSize: 'label' | 'small'
  hasTrailing: boolean
  trailingHeader?: ReactNode
}) {
  const v = useMessages().editor.variantsUi
  return (
    <thead className={cn('sticky top-0 z-20', headerBgClass)}>
      {headerGroups.map((headerGroup) => (
        <tr key={headerGroup.id}>
          <th
            scope="col"
            className={cn(
              'sticky start-0 z-20 w-12 border-b border-e border-line px-2 py-2.5 text-center text-tiny font-medium text-muted',
              headerBgClass,
            )}
          >
            {v.rowNumberHeader}
          </th>
          {headerGroup.headers.map((header) => {
            const entry = colMap.get(header.column.id)
            if (!entry) return null
            const { col } = entry
            const sorted = header.column.getIsSorted()
            const resizing = header.column.getIsResizing()
            return (
              <th
                key={header.id}
                scope="col"
                className={cn(
                  'group/th relative border-b border-e border-line px-2.5 py-2 font-medium text-text select-none',
                  textSize === 'small' ? 'text-small' : 'text-label',
                )}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <div className="min-w-0 flex-1">{col.renderHeader()}</div>
                  {header.column.getCanSort() && (
                    <button
                      type="button"
                      aria-label={format(v.sortColumn, { name: col.label })}
                      onClick={header.column.getToggleSortingHandler()}
                      className={cn(
                        'grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted transition-opacity hover:bg-hover hover:text-text',
                        sorted
                          ? 'text-accent-text opacity-100'
                          : 'opacity-0 group-hover/th:opacity-100 focus-visible:opacity-100',
                      )}
                    >
                      {sorted === 'desc' ? (
                        <ArrowDownIcon size={12} aria-hidden />
                      ) : (
                        <ArrowUpIcon size={12} aria-hidden />
                      )}
                    </button>
                  )}
                </div>
                {header.column.getCanResize() && (
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={format(v.resizeColumn, { name: col.label })}
                    onDoubleClick={() => header.column.resetSize()}
                    onMouseDown={header.getResizeHandler()}
                    onTouchStart={header.getResizeHandler()}
                    className={cn(
                      'absolute inset-y-0 end-0 w-1.5 cursor-col-resize touch-none select-none transition-colors',
                      resizing ? 'bg-accent' : 'hover:bg-accent/60',
                    )}
                  />
                )}
              </th>
            )
          })}
          {hasTrailing && (
            <th scope="col" className="w-11 border-b border-line px-2 py-2 text-center">
              {trailingHeader}
            </th>
          )}
        </tr>
      ))}
    </thead>
  )
}
