'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import type { Editor, SupportedVideoFormats } from '@dazbee/editor'
import {
  type BatchNameToken,
  brandVariables,
  DEFAULT_BATCH_NAME_TOKENS,
  type ExportBatchVariant,
  type ExportFolderStructure,
  type ExportScale,
  type ExportType,
  framesOf,
  mergedVariantRows,
  mergedVariantVariables,
  resolveVariantVariables,
  type Variables,
  variantLabel,
} from '@dazbee/schema'

import { useBrandKit } from '@/components/brand-kit/use-brand-kit.ts'
import { useShownPage } from '@/components/editor/editor-hooks.ts'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { cn } from '@/lib/cn.ts'
import { useFeedDetail, useFeedIssue } from '@/lib/feeds-client.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { ExportScopeCards } from './export-scope-cards.tsx'
import { type PreviewCombo, VariantsExportPreview } from './variants-export-preview.tsx'
import {
  EXPORT_FORMAT_LABELS,
  type ExportModeKind,
  type StillFormat,
  VariantsExportSidebar,
  type VideoFormat,
} from './variants-export-sidebar.tsx'
import { setVariantExportOpen, useVariantsUi } from './variants-store.ts'

function triggerDownload(name: string, type: string, bytes: Uint8Array<ArrayBuffer>) {
  const url = URL.createObjectURL(new Blob([bytes], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function VariantsExportView({
  editor,
  workspaceId,
  brandId,
  designName,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  designName: string
}) {
  const v = useMessages().editor.variantsUi
  const { design, version } = useLiveDesign(editor, 'held places')
  const { activeVariantId } = useVariantsUi()
  const pageId = useShownPage(editor)
  const dv = design.meta.variants
  const feedIssue = useFeedIssue(brandId, dv?.feedId)
  const feed = useFeedDetail(workspaceId, brandId, dv?.feedId)
  const kit = useBrandKit(workspaceId, brandId)

  const pageFrames = useMemo(() => {
    void version
    return framesOf(design, pageId)
  }, [design, version, pageId])
  const variables = useMemo(() => mergedVariantVariables(feed?.variables, dv), [feed?.variables, dv])
  const rows = useMemo(() => mergedVariantRows(feed?.rows, dv), [feed?.rows, dv])

  const [excludedFrames, setExcludedFrames] = useState(new Set<string>())
  const [excludedRows, setExcludedRows] = useState(new Set<string>())
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null)
  const [batchEnabled, setBatchEnabled] = useState(true)
  const [previewIndex, setPreviewIndex] = useState(0)

  const [mode, setMode] = useState<ExportModeKind>('still')
  const [stillFormat, setStillFormat] = useState<StillFormat>('png')
  const [videoFormat, setVideoFormat] = useState<VideoFormat>('mp4')
  const [videoFormats, setVideoFormats] = useState<SupportedVideoFormats | null>(null)
  const [scale, setScale] = useState<ExportScale>(1)
  const [quality, setQuality] = useState(90)
  const [folderStructure, setFolderStructure] = useState<ExportFolderStructure>('flat')
  const [nameTokens, setNameTokens] = useState<BatchNameToken[]>(() => [...DEFAULT_BATCH_NAME_TOKENS])
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    dialog?.showModal()
    return () => dialog?.close()
  }, [dialog])

  useEffect(() => {
    let alive = true
    void editor
      .supportedVideoFormats()
      .then((supported) => {
        if (!alive) return
        setVideoFormats(supported)
        if (!supported.mp4 && supported.webm) setVideoFormat('webm')
        else if (!supported.mp4 && !supported.webm) setVideoFormat('gif')
      })
      .catch(() => {
        if (!alive) return
        setVideoFormats({ mp4: null, webm: null, gif: true, aac: false, opus: false })
        setVideoFormat('gif')
      })
    return () => {
      alive = false
      abortRef.current?.abort()
    }
  }, [editor])

  const activeFrameEntries = useMemo(
    () => pageFrames.filter(([id]) => !excludedFrames.has(id)),
    [pageFrames, excludedFrames],
  )
  const activeRows = useMemo(() => {
    if (!batchEnabled) {
      const current = rows.find((r) => r.id === activeVariantId) ?? rows[0]
      return current ? [current] : []
    }
    return rows.filter((r) => !excludedRows.has(r.id))
  }, [batchEnabled, rows, activeVariantId, excludedRows])

  const combos = useMemo<PreviewCombo[]>(() => {
    const list: PreviewCombo[] = []
    activeRows.forEach((row) => {
      const rowIndex = rows.indexOf(row)
      for (const [frameId, frame] of activeFrameEntries) {
        list.push({ key: `${row.id}:${frameId}`, row, rowIndex, frameId, frame })
      }
    })
    return list
  }, [activeRows, activeFrameEntries, rows])

  const safeIndex = combos.length > 0 ? Math.min(previewIndex, combos.length - 1) : 0
  const activeCombo = combos[safeIndex]

  const previewVariables = useMemo(() => {
    if (!activeCombo) return undefined
    const brandVars = kit ? brandVariables(kit) : editor.variables()
    return resolveVariantVariables({
      brandVariables: brandVars,
      feedVariables: feed?.variables,
      feedRows: feed?.rows,
      designVariants: dv,
      variantId: activeCombo.row.id,
      frameId: activeCombo.frameId,
    }).variables
  }, [editor, kit, activeCombo, feed, dv])

  const stepPreview = (delta: number) => {
    if (combos.length <= 1) return
    setPreviewIndex((safeIndex + delta + combos.length) % combos.length)
  }

  const totalFiles = combos.length
  const activeType: ExportType = mode === 'video' ? videoFormat : stillFormat
  const canExport = totalFiles > 0 && (!dv?.feedId || !!feed)

  const handleCancel = () => {
    if (progress) {
      abortRef.current?.abort()
      return
    }
    setVariantExportOpen(false)
  }

  const runBatchExport = async () => {
    if (!canExport || abortRef.current) return
    setError(null)
    const controller = new AbortController()
    abortRef.current = controller
    setProgress({ done: 0, total: totalFiles })
    try {
      const brandVars = kit ? brandVariables(kit) : editor.variables()
      const frameIds = activeFrameEntries.map(([id]) => id)
      const batchVariants: ExportBatchVariant[] = activeRows.map((row) => {
        const frameVariables: Record<string, Variables> = {}
        for (const frameId of frameIds) {
          const resolved = resolveVariantVariables({
            brandVariables: brandVars,
            feedVariables: feed?.variables,
            feedRows: feed?.rows,
            designVariants: dv,
            variantId: row.id,
            frameId,
          })
          frameVariables[frameId] = resolved.variables
        }
        return {
          id: row.id,
          label: variantLabel(row, variables, rows.indexOf(row), dv?.designOverrides?.[row.id]).slice(0, 200),
          frameVariables,
        }
      })

      const file = await editor.exportVariantBatch(
        {
          frameIds,
          variants: batchVariants,
          type: activeType,
          quality,
          scale: activeType === 'pdf' || activeType === 'svg' ? 1 : scale,
          folderStructure,
          nameTokens,
        },
        (done, total) => setProgress({ done, total }),
        controller.signal,
      )
      if (controller.signal.aborted) return
      triggerDownload(file.name, file.type, file.bytes as Uint8Array<ArrayBuffer>)
      setVariantExportOpen(false)
    } catch (reason) {
      if (controller.signal.aborted) return
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      abortRef.current = null
      setProgress(null)
    }
  }

  const exampleVariant = activeCombo
    ? variantLabel(activeCombo.row, variables, activeCombo.rowIndex, dv?.designOverrides?.[activeCombo.row.id])
    : ''
  const exampleFrame = activeCombo?.frame.name ?? ''
  const exampleSize = activeCombo ? `${activeCombo.frame.width}x${activeCombo.frame.height}` : ''

  const modal = (
    <dialog
      ref={setDialog}
      aria-label={format(v.exportTitle, { name: designName })}
      onCancel={(e) => {
        e.preventDefault()
        handleCancel()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !progress) setVariantExportOpen(false)
      }}
      className="fixed inset-0 m-auto size-full max-h-none max-w-none items-center justify-center bg-transparent p-4 open:flex backdrop:bg-black/55 backdrop:backdrop-blur-[2px] md:p-8"
    >
      <div
        data-testid="variants-export-view"
        className="modal-in flex max-h-[min(88vh,740px)] w-full max-w-[1040px] flex-col overflow-hidden rounded-2xl border border-line bg-card text-text shadow-2xl"
      >
        {/* Modal Header */}
        <header className="flex h-13 shrink-0 items-center justify-between gap-4 border-b border-line px-5">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <h1 className="truncate font-display text-body font-semibold text-text">{designName}</h1>
            <span className="text-tiny text-muted">{v.exportWord}</span>
          </div>
          <button
            type="button"
            aria-label={v.backToEditor}
            onClick={handleCancel}
            className={cn(
              'grid size-8 cursor-pointer place-items-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-text',
              FOCUS_RING,
            )}
          >
            <XIcon size={15} aria-hidden />
          </button>
        </header>

        {/* Two-column body: Left controls | Right single Preview + Export footer */}
        <div className="flex min-h-0 flex-1 max-md:flex-col max-md:overflow-y-auto">
          <fieldset disabled={!!progress} className="contents">
            <div
              ref={overlayScroll}
              className="flex min-w-0 flex-1 flex-col gap-5 overflow-y-auto p-5 max-md:flex-none max-md:overflow-visible"
            >
              <ExportScopeCards
                container={dialog}
                pageFrames={pageFrames}
                activeFrameCount={activeFrameEntries.length}
                excludedFrames={excludedFrames}
                onExcludedFramesChange={setExcludedFrames}
                batchEnabled={batchEnabled}
                onToggleBatch={() => setBatchEnabled((was) => !was)}
                rows={rows}
                activeRowCount={activeRows.length}
                variables={variables}
                dv={dv}
                excludedRows={excludedRows}
                onExcludedRowsChange={setExcludedRows}
              />

              <VariantsExportSidebar
                container={dialog}
                designName={designName}
                mode={mode}
                onModeChange={setMode}
                stillFormat={stillFormat}
                onStillFormatChange={setStillFormat}
                videoFormat={videoFormat}
                onVideoFormatChange={setVideoFormat}
                videoFormats={videoFormats}
                scale={scale}
                onScaleChange={setScale}
                quality={quality}
                onQualityChange={setQuality}
                folderStructure={folderStructure}
                onFolderStructureChange={setFolderStructure}
                nameTokens={nameTokens}
                onNameTokensChange={setNameTokens}
                exampleVariant={exampleVariant}
                exampleFrame={exampleFrame}
                exampleSize={exampleSize}
              />
            </div>
          </fieldset>

          <VariantsExportPreview
            editor={editor}
            dv={dv}
            feedIssue={feedIssue}
            variables={variables}
            previewVariables={previewVariables}
            version={version}
            combos={combos}
            previewIndex={safeIndex}
            onStep={stepPreview}
            formatLabel={EXPORT_FORMAT_LABELS[activeType]}
            sizeCount={activeFrameEntries.length}
            variantCount={activeRows.length}
            totalFiles={totalFiles}
            progress={progress}
            error={
              error ??
              (feedIssue
                ? null
                : pageFrames.length === 0
                  ? v.addFrameToPreview
                  : rows.length === 0
                    ? dv?.feedId && !feed
                      ? v.loading
                      : v.noRows
                    : null)
            }
            canExport={canExport}
            onCancel={handleCancel}
            onExport={() => void runBatchExport()}
          />
        </div>
      </div>
    </dialog>
  )

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal
}
