'use client'

// Shared Studio Spreadsheet Data Grid powered by TanStack Table v9 + TanStack Virtual v3.
// Provides column resizing, column sorting, row virtualization, range selection, drag-to-fill,
// RTL-aware keyboard navigation, and Excel/Google Sheets multi-cell copy/paste.
import { type ColumnDef, type RowData, useTable } from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { type ReactNode, useCallback, useMemo, useRef } from 'react'

import { useOverlayScroll } from '@/components/ui/overlay-scroll.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'

import { type CellRange, isCellInRange } from './clipboard.ts'
import { STUDIO_GRID_FEATURES as FEATURES, StudioGridHeader } from './studio-grid-header.tsx'
import type { StudioCellState } from './studio-text-cell.tsx'
import { useSpreadsheet } from './use-spreadsheet.ts'

export interface StudioGridColumn<TRow extends RowData> {
  id: string
  /** Accessible column name for resize/sort controls. */
  label: string
  /** Initial pixel width (defaults to 210). */
  size?: number
  minSize?: number
  maxSize?: number
  sortable?: boolean
  /** Plain sort value for TanStack Table's alphanumeric sorter. */
  sortValue?: (row: TRow) => string | number
  /** Custom header content (e.g., variable icon + name, or inline editable input + type Select). */
  renderHeader: () => ReactNode
  /** Plain text snapshot of the cell for TSV clipboard copy. */
  getClipboardText: (row: TRow) => string
  /** Custom cell editor/content. */
  renderCell: (row: TRow, visibleRowIndex: number, cellState: StudioCellState) => ReactNode
  /** Optional extra classes on the `<td>` (e.g., 3-tier override highlight). */
  cellClassName?: (row: TRow) => string | undefined
  /** Optional cell right-click handler. */
  onCellContextMenu?: (row: TRow, e: React.MouseEvent) => void
  /** Optional `data-focus-id` attribute on the `<td>`. */
  focusId?: string
}

export interface StudioDataGridProps<TRow extends RowData> {
  rows: readonly TRow[]
  columns: readonly StudioGridColumn<TRow>[]
  getRowId: (row: TRow) => string
  ariaLabel: string
  readOnly?: boolean | undefined
  /** Estimated row height in px for virtualization (defaults to 48). */
  estimateRowHeight?: number | undefined
  /** Active row ID for subtle accent row highlight (e.g., Editor active variant). */
  activeRowId?: string | null | undefined
  onActiveRowChange?: ((row: TRow) => void) | undefined
  /** Optional sticky row-number cell renderer (defaults to 1-based index). */
  renderRowNumber?: ((row: TRow, visibleIndex: number, isActive: boolean) => ReactNode) | undefined
  /** Optional trailing header cell (e.g., `+` add variable column). */
  trailingHeader?: ReactNode | undefined
  /** Optional trailing action cell per row (e.g., delete row button). */
  renderTrailingCell?: ((row: TRow, visibleIndex: number) => ReactNode) | undefined
  /** Multi-cell TSV paste handler (receives visible sorted rows). */
  onPasteMatrix?:
    ((startRow: number, startCol: number, matrix: string[][], visibleRows: readonly TRow[]) => void) | undefined
  /** Drag-to-fill handler across visible sorted rows. */
  onFillRange?: ((source: CellRange, target: CellRange, visibleRows: readonly TRow[]) => void) | undefined
  /** Clear selected cells on Backspace/Delete. */
  onClearRange?: ((range: CellRange, visibleRows: readonly TRow[]) => void) | undefined
  /** Optional footer bar rendered inside the scroll region below the table (e.g., `+ Add variant`). */
  footer?: ReactNode | undefined
  /** Extra classes on the scrollable container. */
  className?: string | undefined
  /** Header background token class (e.g. `bg-surface` or `bg-side`). */
  headerBgClass?: string | undefined
  /** Text scale for table cells and headers (`label` for compact editor, `small` for library pages). */
  textSize?: 'label' | 'small'
}

