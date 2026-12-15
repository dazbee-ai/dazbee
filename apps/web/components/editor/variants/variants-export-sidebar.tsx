'use client'

// Left-column export controls inside the centered Export modal:
// Output structure (interactive Asset naming tokens + live filename preview, Organization radio cards)
// and Format settings (Mode, Format, Scale, Quality).
import * as Popover from '@radix-ui/react-popover'

import type { SupportedVideoFormats } from '@dazbee/editor'
import {
  batchExportPath,
  type BatchNameToken,
  EXPORT_SCALES,
  type ExportFolderStructure,
  type ExportScale,
  type ExportType,
  isAnimatedExport,
  isRasterExport,
} from '@dazbee/schema'

import { FolderIcon, PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { Select } from '@/components/ui/select.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export type ExportModeKind = 'still' | 'video'
export type StillFormat = 'png' | 'jpg' | 'webp' | 'pdf' | 'svg'
export type VideoFormat = 'mp4' | 'webm' | 'gif'

const STILL_FORMATS: readonly StillFormat[] = ['png', 'jpg', 'webp', 'pdf', 'svg']
const VIDEO_FORMATS: readonly VideoFormat[] = ['mp4', 'webm', 'gif']
const ALL_TOKENS: readonly BatchNameToken[] = ['design', 'variant', 'frame', 'size']

export const EXPORT_FORMAT_LABELS: Record<ExportType, string> = {
  png: 'PNG',
  jpg: 'JPG',
  webp: 'WebP',
  pdf: 'PDF',
  svg: 'SVG',
  mp4: 'MP4',
  webm: 'WebM',
  gif: 'GIF',
}

export function VariantsExportSidebar({
  container,
  designName,
  mode,
  onModeChange,
  stillFormat,
  onStillFormatChange,
  videoFormat,
  onVideoFormatChange,
  videoFormats,
  scale,
  onScaleChange,
  quality,
  onQualityChange,
  folderStructure,
  onFolderStructureChange,
  nameTokens,
  onNameTokensChange,
  exampleVariant,
  exampleFrame,
  exampleSize,
}: {
  container: HTMLElement | null
  designName: string
  mode: ExportModeKind
  onModeChange: (next: ExportModeKind) => void
  stillFormat: StillFormat
  onStillFormatChange: (next: StillFormat) => void
  videoFormat: VideoFormat
  onVideoFormatChange: (next: VideoFormat) => void
  videoFormats: SupportedVideoFormats | null
  scale: ExportScale
  onScaleChange: (next: ExportScale) => void
  quality: number
  onQualityChange: (next: number) => void
  folderStructure: ExportFolderStructure
  onFolderStructureChange: (next: ExportFolderStructure) => void
  nameTokens: readonly BatchNameToken[]
  onNameTokensChange: (next: BatchNameToken[]) => void
  exampleVariant: string
  exampleFrame: string
  exampleSize: string
}) {
  const v = useMessages().editor.variantsUi
  const activeType: ExportType = mode === 'video' ? videoFormat : stillFormat
  const showScale = isRasterExport(activeType) || isAnimatedExport(activeType)
  const showQuality = activeType === 'jpg' || activeType === 'webp'

  const tokenLabels: Record<BatchNameToken, string> = {
    design: v.tokenDesign,
    variant: v.tokenVariant,
    frame: v.tokenFrame,
    size: v.tokenSize,
  }

  const unusedTokens = ALL_TOKENS.filter((tok) => !nameTokens.includes(tok))
  const previewPath = batchExportPath(
    folderStructure,
    exampleVariant,
    exampleFrame,
    activeType,
    showScale ? scale : 1,
    {
      designName,
      sizeLabel: exampleSize,
      nameTokens,
    },
  )

  const orgOptions: { value: ExportFolderStructure; title: string; desc: string }[] = [
    { value: 'flat', title: v.folderFlat, desc: v.folderFlatDesc },
    { value: 'by-size', title: v.folderBySize, desc: v.folderBySizeDesc },
    { value: 'by-variant', title: v.folderByVariant, desc: v.folderByVariantDesc },
  ]

  return (
    <div className="flex flex-col gap-5">
      {/* Output Structure */}
      <section className="flex flex-col gap-2.5">
        <div>
          <h2 className="text-label font-semibold text-text">{v.outputStructure}</h2>
          <p className="text-tiny text-muted">{v.outputStructureDesc}</p>
        </div>

        <div className="grid grid-cols-1 gap-3 min-[1040px]:grid-cols-2">
          {/* Asset Naming */}
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-side/60 p-3.5">
            <div className="flex flex-col gap-2">
              <span className="text-tiny font-medium text-text">{v.assetNaming}</span>
              <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-line bg-bg px-2 py-1.5">
                {nameTokens.map((token) => (
                  <span
                    key={token}
                    className="inline-flex h-6 items-center gap-1 rounded-md bg-field px-2 text-tiny font-medium text-text"
                  >
                    <span>{tokenLabels[token]}</span>
                    {nameTokens.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove ${tokenLabels[token]}`}
                        onClick={() => onNameTokensChange(nameTokens.filter((t) => t !== token))}
                        className="grid size-3.5 cursor-pointer place-items-center rounded text-muted hover:text-text"
                      >
                        <XIcon size={10} aria-hidden />
                      </button>
                    )}
                  </span>
                ))}

                {unusedTokens.length > 0 && (
                  <Popover.Root>
                    <Popover.Trigger asChild>
                      <button
                        type="button"
                        aria-label={v.addToken}
                        className={cn(
                          'ms-auto grid size-6 cursor-pointer place-items-center rounded-md border border-line bg-field text-muted hover:bg-hover hover:text-text',
                          FOCUS_RING,
                        )}
                      >
                        <PlusIcon size={12} aria-hidden />
                      </button>
                    </Popover.Trigger>
                    <Popover.Portal container={container}>
                      <Popover.Content
                        align="end"
                        sideOffset={6}
                        className={cn(POPOVER, 'z-[120] flex w-36 flex-col gap-0.5 p-1 text-label text-text')}
                      >
                        {unusedTokens.map((tok) => (
                          <button
                            key={tok}
                            type="button"
                            onClick={() => onNameTokensChange([...nameTokens, tok])}
                            className="flex h-7.5 w-full cursor-pointer items-center rounded-md px-2 text-start hover:bg-hover"
                          >
                            {tokenLabels[tok]}
                          </button>
                        ))}
                      </Popover.Content>
                    </Popover.Portal>
                  </Popover.Root>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-micro text-muted">{v.filenamePreview}</span>
              <div
                title={previewPath}
                className="truncate rounded-lg border border-line/70 bg-field px-2.5 py-2 font-mono text-tiny text-text"
              >
                {exampleSize ? previewPath : v.noneSelected}
              </div>
            </div>
          </div>

          {/* Organization */}
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-side/60 p-3.5">
            <span className="text-tiny font-medium text-text">{v.organization}</span>
            <div role="radiogroup" aria-label={v.organization} className="flex flex-col gap-1.5">
              {orgOptions.map((opt) => {
                const active = folderStructure === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onFolderStructureChange(opt.value)}
                    className={cn(
                      'flex cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-2 text-start transition-colors duration-150',
                      active
                        ? 'border-accent bg-accent/12'
                        : 'border-line bg-bg/60 hover:border-line-strong hover:bg-hover/40',
                      FOCUS_RING,
                    )}
                  >
                    <FolderIcon
                      size={15}
                      className={cn('shrink-0', active ? 'text-accent-text' : 'text-muted')}
                      aria-hidden
                    />
                    <div className="flex min-w-0 flex-1 flex-col leading-tight">
                      <span className={cn('text-tiny font-medium', active ? 'text-accent-text' : 'text-text')}>
                        {opt.title}
                      </span>
                      <span className="truncate text-micro text-muted">{opt.desc}</span>
                    </div>
                    <span
                      className={cn(
                        'grid size-4 shrink-0 place-items-center rounded-full border',
                        active ? 'border-accent' : 'border-line-strong',
                      )}
                    >
                      {active && <span className="size-2 rounded-full bg-accent" />}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Format */}
      <section className="flex flex-col gap-2.5">
        <div>
          <h2 className="text-label font-semibold text-text">{v.formatHeading}</h2>
          <p className="text-tiny text-muted">{v.formatDesc}</p>
        </div>

        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-side/60 p-3.5">
          {/* Mode */}
          <div className="flex flex-col gap-1">
            <span className="text-micro text-muted">{v.modeLabel}</span>
            <Select
              name="export-mode"
              label={v.modeLabel}
              value={mode}
              container={container}
              options={[
                { value: 'still', label: v.stillMode },
                { value: 'video', label: v.videoMode },
              ]}
              onChange={(next) => onModeChange(next as ExportModeKind)}
              className="h-8.5 min-w-26 bg-bg px-2.5 text-label"
            />
          </div>

          {/* Format */}
          <div className="flex flex-col gap-1">
            <span className="text-micro text-muted">{v.formatLabel}</span>
            {mode === 'still' ? (
              <Select
                name="export-still-format"
                label={v.formatLabel}
                value={stillFormat}
                container={container}
                options={STILL_FORMATS.map((fmt) => ({ value: fmt, label: EXPORT_FORMAT_LABELS[fmt] }))}
                onChange={(next) => onStillFormatChange(next as StillFormat)}
                className="h-8.5 min-w-26 bg-bg px-2.5 text-label"
              />
            ) : (
              <Select
                name="export-video-format"
                label={v.formatLabel}
                value={videoFormat}
                container={container}
                options={VIDEO_FORMATS.map((fmt) => ({
                  value: fmt,
                  label: EXPORT_FORMAT_LABELS[fmt],
                  disabled: !(
                    fmt === 'gif' || (fmt === 'mp4' ? Boolean(videoFormats?.mp4) : Boolean(videoFormats?.webm))
                  ),
                }))}
                onChange={(next) => onVideoFormatChange(next as VideoFormat)}
                className="h-8.5 min-w-26 bg-bg px-2.5 text-label"
              />
            )}
          </div>

          {/* Scale */}
          {showScale && (
            <div className="flex flex-col gap-1">
              <span className="text-micro text-muted">{v.scaleLabel}</span>
              <Select
                name="export-scale"
                label={v.scaleLabel}
                value={String(scale)}
                container={container}
                options={EXPORT_SCALES.map((s) => ({ value: String(s), label: format(v.scaleValue, { n: s }) }))}
                onChange={(next) => onScaleChange(Number(next) as ExportScale)}
                className="h-8.5 min-w-22 bg-bg px-2.5 font-mono text-label"
              />
            </div>
          )}

          {/* Quality */}
          {showQuality && (
            <label className="flex min-w-36 flex-1 flex-col gap-1.5">
              <div className="flex items-center justify-between text-micro">
                <span className="text-muted">{v.qualityLabel}</span>
                <span className="font-mono text-text tabular-nums">{format(v.percentValue, { n: quality })}</span>
              </div>
              <input
                type="range"
                name="export-quality"
                min={10}
                max={100}
                step={5}
                value={quality}
                onChange={(e) => onQualityChange(Number(e.target.value))}
                className="h-8.5 w-full accent-accent"
              />
            </label>
          )}
        </div>
      </section>
    </div>
  )
}
