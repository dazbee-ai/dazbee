'use client'

// The Images tab's upload controls: the compact filter/sort/add-from-link popover, the Upload
// button, the dashed drop zone, and the live upload progress cards.
import * as Popover from '@radix-ui/react-popover'
import { type FormEvent, useState } from 'react'

import { AssetSummary } from '@dazbee/schema'

import { LinkIcon, SortListIcon, UploadSimpleIcon, XIcon } from '@/components/ui/icons.tsx'
import { brandPath, readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import type { AssetSort } from '@/lib/editor/asset-filter.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'
import { ASSET_ACCEPT as ACCEPT, type AssetUploadOwner } from '@/lib/upload-asset.ts'

export interface AssetUploadItem {
  key: string
  name: string
  progress: number
  error?: string
}

export function AssetFilterPopover({
  workspaceId,
  brandId,
  owner,
  sort,
  onSort,
  anyAi,
  madeWithAi,
  onMadeWithAi,
  viewOnly,
  onUrlAdded,
  triggerClassName,
  iconSize = 15,
}: {
  workspaceId: string
  brandId: string
  owner?: AssetUploadOwner | undefined
  sort: AssetSort
  onSort: (sort: AssetSort) => void
  anyAi: boolean
  madeWithAi: boolean
  onMadeWithAi: (value: boolean) => void
  viewOnly: boolean
  onUrlAdded: (asset: AssetSummary) => void
  triggerClassName?: string
  iconSize?: number
}) {
  const t = useMessages().editor.assetLibrary
  const [open, setOpen] = useState(false)
  const [urlValue, setUrlValue] = useState('')
  const [urlBusy, setUrlBusy] = useState(false)
  const [urlError, setUrlError] = useState<string | null>(null)

  const submitUrl = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = urlValue.trim()
    if (!trimmed || urlBusy) return
    setUrlBusy(true)
    setUrlError(null)
    try {
      const res = await fetch(brandPath(workspaceId, brandId, 'assets', 'from-url'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          url: trimmed,
          ...(owner?.projectId
            ? { projectId: owner.projectId }
            : owner?.designId
              ? { designId: owner.designId }
              : owner?.boardId
                ? { boardId: owner.boardId }
                : {}),
          ...(owner?.folderId ? { folderId: owner.folderId } : {}),
        }),
      })
      const asset = AssetSummary.parse(await readJson(res))
      setUrlValue('')
      setOpen(false)
      onUrlAdded(asset)
    } catch (err: unknown) {
      setUrlError(err instanceof Error ? err.message : String(err))
    } finally {
      setUrlBusy(false)
    }
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={t.filtersAndSort}
          className={
            triggerClassName ??
            cn(
              'grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-line bg-bg text-muted hover:border-line-strong hover:text-text',
              (sort !== 'newest' || madeWithAi) && 'border-transparent bg-accent-soft text-accent-text',
            )
          }
        >
          <SortListIcon size={iconSize} aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          className="pop-in z-50 flex w-64 flex-col gap-3 rounded-xl border border-line-strong bg-bg p-3 text-text"
        >
          <div className="flex flex-col gap-1.5">
            <span className="text-tiny font-medium text-muted">{t.sort.label}</span>
            <div className="flex gap-1">
              {(['newest', 'name'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={sort === mode}
                  onClick={() => onSort(mode)}
                  className={cn(
                    'h-8 flex-1 cursor-pointer rounded-md px-2.5 text-tiny font-medium',
                    sort === mode ? 'bg-accent-soft text-accent-text' : 'bg-surface text-muted hover:text-text',
                  )}
                >
                  {t.sort[mode]}
                </button>
              ))}
            </div>
          </div>

          {(anyAi || madeWithAi) && (
            <div className="flex flex-col gap-1.5">
              <span className="text-tiny font-medium text-muted">{t.filter}</span>
              <div className="flex gap-1">
                {([false, true] as const).map((ai) => (
                  <button
                    key={String(ai)}
                    type="button"
                    aria-pressed={madeWithAi === ai}
                    data-filter={ai ? 'ai' : 'all'}
                    onClick={() => onMadeWithAi(ai)}
                    className={cn(
                      'h-8 flex-1 cursor-pointer rounded-md px-2.5 text-tiny font-medium',
                      madeWithAi === ai ? 'bg-accent-soft text-accent-text' : 'bg-surface text-muted hover:text-text',
                    )}
                  >
                    {ai ? t.madeWithAi : t.images}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!viewOnly && (
            <form onSubmit={(e) => void submitUrl(e)} className="flex flex-col gap-1.5 border-t border-line pt-2.5">
              <span className="flex items-center gap-1.5 text-tiny font-medium text-muted">
                <LinkIcon size={12} aria-hidden />
                {t.addFromUrl}
              </span>
              <div className="flex gap-1.5">
                <input
                  name="asset-url"
                  type="url"
                  value={urlValue}
                  onChange={(e) => setUrlValue(e.target.value)}
                  placeholder={t.urlPlaceholder}
                  className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-tiny text-text outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  disabled={urlBusy || !urlValue.trim()}
                  className="h-8 shrink-0 cursor-pointer rounded-md bg-accent-soft px-2.5 text-tiny font-medium text-accent-text hover:opacity-90 disabled:opacity-40"
                >
                  {urlBusy ? t.addingUrl : t.addUrl}
                </button>
              </div>
              {urlError && (
                <p role="alert" className="text-micro text-danger">
                  {urlError}
                </p>
              )}
            </form>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

export function AssetUploadBox({
  dropping,
  uploads,
  onDismissError,
  floating = 'panel',
}: {
  dropping: boolean
  uploads: readonly AssetUploadItem[]
  onDismissError: (key: string) => void
  /** Where the overlays float: viewport-fixed on the full Assets page, or container-scoped in panels/pickers. */
  floating?: 'page' | 'panel'
}) {
  const t = useMessages().editor.assetLibrary
  const locale = useLocale()
  const activeUploads = uploads.filter((u) => !u.error)
  const isPage = floating === 'page'

  return (
    <>
      {dropping && (
        <div
          aria-hidden
          className={cn(
            'pointer-events-none z-40 grid place-items-center rounded-card border-2 border-dashed border-accent bg-accent-soft/20 backdrop-blur-[2px]',
            isPage ? 'fixed inset-4' : 'absolute inset-0',
          )}
        >
          <div className="flex flex-col items-center gap-1 rounded-card border border-line-strong bg-card px-5 py-3.5 text-center shadow-panel">
            <UploadSimpleIcon size={20} className="text-accent-text" aria-hidden />
            <span className="text-small font-semibold text-text">{t.dropHere}</span>
            <span className="text-micro text-muted">{t.dropZoneHint}</span>
          </div>
        </div>
      )}

      {uploads.length > 0 && (
        <div
          data-testid="asset-uploads"
          className={cn(
            'toast-in z-40 flex flex-col gap-2 rounded-card border border-line-strong bg-card p-3 shadow-panel',
            isPage ? 'fixed end-6 bottom-6 w-[min(22rem,calc(100vw-3rem))]' : 'absolute inset-x-0 bottom-2',
          )}
        >
          {activeUploads.length > 0 && (
            <p className="text-tiny font-medium text-muted">
              {counted(locale, t.uploadingCount, activeUploads.length)}
            </p>
          )}
          <ul aria-label={t.upload} className="flex max-h-52 flex-col gap-1.5 overflow-y-auto">
            {uploads.map((u) => {
              const pct = new Intl.NumberFormat(locale, { style: 'percent' }).format(u.progress)
              return (
                <li key={u.key} className="flex flex-col gap-1.5 rounded-[0.625rem] border border-line bg-bg p-2.5">
                  <div className="flex items-center gap-2 text-tiny">
                    <span
                      className={cn('min-w-0 flex-1 truncate font-medium', u.error ? 'text-danger' : 'text-text')}
                      role={u.error ? 'alert' : undefined}
                    >
                      {u.error ? format(t.uploadFailed, { name: u.name, reason: u.error }) : u.name}
                    </span>
                    {!u.error ? (
                      <span className="font-mono text-micro text-muted tabular-nums">{pct}</span>
                    ) : (
                      <button
                        type="button"
                        aria-label={t.done}
                        onClick={() => onDismissError(u.key)}
                        className="grid size-5 cursor-pointer place-items-center rounded-row text-subtle hover:bg-hover hover:text-text"
                      >
                        <XIcon size={12} aria-hidden />
                      </button>
                    )}
                  </div>
                  {!u.error && (
                    <div
                      role="progressbar"
                      aria-label={format(t.uploading, { name: u.name })}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(u.progress * 100)}
                      className="h-1.5 overflow-hidden rounded-full bg-surface"
                    >
                      <div
                        className={cn(
                          'h-full w-full origin-left rounded-full bg-accent-solid transition-transform rtl:origin-right',
                          u.progress >= 1 && 'animate-pulse',
                        )}
                        style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, u.progress))})` }}
                      />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </>
  )
}

export function UploadButton({
  className,
  label,
  onFiles,
  iconSize = 14,
  iconOnly = false,
}: {
  className: string
  label: string
  onFiles: (files: File[]) => void
  iconSize?: number
  iconOnly?: boolean
}) {
  return (
    <label className={className} title={iconOnly ? label : undefined}>
      <UploadSimpleIcon size={iconSize} aria-hidden />
      {iconOnly ? <span className="sr-only">{label}</span> : label}
      <input
        name="images"
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
    </label>
  )
}
