'use client'

// Editor Variant Sheet powered by StudioDataGrid (TanStack Table v9 + TanStack Virtual v3)
// with 3-tier override provenance (Feed -> Design -> Frame) and single-gesture batch paste/fill.
import { useEffect, useMemo, useRef, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import {
  framesOf,
  MAX_FEED_ROWS,
  MAX_FEED_VARIABLES,
  mergedVariantRows,
  mergedVariantVariables,
  type ResolvedVariant,
  resolveVariantVariables,
  type VariantCellValue,
} from '@dazbee/schema'

import { setFlyout } from '@/components/editor/edit-store.ts'
import { useShownPage } from '@/components/editor/editor-hooks.ts'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { type CellRange, coercePastedValue, formatCellForClipboard } from '@/components/ui/data-grid/clipboard.ts'
import { StudioDataGrid, type StudioGridColumn } from '@/components/ui/data-grid/studio-data-grid.tsx'
import { PlusIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import {
  makeFeedItemId,
  refreshBrandFeeds,
  refreshFeedDetail,
  useFeedDetail,
  useFeedIssue,
} from '@/lib/feeds-client.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { FeedUnavailable } from './feed-unavailable.tsx'
import { variableTypeIcon } from './variable-binding.tsx'
import { VariantSheetCell } from './variant-sheet-cell.tsx'
import { VariantSheetToolbar } from './variant-sheet-toolbar.tsx'
import { detachDesignFeed, setActiveVariantId, setSheetFrameId, useVariantsUi } from './variants-store.ts'

interface ResolvedSheetRow {
  row: ReturnType<typeof mergedVariantRows>[number]
  resolved: ResolvedVariant
}

export function VariantSheet({
  editor,
  workspaceId,
  brandId,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
}) {
  const v = useMessages().editor.variantsUi
  const { design, version } = useLiveDesign(editor, 'held places')
  const shownPage = useShownPage(editor)
  const viewOnly = useViewOnly()
  const { activeVariantId, sheetFrameId } = useVariantsUi()
  const dv = design.meta.variants
  const feedIssue = useFeedIssue(brandId, dv?.feedId)
  const feed = useFeedDetail(workspaceId, brandId, dv?.feedId)

  const [addVarOpen, setAddVarOpen] = useState(false)
  const [error, setError] = useState(false)
  const sheetHost = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const variables = useMemo(() => mergedVariantVariables(feed?.variables, dv), [feed?.variables, dv])
  const rows = useMemo(() => mergedVariantRows(feed?.rows, dv), [feed?.rows, dv])
  const pageFrames = useMemo(() => {
    void version
    return framesOf(design, shownPage)
  }, [design, version, shownPage])

  useEffect(() => {
    const target = pendingFocus.current
    if (!target || !sheetHost.current) return
    const cell = Array.from(sheetHost.current.querySelectorAll<HTMLElement>('[data-focus-id]')).find(
      (el) => el.dataset.focusId === target,
    )
    if (cell) {
      cell.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      cell.querySelector<HTMLElement>('td input, td button')?.focus()
      pendingFocus.current = null
    }
  }, [variables, rows])

  const scopedFrame = pageFrames.find(([id]) => id === sheetFrameId)?.[1]
  const activeScopeFrameId = scopedFrame ? sheetFrameId : null

  const resolvedRows = useMemo<ResolvedSheetRow[]>(
    () =>
      rows.map((row) => ({
        row,
        resolved: resolveVariantVariables({
          feedVariables: feed?.variables,
          feedRows: feed?.rows,
          designVariants: dv,
          variantId: row.id,
          frameId: activeScopeFrameId ?? undefined,
        }),
      })),
    [rows, feed?.variables, feed?.rows, dv, activeScopeFrameId],
  )

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await refreshBrandFeeds(workspaceId, brandId)
      setError(false)
      if (dv?.feedId) await refreshFeedDetail(workspaceId, brandId, dv.feedId)
    } catch {
      setError(true)
    } finally {
      setRefreshing(false)
    }
  }

  const openFeedMenu = () => {
    setFlyout('variants')
    void refreshBrandFeeds(workspaceId, brandId).catch(() => undefined)
  }

  const handleDisconnect = () => detachDesignFeed(editor)

  const handleAddVariant = () => {
    const id = makeFeedItemId('r')
    pendingFocus.current = id
    editor.session.run('variants.upsertLocalRow', { id, values: {} })
    setActiveVariantId(id)
  }

  const writeCell = (variantId: string, variableId: string, value: VariantCellValue) => {
    const currentVariants = editor.session.design().meta.variants
    const localRow = !activeScopeFrameId ? currentVariants?.localRows?.find((r) => r.id === variantId) : undefined
    if (localRow) {
      editor.session.run('variants.upsertLocalRow', {
        id: variantId,
        values: { ...localRow.values, [variableId]: value },
      })
      return
    }
    editor.session.run('variants.setOverride', {
      variantId,
      ...(activeScopeFrameId ? { frameId: activeScopeFrameId } : {}),
      variableId,
      value,
    })
  }

  const handlePasteMatrix = (
    startRow: number,
    startCol: number,
    matrix: string[][],
    visibleRows: readonly ResolvedSheetRow[],
  ) => {
    if (viewOnly) return
    editor.session.gesture('editVariants', () => {
      let localCount = dv?.localRows?.length ?? 0
      for (let dr = 0; dr < matrix.length; dr++) {
        const cells = matrix[dr] ?? []
        let variantId = visibleRows[startRow + dr]?.row.id
        if (!variantId) {
          if (localCount >= MAX_FEED_ROWS) break
          variantId = makeFeedItemId('r')
          editor.session.run('variants.upsertLocalRow', { id: variantId, values: {} })
          localCount++
        }
        for (let dc = 0; dc < cells.length; dc++) {
          const variable = variables[startCol + dc]
          if (!variable) continue
          const coerced = coercePastedValue(cells[dc] ?? '', variable.type)
          if (coerced.ok) writeCell(variantId, variable.id, coerced.value)
        }
      }
    })
  }

  const handleFillRange = (source: CellRange, target: CellRange, visibleRows: readonly ResolvedSheetRow[]) => {
    if (viewOnly) return
    const srcHeight = source.r2 - source.r1 + 1
    editor.session.gesture('editVariants', () => {
      for (let r = target.r1; r <= target.r2; r++) {
        if (r >= source.r1 && r <= source.r2) continue
        const targetEntry = visibleRows[r]
        const srcOffset = (((r - source.r1) % srcHeight) + srcHeight) % srcHeight
        const srcEntry = visibleRows[source.r1 + srcOffset]
        if (!targetEntry || !srcEntry) continue
        for (let c = target.c1; c <= target.c2; c++) {
          const variable = variables[c]
          if (!variable) continue
          writeCell(targetEntry.row.id, variable.id, srcEntry.resolved.cells[variable.id] ?? null)
        }
      }
    })
  }

  const handleClearRange = (range: CellRange, visibleRows: readonly ResolvedSheetRow[]) => {
    if (viewOnly) return
    editor.session.gesture('editVariants', () => {
      for (let r = range.r1; r <= range.r2; r++) {
        const entry = visibleRows[r]
        if (!entry) continue
        for (let c = range.c1; c <= range.c2; c++) {
          const variable = variables[c]
          if (!variable) continue
          writeCell(entry.row.id, variable.id, variable.type === 'boolean' ? false : null)
        }
      }
    })
  }

  const gridColumns: StudioGridColumn<ResolvedSheetRow>[] = variables.map((variable) => ({
    id: variable.id,
    label: variable.name,
    size: variable.type === 'boolean' ? 160 : 210,
    minSize: 150,
    sortable: true,
    focusId: variable.id,
    getClipboardText: ({ resolved }) => formatCellForClipboard(resolved.cells[variable.id]),
    cellClassName: ({ resolved }) => {
      const tier = resolved.provenance[variable.id] ?? 'feed'
      if (tier === 'frame') return 'bg-warning/8 shadow-[inset_0_0_0_1.5px_rgba(245,158,11,0.75)]'
      if (tier === 'design') return 'bg-accent/6'
      return undefined
    },
    renderHeader: () => (
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-muted">{variableTypeIcon(variable.type, 13)}</span>
        <span className="truncate">{variable.name}</span>
        {dv?.feedId && dv.localVariables?.some((col) => col.id === variable.id) && (
          <span className="ms-auto text-micro text-muted">{v.localOnly}</span>
        )}
      </div>
    ),
    renderCell: ({ row, resolved }, _rowIndex, cellState) => (
      <VariantSheetCell
        workspaceId={workspaceId}
        brandId={brandId}
        variable={variable}
        value={resolved.cells[variable.id]}
        tier={resolved.provenance[variable.id] ?? 'feed'}
        frameName={scopedFrame?.name ?? null}
        hasSource={row.source === 'feed' && !!feed?.variables.some((column) => column.id === variable.id)}
        readOnly={viewOnly}
        cellState={cellState}
        onChange={(nextVal) => writeCell(row.id, variable.id, nextVal)}
        onApplyToAllFrames={() => {
          if (!activeScopeFrameId) return
          editor.session.run('variants.promoteOverride', {
            variantId: row.id,
            frameId: activeScopeFrameId,
            variableId: variable.id,
          })
        }}
        onResetFrame={() => {
          if (!activeScopeFrameId) return
          editor.session.run('variants.resetOverride', {
            variantId: row.id,
            frameId: activeScopeFrameId,
            variableId: variable.id,
          })
        }}
        onResetToFeed={() =>
          editor.session.run('variants.resetOverride', {
            variantId: row.id,
            variableId: variable.id,
          })
        }
      />
    ),
  }))

  return (
    <div data-testid="variant-sheet" className="flex min-h-0 flex-1 flex-col p-5">
      {error && !feedIssue && (
        <p role="alert" className="pb-3 text-label text-danger">
          {v.loadError}
        </p>
      )}
      <div ref={sheetHost} className="flex min-h-0 flex-1 flex-col gap-3">
        {feedIssue && rows.length === 0 && variables.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-line bg-side/70">
            <FeedUnavailable
              issue={feedIssue}
              layout="stage"
              canEdit={!viewOnly}
              busy={refreshing}
              onChooseFeed={openFeedMenu}
              onDisconnect={handleDisconnect}
              onRetry={() => void handleRefresh()}
            />
          </div>
        ) : (
          <>
            {feedIssue && (
              <FeedUnavailable
                issue={feedIssue}
                layout="banner"
                canEdit={!viewOnly}
                busy={refreshing}
                onChooseFeed={openFeedMenu}
                onDisconnect={handleDisconnect}
                onRetry={() => void handleRefresh()}
              />
            )}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-side/70">
              <VariantSheetToolbar
                editor={editor}
                dv={dv}
                viewOnly={viewOnly}
                addVarOpen={addVarOpen}
                onAddVarOpenChange={setAddVarOpen}
                pageFrames={pageFrames}
                activeScopeFrameId={activeScopeFrameId}
                onAddVariable={(id) => {
                  pendingFocus.current = id
                }}
                onAddVariant={handleAddVariant}
                onSelectScope={setSheetFrameId}
              />
              <StudioDataGrid
                rows={resolvedRows}
                columns={gridColumns}
                getRowId={({ row }) => row.id}
                ariaLabel={v.table}
                readOnly={viewOnly}
                estimateRowHeight={52}
                activeRowId={activeVariantId}
                onActiveRowChange={({ row }) => setActiveVariantId(row.id)}
                onPasteMatrix={handlePasteMatrix}
                onFillRange={handleFillRange}
                onClearRange={handleClearRange}
                headerBgClass="bg-surface"
                className="min-h-0 flex-1 bg-bg"
                renderRowNumber={(_, rowIndex, isActive) => (
                  <button
                    type="button"
                    aria-pressed={isActive}
                    className="size-7 cursor-pointer rounded-md hover:bg-hover aria-pressed:bg-accent-soft"
                  >
                    {rowIndex + 1}
                  </button>
                )}
                trailingHeader={
                  !viewOnly && (
                    <button
                      type="button"
                      disabled={(dv?.localVariables?.length ?? 0) >= MAX_FEED_VARIABLES}
                      aria-label={v.addVariable}
                      onClick={() => setAddVarOpen(true)}
                      className={cn(
                        'grid size-7 cursor-pointer place-items-center rounded-md text-muted hover:bg-hover hover:text-text',
                        FOCUS_RING,
                      )}
                    >
                      <PlusIcon size={14} aria-hidden />
                    </button>
                  )
                }
                renderTrailingCell={
                  !viewOnly
                    ? ({ row }, rowIndex) =>
                        row.source === 'local' ? (
                          <button
                            type="button"
                            aria-label={format(v.deleteRow, { n: rowIndex + 1 })}
                            className="grid size-7 cursor-pointer place-items-center rounded-md text-muted opacity-50 hover:bg-hover hover:text-danger focus:opacity-100 group-hover/row:opacity-100"
                            onClick={(e) => {
                              e.stopPropagation()
                              editor.session.run('variants.removeLocalRow', { id: row.id })
                            }}
                          >
                            <TrashIcon size={14} aria-hidden />
                          </button>
                        ) : null
                    : undefined
                }
              />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
