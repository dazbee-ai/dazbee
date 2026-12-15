'use client'

// Right-column single-item live preview + export summary + Cancel / Start export footer,
// matching the user's reference centered Export modal layout.
import type { Editor } from '@dazbee/editor'
import {
  type DesignVariants,
  type FeedRow,
  type FeedVariable,
  type Frame,
  type Variables,
  variantFrameProvenance,
  variantLabel,
} from '@dazbee/schema'

import { FrameCanvas } from '@/components/editor/frame-canvas.tsx'
import { CaretLeftIcon, CaretRightIcon, DownloadSimpleIcon, InfoIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import type { FeedIssue } from '@/lib/feeds-client.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { FeedUnavailable } from './feed-unavailable.tsx'

export interface PreviewCombo {
  key: string
  row: FeedRow
  rowIndex: number
  frameId: string
  frame: Frame
}

export function VariantsExportPreview({
  editor,
  dv,
  feedIssue,
  variables,
  previewVariables,
  version,
  combos,
  previewIndex,
  onStep,
  formatLabel,
  sizeCount,
  variantCount,
  totalFiles,
  progress,
  error,
  canExport,
  onCancel,
  onExport,
}: {
  editor: Editor
  dv: DesignVariants | undefined
  feedIssue: FeedIssue | null
  variables: readonly FeedVariable[]
  previewVariables: Variables | undefined
  version: number
  combos: readonly PreviewCombo[]
  previewIndex: number
  onStep: (delta: number) => void
  formatLabel: string
  sizeCount: number
  variantCount: number
  totalFiles: number
  progress: { done: number; total: number } | null
  error: string | null
  canExport: boolean
  onCancel: () => void
  onExport: () => void
}) {
  const v = useMessages().editor.variantsUi
  const active = combos[Math.min(previewIndex, Math.max(0, combos.length - 1))]
  const activeRowName = active
    ? variantLabel(active.row, variables, active.rowIndex, dv?.designOverrides?.[active.row.id])
    : null
  const activeTier = active ? variantFrameProvenance(dv, active.row.id, active.frameId) : 'feed'
  const hasFill = active ? active.frame.fills.some((f) => f.visible !== false) : true

  const stepperTitle = active
    ? `${activeRowName} · ${format(v.dimensions, { w: active.frame.width, h: active.frame.height })}`
    : v.noneSelected

  return (
    <aside className="flex w-[348px] shrink-0 flex-col max-md:w-full max-md:min-h-96 border-s border-line bg-side/70">
      {/* Preview heading */}
      <div className="px-5 pt-4 pb-2.5">
        <h2 className="text-label font-semibold text-text">{v.outputPreview}</h2>
        <p className="text-tiny text-muted">
          {active ? `${previewIndex + 1} / ${totalFiles} · ${active.frame.name}` : v.noneSelected}
        </p>
      </div>

      {/* Single-item stepper */}
      <div className="px-5 pb-3">
        <div className="flex h-8.5 items-center justify-between gap-1 rounded-lg border border-line bg-bg px-1">
          <button
            type="button"
            aria-label={v.previousPreview}
            disabled={combos.length <= 1}
            onClick={() => onStep(-1)}
            className={cn(
              'grid size-6.5 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-hover hover:text-text disabled:cursor-not-allowed disabled:opacity-30',
              FOCUS_RING,
            )}
          >
            <CaretLeftIcon size={13} aria-hidden />
          </button>
          <span className="truncate px-1 font-mono text-tiny text-text tabular-nums" title={stepperTitle}>
            {stepperTitle}
          </span>
          <button
            type="button"
            aria-label={v.nextPreview}
            disabled={combos.length <= 1}
            onClick={() => onStep(1)}
            className={cn(
              'grid size-6.5 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-hover hover:text-text disabled:cursor-not-allowed disabled:opacity-30',
              FOCUS_RING,
            )}
          >
            <CaretRightIcon size={13} aria-hidden />
          </button>
        </div>
      </div>

      {/* Large focused single preview */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-5 pb-4">
        {active ? (
          <>
            <div
              className={cn(
                'flex size-full max-h-[280px] items-center justify-center overflow-hidden rounded-xl border border-line/80 p-2',
                !hasFill
                  ? 'bg-[repeating-conic-gradient(rgb(128_128_128_/_0.14)_0%_25%,transparent_0%_50%)] bg-[length:14px_14px]'
                  : 'bg-bg',
              )}
            >
              <FrameCanvas
                source={editor}
                frameId={active.frameId}
                variables={previewVariables}
                version={version}
                placeholder={v.rendering}
                label={`${activeRowName} — ${active.frame.name}`}
                className="size-full"
                canvasClassName="rounded-md"
              />
            </div>
            {activeTier !== 'feed' && (
              <span
                className={cn('text-micro font-medium', activeTier === 'frame' ? 'text-warning' : 'text-accent-text')}
              >
                {activeTier === 'frame' ? format(v.frameOverrideNamed, { frame: active.frame.name }) : v.designOverride}
              </span>
            )}
          </>
        ) : feedIssue ? (
          <FeedUnavailable
            issue={feedIssue}
            layout="compact"
            canEdit={false}
            hint={feedIssue === 'missing' ? v.exportFeedRemovedHint : v.feedErrorBody}
            className="w-full"
          />
        ) : (
          <div className="grid size-full place-items-center rounded-xl border border-dashed border-line text-center text-tiny text-muted">
            {v.selectAtLeastOne}
          </div>
        )}
      </div>

      {/* Summary info banner + Footer buttons */}
      <div className="flex shrink-0 flex-col gap-3 border-t border-line px-5 py-4">
        {error && (
          <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-tiny text-danger">
            {error}
          </div>
        )}

        {progress ? (
          <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-bg px-3 py-2.5">
            <div className="flex items-center justify-between text-tiny text-muted">
              <span>{format(v.exportingProgress, { done: progress.done, total: progress.total })}</span>
              <span className="font-mono text-text tabular-nums">
                {format(v.percentValue, { n: Math.round((progress.done / Math.max(1, progress.total)) * 100) })}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-field">
              <div
                className="h-full w-full origin-left rounded-full bg-accent transition-transform duration-150 rtl:origin-right"
                style={{ transform: `scaleX(${Math.min(1, progress.done / Math.max(1, progress.total))})` }}
              />
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-lg border border-line bg-field/80 px-3 py-2.5">
            <InfoIcon size={15} className="mt-0.5 shrink-0 text-muted" aria-hidden />
            <div className="flex min-w-0 flex-col leading-snug">
              <span className="text-tiny font-medium text-text">
                {format(v.aboutToExport, {
                  files: format(totalFiles === 1 ? v.fileCountOne : v.fileCountMany, { count: totalFiles }),
                })}
              </span>
              <span className="truncate font-mono text-micro text-muted tabular-nums">
                {format(v.exportMetaLine, {
                  variants: format(variantCount === 1 ? v.variantCountOne : v.variantCountMany, {
                    count: variantCount,
                  }),
                  sizes: format(sizeCount === 1 ? v.sizeCountOne : v.sizeCountMany, { count: sizeCount }),
                  fmt: formatLabel,
                })}
              </span>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className={cn(
              'h-9 cursor-pointer rounded-lg border border-line bg-bg px-3.5 text-label font-medium text-text transition-colors hover:bg-hover active:scale-[0.98]',
              FOCUS_RING,
            )}
          >
            {v.cancelExport}
          </button>
          <button
            type="button"
            disabled={!canExport || progress !== null}
            onClick={onExport}
            data-testid="export-variants-zip"
            className={cn(
              'inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-accent px-4 text-label font-semibold text-white transition-[filter,transform,opacity] hover:brightness-105 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45',
              FOCUS_RING,
            )}
          >
            <DownloadSimpleIcon size={14} aria-hidden />
            <span>{v.startExport}</span>
          </button>
        </div>
      </div>
    </aside>
  )
}