export function StudioDataGrid<TRow extends RowData>({
  rows,
  columns,
  getRowId,
  ariaLabel,
  readOnly = false,
  estimateRowHeight = 48,
  activeRowId,
  onActiveRowChange,
  renderRowNumber,
  trailingHeader,
  renderTrailingCell,
  onPasteMatrix,
  onFillRange,
  onClearRange,
  footer,
  className,
  headerBgClass = 'bg-side',
  textSize = 'label',
}: StudioDataGridProps<TRow>) {
  const v = useMessages().editor.variantsUi
  const locale = useLocale()
  const isRtl = locale.startsWith('ar')
  const scrollRef = useRef<HTMLDivElement>(null)
  const overlayScrollRef = useOverlayScroll(scrollRef)

  const colMap = useMemo(() => new Map(columns.map((c, index) => [c.id, { col: c, index }])), [columns])

  const tanstackColumns = useMemo<ColumnDef<typeof FEATURES, TRow, unknown>[]>(
    () =>
      columns.map((col) => ({
        id: col.id,
        accessorFn: (row) => (col.sortValue ? col.sortValue(row) : col.getClipboardText(row)),
        size: col.size ?? 210,
        minSize: col.minSize ?? 140,
        maxSize: col.maxSize ?? 560,
        enableSorting: col.sortable ?? false,
        enableResizing: true,
        sortFn: 'alphanumeric',
      })),
    [columns],
  )

  const data = useMemo(() => [...rows], [rows])

  const table = useTable(
    {
      features: FEATURES,
      columns: tanstackColumns,
      data,
      getRowId,
      columnResizeMode: 'onChange',
      columnResizeDirection: isRtl ? 'rtl' : 'ltr',
    },
    (state) => ({
      sorting: state.sorting,
      columnSizing: state.columnSizing,
      columnResizing: state.columnResizing,
    }),
  )

  const tableRows = table.getRowModel().rows
  const visibleOriginals = useMemo(() => tableRows.map((r) => r.original), [tableRows])
  const headerGroups = table.getHeaderGroups()
  const hasTrailing = Boolean(trailingHeader || renderTrailingCell)

  const rowVirtualizer = useVirtualizer({
    count: tableRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimateRowHeight,
    overscan: 8,
  })

  const virtualRows = rowVirtualizer.getVirtualItems()
  const paddingTop = virtualRows.length > 0 ? (virtualRows[0]?.start ?? 0) : 0
  const paddingBottom =
    virtualRows.length > 0
      ? Math.max(0, rowVirtualizer.getTotalSize() - (virtualRows[virtualRows.length - 1]?.end ?? 0))
      : 0

  const scrollToRow = useCallback(
    (index: number) => {
      if (index >= 0 && index < tableRows.length) rowVirtualizer.scrollToIndex(index, { align: 'auto' })
    },
    [rowVirtualizer, tableRows.length],
  )

  const getCellText = useCallback(
    (rowIdx: number, colIdx: number) => {
      const row = visibleOriginals[rowIdx]
      const col = columns[colIdx]
      return row && col ? col.getClipboardText(row) : ''
    },
    [visibleOriginals, columns],
  )

  const handleActiveRowIdx = useCallback(
    (idx: number) => {
      const row = visibleOriginals[idx]
      if (row) onActiveRowChange?.(row)
    },
    [visibleOriginals, onActiveRowChange],
  )

  const sheet = useSpreadsheet({
    rowCount: visibleOriginals.length,
    colCount: columns.length,
    readOnly,
    isRtl,
    containerRef: scrollRef,
    scrollToRow,
    getCellText,
    ...(onPasteMatrix && {
      onPasteMatrix: (r, c, matrix) => onPasteMatrix(r, c, matrix, visibleOriginals),
    }),
    ...(onFillRange && {
      onFillRange: (src, dst) => onFillRange(src, dst, visibleOriginals),
    }),
    ...(onClearRange && {
      onClearRange: (range) => onClearRange(range, visibleOriginals),
    }),
    onActiveRowChange: handleActiveRowIdx,
  })

  const totalColCount = columns.length + 1 + (hasTrailing ? 1 : 0)
  const totalMinWidth =
    48 +
    columns.reduce((sum, col) => sum + (table.state.columnSizing[col.id] ?? col.size ?? 210), 0) +
    (hasTrailing ? 44 : 0)

  return (
    <div
      ref={overlayScrollRef}
      tabIndex={0}
      role="region"
      aria-label={ariaLabel}
      onKeyDown={sheet.onKeyDown}
      onCopy={sheet.onCopy}
      onCut={sheet.onCut}
      onPaste={sheet.onPaste}
      className={cn(
        'overflow-auto [overflow-anchor:none] outline-none',
        sheet.isDraggingRange && 'select-none',
        className,
      )}
    >
      <table
        style={{ minWidth: totalMinWidth }}
        className={cn(
          'w-full table-fixed border-separate border-spacing-0 text-start',
          textSize === 'small' ? 'text-small' : 'text-label',
        )}
      >
        <colgroup>
          <col style={{ width: 48 }} />
          {columns.map((col) => {
            const customSize = table.state.columnSizing[col.id]
            return <col key={col.id} style={customSize !== undefined ? { width: customSize } : undefined} />
          })}
          {hasTrailing && <col style={{ width: 44 }} />}
        </colgroup>
        <StudioGridHeader
          headerGroups={headerGroups}
          colMap={colMap}
          headerBgClass={headerBgClass}
          textSize={textSize}
          hasTrailing={hasTrailing}
          trailingHeader={trailingHeader}
        />
        <tbody>
          {paddingTop > 0 && (
            <tr aria-hidden>
              <td colSpan={totalColCount} style={{ height: paddingTop, padding: 0, border: 0 }} />
            </tr>
          )}
          {virtualRows.map((virtualRow) => {
            const tableRow = tableRows[virtualRow.index]
            if (!tableRow) return null
            const row = tableRow.original
            const rowId = getRowId(row)
            const isActive = activeRowId != null && rowId === activeRowId
            return (
              <tr
                key={rowId}
                data-index={virtualRow.index}
                data-focus-id={rowId}
                style={{ height: estimateRowHeight }}
                onClick={() => onActiveRowChange?.(row)}
                className={cn(
                  'group/row transition-colors duration-100',
                  isActive ? 'bg-accent/10' : 'hover:bg-surface/40',
                )}
              >
                <th
                  scope="row"
                  className={cn(
                    'sticky start-0 z-10 w-12 border-b border-e border-line bg-side px-2 py-1.5 text-center font-mono text-tiny font-normal tabular-nums',
                    isActive ? 'border-s-2 border-s-accent font-semibold text-accent-text' : 'text-muted',
                  )}
                >
                  {renderRowNumber ? renderRowNumber(row, virtualRow.index, isActive) : virtualRow.index + 1}
                </th>
                {tableRow.getAllCells().map((cell) => {
                  const entry = colMap.get(cell.column.id)
                  if (!entry) return null
                  const { col, index: colIdx } = entry
                  const inSelection = isCellInRange(sheet.selection, virtualRow.index, colIdx)
                  const inFillPreview = isCellInRange(sheet.fillPreview, virtualRow.index, colIdx) && !inSelection
                  const isAnchor = sheet.anchor?.row === virtualRow.index && sheet.anchor?.col === colIdx
                  const isEditing = sheet.editing?.row === virtualRow.index && sheet.editing?.col === colIdx
                  const showFillHandle =
                    !readOnly &&
                    !isEditing &&
                    Boolean(onFillRange) &&
                    sheet.selection !== null &&
                    sheet.selection.r2 === virtualRow.index &&
                    sheet.selection.c2 === colIdx

                  const cellState: StudioCellState = {
                    isSelected: inSelection,
                    isActive: isAnchor,
                    isEditing,
                    initialEditValue: isEditing ? (sheet.editing?.initialValue ?? null) : null,
                    startEditing: () => sheet.startEditing(virtualRow.index, colIdx, null),
                    stopEditing: sheet.stopEditing,
                  }

                  return (
                    <td
                      key={cell.id}
                      tabIndex={-1}
                      data-grid-row={virtualRow.index}
                      data-grid-col={colIdx}
                      data-focus-id={col.focusId}
                      data-selected={inSelection ? '' : undefined}
                      onPointerDown={(e) => sheet.onCellPointerDown(virtualRow.index, colIdx, e)}
                      onDoubleClick={(e) => sheet.onCellDoubleClick(virtualRow.index, colIdx, e.target)}
                      onPointerOver={() => sheet.onCellPointerEnter(virtualRow.index, colIdx)}
                      onContextMenu={col.onCellContextMenu ? (e) => col.onCellContextMenu?.(row, e) : undefined}
                      className={cn(
                        'group/cell relative overflow-hidden border-b border-e border-line px-2.5 py-1.5 align-middle outline-none transition-colors duration-100',
                        !isEditing && 'cursor-cell select-none',
                        col.cellClassName?.(row),
                        inSelection && !isAnchor && 'bg-accent/14',
                        isAnchor && 'ring-1 ring-inset ring-accent',
                        inFillPreview && 'bg-accent/8 outline-1 -outline-offset-1 outline-dashed outline-accent',
                      )}
                    >
                      {col.renderCell(row, virtualRow.index, cellState)}
                      {showFillHandle && (
                        <span
                          role="presentation"
                          aria-label={v.fillHandle}
                          onPointerDown={sheet.startFillDrag}
                          className="absolute -end-1 -bottom-1 z-15 size-2.5 cursor-crosshair rounded-[2px] border border-bg bg-accent shadow-xs"
                        />
                      )}
                    </td>
                  )
                })}
                {hasTrailing && (
                  <td className="w-11 border-b border-line px-2 py-1.5 text-center">
                    {renderTrailingCell?.(row, virtualRow.index)}
                  </td>
                )}
              </tr>
            )
          })}
          {paddingBottom > 0 && (
            <tr aria-hidden>
              <td colSpan={totalColCount} style={{ height: paddingBottom, padding: 0, border: 0 }} />
            </tr>
          )}
        </tbody>
      </table>
      {footer}
    </div>
  )
}
