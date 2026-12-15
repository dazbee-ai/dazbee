'use client'

// Variables panel for connecting a data source and inspecting the selected row.
import Link from 'next/link'
import { type ChangeEvent, type ReactNode, useMemo, useRef, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { hasDesignVariants, MAX_FEED_VARIABLES, mergedVariantVariables } from '@dazbee/schema'

import { ICON_BUTTON } from '@/components/editor/styles.ts'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import {
  ArrowsClockwiseIcon,
  CaretDownIcon,
  CaretRightIcon,
  GearSixIcon,
  type Icon,
  PlusIcon,
  RowsIcon,
  TrashIcon,
  UploadSimpleIcon,
  VariableIcon,
  WarningCircleIcon,
} from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import {
  importBrandFeedCsv,
  makeFeedItemId,
  refreshBrandFeeds,
  refreshFeedDetail,
  useBrandFeeds,
  useFeedDetail,
  useFeedIssue,
} from '@/lib/feeds-client.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { AddVariable } from './add-variable.tsx'
import { FeedPickerPopover } from './feed-picker-popover.tsx'
import { FeedUnavailable } from './feed-unavailable.tsx'
import { TableOptions } from './table-options.tsx'
import { variableTypeIcon } from './variable-binding.tsx'
import { detachDesignFeed, setActiveVariantId, setSheetFrameId, setVariantViewMode } from './variants-store.ts'

const OPTION = cn(
  'group flex w-full cursor-pointer items-center gap-3 rounded-xl border border-line bg-field/50 px-3 py-3 text-start transition-colors',
  'hover:border-line-strong hover:bg-hover data-[state=open]:border-accent data-[state=open]:bg-accent-soft disabled:cursor-wait disabled:opacity-60',
  FOCUS_RING,
)

export function VariantsPanel({
  editor,
  workspaceId,
  brandId,
  brandName,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  brandName: string
}) {
  const v = useMessages().editor.variantsUi
  const [beforeIcon, afterIcon] = v.bindHint.split('{icon}')
  const { design } = useLiveDesign(editor, 'held places')
  const viewOnly = useViewOnly()
  const fileRef = useRef<HTMLInputElement>(null)
  const dv = design.meta.variants
  const feeds = useBrandFeeds(workspaceId, brandId)
  const feedIssue = useFeedIssue(brandId, dv?.feedId)
  const activeFeed = useFeedDetail(workspaceId, brandId, dv?.feedId)

  const [pickerOpen, setPickerOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)

  const [pending, setPending] = useState<'attach' | 'import' | 'refresh' | null>(null)
  const busy = pending !== null
  const [error, setError] = useState<string | null>(null)

  const variables = useMemo(() => mergedVariantVariables(activeFeed?.variables, dv), [activeFeed?.variables, dv])
  const connected = hasDesignVariants(dv)
  const localIds = useMemo(() => new Set((dv?.localVariables ?? []).map((v) => v.id)), [dv?.localVariables])

  const attachFeed = async (feedId: string) => {
    setError(null)
    if (viewOnly || busy) return
    setPickerOpen(false)
    setPending('attach')
    try {
      const detail = await refreshFeedDetail(workspaceId, brandId, feedId)
      if (!detail) {
        setError(v.loadError)
        return
      }
      if (editor.destroyed()) return
      editor.session.run('variants.attachFeed', { feedId })
      setActiveVariantId(detail.rows[0]?.id ?? null)
      setSheetFrameId(null)
    } catch {
      setError(v.loadError)
    } finally {
      setPending(null)
    }
  }

  const handleUploadCsv = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError(null)
    setPending('import')
    try {
      const csv = await file.text()
      const name = file.name.replace(/\.csv$/i, '').trim() || 'Uploaded CSV'
      const result = await importBrandFeedCsv(workspaceId, brandId, { name, csv, ingestUrls: true })
      if (editor.destroyed()) return
      editor.session.run('variants.attachFeed', { feedId: result.feed.id })
      setSheetFrameId(null)
      if (result.warnings.length) setError(result.warnings.join(' · '))
      if (result.feed.rows[0]) setActiveVariantId(result.feed.rows[0].id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not import CSV')
    } finally {
      setPending(null)
    }
  }

  const handleStartBlank = () => {
    const id = makeFeedItemId('r')
    editor.session.gesture('editVariants', () => {
      editor.session.run('variants.upsertLocalVariable', { id: makeFeedItemId('v'), name: v.nameColumn, type: 'text' })
      editor.session.run('variants.upsertLocalRow', { id, values: {} })
    })
    setActiveVariantId(id)
    setSheetFrameId(null)
    setVariantViewMode('sheet')
  }

  const handleRefreshFeed = async () => {
    setPending('refresh')
    try {
      await refreshBrandFeeds(workspaceId, brandId)
      setError(null)
      if (dv?.feedId) await refreshFeedDetail(workspaceId, brandId, dv.feedId)
    } catch {
      setError(v.loadError)
    } finally {
      setPending(null)
    }
  }

  const openFeedPicker = () => {
    setPickerOpen(true)
    void refreshBrandFeeds(workspaceId, brandId).catch(() => setError(v.loadError))
  }

  const handleDisconnectFeed = () => detachDesignFeed(editor)

  const feedPickerPopover = (trigger: ReactNode) => (
    <FeedPickerPopover
      open={pickerOpen}
      onOpenChange={(next) => {
        setPickerOpen(next)
        if (next) void refreshBrandFeeds(workspaceId, brandId).catch(() => setError(v.loadError))
      }}
      brandName={brandName}
      feeds={feeds}
      selectedFeedId={dv?.feedId}
      onSelect={(feedId) => void attachFeed(feedId)}
      trigger={trigger}
    />
  )

  return (
    <div
      ref={overlayScroll}
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pb-3"
      data-testid="variants-panel"
    >
      <input
        ref={fileRef}
        name="variants-csv-upload"
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={handleUploadCsv}
      />

      {error && (
        <div
          role="alert"
          className="max-h-24 shrink-0 overflow-auto break-words rounded-md border border-danger/40 bg-danger/10 px-2.5 py-2 text-tiny text-danger"
        >
          {error}
        </div>
      )}

      {!connected ? (
        <div className="flex flex-col gap-2.5 pt-1">
          <p className="mb-1 text-small leading-relaxed text-pretty text-muted">{v.emptyHint}</p>
          {!viewOnly && (
            <>
              {feedPickerPopover(
                <button type="button" disabled={busy} data-testid="use-brand-feed" className={OPTION}>
                  <OptionContent
                    icon={RowsIcon}
                    title={pending === 'attach' ? v.loading : v.useBrandFeed}
                    description={v.useBrandFeedDesc}
                  />
                </button>,
              )}
              <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className={OPTION}>
                <OptionContent
                  icon={UploadSimpleIcon}
                  title={pending === 'import' ? v.importing : v.uploadCsv}
                  description={v.createFeedFromFile}
                />
              </button>
              <button type="button" disabled={busy} onClick={handleStartBlank} className={OPTION}>
                <OptionContent icon={PlusIcon} title={v.startBlank} description={v.startBlankDesc} />
              </button>
              <Link href={brandPath(workspaceId, brandId, 'feeds')} className={OPTION}>
                <OptionContent icon={GearSixIcon} title={v.manageBrandFeeds} description={v.manageBrandFeedsDesc} />
              </Link>
            </>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          {/* Feed selector + Refresh + Overflow */}
          <div className="flex items-center gap-1.5">
            {feedPickerPopover(
              <button
                type="button"
                disabled={viewOnly || busy}
                className={cn(
                  'flex h-8 min-w-0 flex-1 cursor-pointer items-center justify-between gap-1.5 rounded-md border px-2.5 text-label font-medium',
                  feedIssue
                    ? 'border-danger/45 bg-danger/8 text-danger hover:border-danger/65'
                    : 'border-line bg-field text-text hover:border-line-strong',
                  FOCUS_RING,
                )}
              >
                {feedIssue ? (
                  <WarningCircleIcon size={14} className="shrink-0 text-danger" aria-hidden />
                ) : (
                  <RowsIcon size={14} className="shrink-0 text-muted" aria-hidden />
                )}
                <span className="flex-1 truncate text-start">
                  {activeFeed?.name ??
                    (dv?.feedId
                      ? feedIssue === 'missing'
                        ? v.feedRemovedShort
                        : feedIssue === 'error'
                          ? v.missingFeed
                          : v.loading
                      : v.localTable)}
                </span>
                <CaretDownIcon size={12} className="shrink-0 text-muted" aria-hidden />
              </button>,
            )}
            {dv?.feedId && (
              <button
                type="button"
                aria-label={v.refresh}
                title={v.refresh}
                disabled={busy}
                onClick={() => void handleRefreshFeed()}
                className={cn(ICON_BUTTON, 'size-8 border border-line bg-field active:scale-[0.97]')}
              >
                <ArrowsClockwiseIcon size={13} className={busy ? 'animate-spin' : undefined} aria-hidden />
              </button>
            )}
            <TableOptions
              {...{ editor, workspaceId, brandId }}
              hasFeed={!!dv?.feedId}
              upload={() => fileRef.current?.click()}
            />
          </div>

          {feedIssue && (
            <FeedUnavailable
              issue={feedIssue}
              layout="compact"
              canEdit={!viewOnly}
              busy={busy}
              onChooseFeed={openFeedPicker}
              onDisconnect={handleDisconnectFeed}
              onRetry={() => void handleRefreshFeed()}
            />
          )}

          {/* Variable list */}
          {(!feedIssue || variables.length > 0) && (
            <div
              ref={overlayScroll}
              className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto border-t border-line pt-2"
            >
              {variables.map((variable) => {
                const isLocal = localIds.has(variable.id)
                return (
                  <div
                    key={variable.id}
                    className="group flex h-9 shrink-0 items-center gap-2 rounded-md px-2 text-label text-text hover:bg-hover"
                  >
                    <span className="shrink-0 text-muted">{variableTypeIcon(variable.type, 13)}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {variable.name}
                      {dv?.feedId && isLocal && <span className="block text-micro text-muted">{v.localOnly}</span>}
                    </span>
                    {isLocal && !viewOnly && (
                      <button
                        type="button"
                        aria-label={format(v.removeColumn, { name: variable.name })}
                        onClick={() => {
                          if (window.confirm(format(v.removeColumnPrompt, { name: variable.name })))
                            editor.session.run('variants.removeLocalVariable', { id: variable.id })
                        }}
                        className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted hover:text-danger opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                      >
                        <TrashIcon size={12} aria-hidden />
                      </button>
                    )}
                  </div>
                )
              })}
              {!viewOnly && (
                <>
                  <AddVariable editor={editor} open={addOpen} onOpenChange={setAddOpen}>
                    <button
                      type="button"
                      disabled={localIds.size >= MAX_FEED_VARIABLES}
                      className={cn(
                        'flex h-9 w-full shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 text-label font-medium text-muted hover:bg-hover hover:text-text disabled:cursor-default disabled:opacity-50',
                        FOCUS_RING,
                      )}
                    >
                      <PlusIcon size={14} aria-hidden />
                      {v.addVariable}
                    </button>
                  </AddVariable>
                  <p className="mt-2 border-t border-line px-1 pt-3 text-tiny leading-relaxed text-balance text-muted">
                    {beforeIcon}
                    <span
                      role="img"
                      aria-label={v.variableIcon}
                      className="inline-flex size-5 items-center justify-center rounded border border-line bg-field align-middle text-text"
                    >
                      <VariableIcon size={16} aria-hidden />
                    </span>
                    {afterIcon}
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function OptionContent({ icon: Mark, title, description }: { icon: Icon; title: string; description: string }) {
  return (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-text">
        <Mark size={18} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-label font-semibold text-text">{title}</span>
        <span className="text-tiny leading-snug text-muted">{description}</span>
      </span>
      <CaretRightIcon size={14} aria-hidden className="shrink-0 text-subtle group-hover:text-text rtl:rotate-180" />
    </>
  )
}
