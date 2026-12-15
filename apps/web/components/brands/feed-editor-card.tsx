'use client'

// Inline spreadsheet table editor for a reusable Brand Feed on Brand Home, powered by StudioDataGrid.
import { useEffect, useMemo, useRef, useState } from 'react'

import {
  type FeedDetail,
  type FeedRow,
  type FeedVariable,
  type FeedVariableType,
  MAX_FEED_ROWS,
  type VariantCellValue,
} from '@dazbee/schema'

import { AssetPickerButton } from '@/components/assets/asset-picker-button.tsx'
import { type CellRange, coercePastedValue, formatCellForClipboard } from '@/components/ui/data-grid/clipboard.ts'
import { StudioDataGrid, type StudioGridColumn } from '@/components/ui/data-grid/studio-data-grid.tsx'
import { StudioTextCell } from '@/components/ui/data-grid/studio-text-cell.tsx'
import { ImageSquareIcon, TrashIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Select } from '@/components/ui/select.tsx'
import { VariantColor } from '@/components/ui/variant-color.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { makeFeedItemId } from '@/lib/feeds-client.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { FeedEditorHeader } from './feed-editor-header.tsx'

export function FeedEditorCard({
  workspaceId,
  brandId,
  feed,
  canEdit,
  saving,
  onChange,
  onSave,
  pending,
  dirty,
  notice,
  onDelete,
  onCancel,
}: {
  workspaceId: string
  brandId: string
  feed: FeedDetail
  canEdit: boolean
  saving: boolean
  onChange: (next: FeedDetail) => void
  onSave: () => void
  pending: boolean
  dirty: boolean
  notice: string | null
  onDelete: () => void
  onCancel: () => void
}) {
  const v = useMessages().editor.variantsUi
  const [colorDraft, setColorDraft] = useState<'valid' | 'invalid' | null>(null)
  const table = useRef<HTMLFieldSetElement>(null)
  const focusNext = useRef<'row' | 'column' | null>(null)

  useEffect(() => {
    if (!focusNext.current) return
    const column = focusNext.current === 'column'
    focusNext.current = null
    const target = table.current?.querySelector<HTMLElement>(
      column ? 'thead th:nth-last-child(2) input' : 'tbody tr[data-focus-id]:last-child td[data-grid-col="0"]',
    )
    target?.scrollIntoView({ block: 'nearest', inline: 'center' })
    if (!column && target) {
      target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    }
    target?.focus()
    if (column && target instanceof HTMLInputElement) target.select()
  }, [feed.rows.length, feed.variables.length])

  const invalidName = !feed.name.trim() || feed.variables.some((column) => !column.name.trim())
  const types = useMemo(
    () => ({ text: v.textType, image: v.imageType, color: v.colorType, boolean: v.toggleType }),
    [v.textType, v.imageType, v.colorType, v.toggleType],
  )

  const updateCellById = (rowId: string, varId: string, value: VariantCellValue) => {
    const rows = feed.rows.map((row) =>
      row.id === rowId ? { ...row, values: { ...row.values, [varId]: value } } : row,
    )
    onChange({ ...feed, rows })
  }

  const addVariable = () => {
    focusNext.current = 'column'
    const nextVar: FeedVariable = {
      id: makeFeedItemId('v'),
      name: `${v.variable} ${feed.variables.length + 1}`,
      type: 'text',
    }
    onChange({ ...feed, variables: [...feed.variables, nextVar] })
  }

  const updateVariable = (varIndex: number, patch: Partial<FeedVariable>) => {
    const variables = feed.variables.map((item, i) => (i === varIndex ? { ...item, ...patch } : item))
    const previous = feed.variables[varIndex]
    if (
      previous &&
      patch.type &&
      previous.type !== patch.type &&
      feed.rows.some((row) => row.values[previous.id] != null && row.values[previous.id] !== '')
    ) {
      if (!window.confirm(v.confirmType)) return
      const rows = feed.rows.map((row) => {
        const values = Object.fromEntries(Object.entries(row.values).filter(([id]) => id !== previous.id))
        return { ...row, values }
      })
      onChange({ ...feed, variables, rows })
    } else onChange({ ...feed, variables })
  }

  const removeVariable = (varId: string) => {
    onChange({
      ...feed,
      variables: feed.variables.filter((item) => item.id !== varId),
      rows: feed.rows.map((r) => {
        const values = Object.fromEntries(Object.entries(r.values).filter(([k]) => k !== varId))
        return { ...r, values }
      }),
    })
  }

  const addRow = () => {
    focusNext.current = 'row'
    const newRow: FeedRow = { id: makeFeedItemId('r'), values: {} }
    onChange({ ...feed, rows: [...feed.rows, newRow] })
  }

  const removeRow = (rowId: string) => {
    onChange({ ...feed, rows: feed.rows.filter((r) => r.id !== rowId) })
  }

  const handlePasteMatrix = (
    startRow: number,
    startCol: number,
    matrix: string[][],
    visibleRows: readonly FeedRow[],
  ) => {
    if (!canEdit) return
    const nextRows = feed.rows.map((r) => ({ ...r, values: { ...r.values } }))
    const byId = new Map(nextRows.map((r) => [r.id, r]))

    for (let dr = 0; dr < matrix.length; dr++) {
      const cells = matrix[dr] ?? []
      const visibleRow = visibleRows[startRow + dr]
      let target = visibleRow ? byId.get(visibleRow.id) : undefined
      if (!target) {
        if (nextRows.length >= MAX_FEED_ROWS) break
        target = { id: makeFeedItemId('r'), values: {} }
        nextRows.push(target)
        byId.set(target.id, target)
      }
      for (let dc = 0; dc < cells.length; dc++) {
        const variable = feed.variables[startCol + dc]
        if (!variable) continue
        const coerced = coercePastedValue(cells[dc] ?? '', variable.type)
        if (coerced.ok) target.values[variable.id] = coerced.value
      }
    }
    onChange({ ...feed, rows: nextRows })
  }

  const handleFillRange = (source: CellRange, target: CellRange, visibleRows: readonly FeedRow[]) => {
    if (!canEdit) return
    const nextRows = feed.rows.map((r) => ({ ...r, values: { ...r.values } }))
    const byId = new Map(nextRows.map((r) => [r.id, r]))
    const srcHeight = source.r2 - source.r1 + 1

    for (let r = target.r1; r <= target.r2; r++) {
      if (r >= source.r1 && r <= source.r2) continue
      const targetVis = visibleRows[r]
      const srcOffset = (((r - source.r1) % srcHeight) + srcHeight) % srcHeight
      const srcVis = visibleRows[source.r1 + srcOffset]
      const targetRow = targetVis ? byId.get(targetVis.id) : undefined
      if (!targetRow || !srcVis) continue
      for (let c = target.c1; c <= target.c2; c++) {
        const variable = feed.variables[c]
        if (!variable) continue
        targetRow.values[variable.id] = srcVis.values[variable.id] ?? null
      }
    }
    onChange({ ...feed, rows: nextRows })
  }

  const handleClearRange = (range: CellRange, visibleRows: readonly FeedRow[]) => {
    if (!canEdit) return
    const nextRows = feed.rows.map((r) => ({ ...r, values: { ...r.values } }))
    const byId = new Map(nextRows.map((r) => [r.id, r]))

    for (let r = range.r1; r <= range.r2; r++) {
      const targetVis = visibleRows[r]
      const targetRow = targetVis ? byId.get(targetVis.id) : undefined
      if (!targetRow) continue
      for (let c = range.c1; c <= range.c2; c++) {
        const variable = feed.variables[c]
        if (!variable) continue
        targetRow.values[variable.id] = variable.type === 'boolean' ? false : null
      }
    }
    onChange({ ...feed, rows: nextRows })
  }

  const gridColumns: StudioGridColumn<FeedRow>[] = feed.variables.map((variable, varIndex) => ({
    id: variable.id,
    label: variable.name,
    size: variable.type === 'boolean' ? 160 : 220,
    minSize: 150,
    sortable: true,
    getClipboardText: (row) => formatCellForClipboard(row.values[variable.id]),
    renderHeader: () => (
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          name={`feed-col-name-${variable.id}`}
          aria-label={format(v.columnLabel, { n: varIndex + 1 })}
          disabled={!canEdit}
          maxLength={80}
          value={variable.name}
          onChange={(e) => updateVariable(varIndex, { name: e.target.value })}
          className="w-20 min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-small font-medium text-text outline-none focus:bg-field"
        />
        <Select
          name={`feed-col-type-${variable.id}`}
          label={format(v.typeLabel, { name: variable.name })}
          disabled={!canEdit}
          value={variable.type}
          options={Object.entries(types).map(([key, label]) => ({ value: key, label }))}
          onChange={(next) => updateVariable(varIndex, { type: next as FeedVariableType })}
          className="h-8 w-24 shrink-0 bg-field px-2.5 text-label text-muted"
        />
        {canEdit && (
          <button
            type="button"
            aria-label={format(v.removeColumn, { name: variable.name })}
            onClick={() => {
              if (!feed.rows.length || window.confirm(format(v.removeColumnPrompt, { name: variable.name })))
                removeVariable(variable.id)
            }}
            className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-hover hover:text-danger"
          >
            <XIcon size={12} aria-hidden />
          </button>
        )}
      </div>
    ),
    renderCell: (row, rowIndex, cellState) => {
      const raw = row.values[variable.id]
      const cellLabel = format(v.cellLabel, { name: variable.name, n: rowIndex + 1 })
      if (variable.type === 'boolean') {
        return (
          <label className="inline-flex cursor-pointer items-center gap-2 text-small text-text">
            <input
              type="checkbox"
              name={`feed-cell-bool-${row.id}-${variable.id}`}
              disabled={!canEdit}
              aria-label={cellLabel}
              checked={raw === true}
              onChange={(e) => updateCellById(row.id, variable.id, e.target.checked)}
              className="size-4 accent-accent"
            />
            <span className="text-muted">{raw === true ? v.showValue : v.hideValue}</span>
          </label>
        )
      }
      if (variable.type === 'color') {
        return (
          <VariantColor
            name={row.id + '-' + variable.id}
            onDraftChange={setColorDraft}
            label={cellLabel}
            value={raw}
            disabled={!canEdit}
            onChange={(value) => updateCellById(row.id, variable.id, value)}
          />
        )
      }
      if (variable.type === 'image') {
        return (
          <div className="flex items-center gap-2">
            {typeof raw === 'string' && raw.length > 0 ? (
              <img
                src={brandPath(workspaceId, brandId, 'assets', raw, 'thumbnail')}
                alt=""
                className="size-8 shrink-0 rounded border border-line object-cover"
              />
            ) : (
              <span className="grid size-8 shrink-0 place-items-center rounded border border-dashed border-line text-muted">
                <ImageSquareIcon size={14} aria-hidden />
              </span>
            )}
            {canEdit ? (
              <>
                <AssetPickerButton
                  context={{ workspaceId, brandId }}
                  title={format(v.pickImageLabel, { name: cellLabel })}
                  testId={`feed-image-${row.id}-${variable.id}`}
                  rasterOnly
                  showStock
                  onPick={(asset) => updateCellById(row.id, variable.id, asset.id)}
                  className={cn(
                    'cursor-pointer rounded px-1.5 py-1 text-small text-muted transition-colors hover:bg-hover hover:text-text',
                    FOCUS_RING,
                  )}
                >
                  <span>{typeof raw === 'string' && raw.length > 0 ? v.changeImage : v.chooseImage}</span>
                </AssetPickerButton>
                {typeof raw === 'string' && raw.length > 0 && (
                  <button
                    type="button"
                    aria-label={format(v.clearImageLabel, { name: cellLabel })}
                    onClick={() => updateCellById(row.id, variable.id, null)}
                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-hover hover:text-danger"
                  >
                    <XIcon size={13} aria-hidden />
                  </button>
                )}
              </>
            ) : (
              !raw && <span className="text-tiny text-muted">{v.noImage}</span>
            )}
          </div>
        )
      }
      return (
        <StudioTextCell
          name={`feed-cell-text-${row.id}-${variable.id}`}
          ariaLabel={cellLabel}
          value={typeof raw === 'string' ? raw : ''}
          placeholder={v.dash}
          readOnly={!canEdit}
          textSize="small"
          cellState={cellState}
          onCommit={(next) => updateCellById(row.id, variable.id, next)}
        />
      )
    },
  }))

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-side shadow-sm">
      <FeedEditorHeader
        feed={feed}
        canEdit={canEdit}
        saving={saving}
        pending={pending}
        dirty={dirty}
        notice={notice}
        colorDraft={colorDraft}
        invalidName={invalidName}
        onNameChange={(name) => onChange({ ...feed, name })}
        onAddVariable={addVariable}
        onAddRow={addRow}
        onDelete={onDelete}
        onCancel={onCancel}
        onSave={onSave}
      />
      <fieldset ref={table} disabled={pending} className="contents">
        <StudioDataGrid
          rows={feed.rows}
          columns={gridColumns}
          getRowId={(r) => r.id}
          ariaLabel={format(v.tableLabel, { name: feed.name })}
          readOnly={!canEdit}
          textSize="small"
          headerBgClass="bg-surface"
          className="min-h-0 flex-1 border-t border-line bg-bg"
          onPasteMatrix={handlePasteMatrix}
          onFillRange={handleFillRange}
          onClearRange={handleClearRange}
          renderTrailingCell={
            canEdit
              ? (row, rowIndex) => (
                  <button
                    type="button"
                    aria-label={format(v.deleteRow, { n: rowIndex + 1 })}
                    onClick={() => removeRow(row.id)}
                    className="grid size-6 cursor-pointer place-items-center rounded text-muted hover:bg-hover hover:text-danger"
                  >
                    <TrashIcon size={13} aria-hidden />
                  </button>
                )
              : undefined
          }
        />
      </fieldset>
    </section>
  )
}
