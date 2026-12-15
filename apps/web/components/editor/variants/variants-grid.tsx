'use client'

import { useMemo, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import {
  brandVariables,
  framesOf,
  mergedVariantRows,
  mergedVariantVariables,
  resolveVariantVariables,
  variantFrameProvenance,
  variantLabel,
} from '@dazbee/schema'

import { useBrandKit } from '@/components/brand-kit/use-brand-kit.ts'
import { useShownPage } from '@/components/editor/editor-hooks.ts'
import { FrameCanvas, useFrameVisibilityObserver } from '@/components/editor/frame-canvas.tsx'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { Select } from '@/components/ui/select.tsx'
import { cn } from '@/lib/cn.ts'
import { refreshBrandFeeds, refreshFeedDetail, useFeedDetail, useFeedIssue } from '@/lib/feeds-client.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { FeedUnavailable } from './feed-unavailable.tsx'
import {
  detachDesignFeed,
  setActiveVariantId,
  setGridFrameId,
  setVariantViewMode,
  useVariantsUi,
} from './variants-store.ts'

export function VariantsGrid({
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
  const { activeVariantId, gridFrameId } = useVariantsUi()
  const dv = design.meta.variants
  const feedIssue = useFeedIssue(brandId, dv?.feedId)
  const feed = useFeedDetail(workspaceId, brandId, dv?.feedId)
  const kit = useBrandKit(workspaceId, brandId)
  const [refreshing, setRefreshing] = useState(false)

  const handleDisconnect = () => detachDesignFeed(editor)

  const handleRetry = async () => {
    if (!dv?.feedId) return
    setRefreshing(true)
    try {
      await refreshBrandFeeds(workspaceId, brandId)
      await refreshFeedDetail(workspaceId, brandId, dv.feedId)
    } catch {
      // useFeedIssue updates state automatically
    } finally {
      setRefreshing(false)
    }
  }

  const observePreview = useFrameVisibilityObserver()

  const variables = useMemo(() => mergedVariantVariables(feed?.variables, dv), [feed?.variables, dv])
  const rows = useMemo(() => mergedVariantRows(feed?.rows, dv), [feed?.rows, dv])
  const pageFrames = useMemo(() => {
    void version
    return framesOf(design, shownPage)
  }, [design, version, shownPage])
  const framePair = useMemo(
    () => pageFrames.find(([id]) => id === gridFrameId) ?? pageFrames[0],
    [pageFrames, gridFrameId],
  )
  const frameId = framePair?.[0]
  const frame = framePair?.[1]

  const hasFill = frame ? frame.fills.some((f) => f.visible !== false) : true

  const resolvedRows = useMemo(() => {
    if (!frameId) return []
    const brandVars = kit ? brandVariables(kit) : editor.variables()
    return rows.map((row, idx) => {
      const resolved = resolveVariantVariables({
        brandVariables: brandVars,
        feedVariables: feed?.variables,
        feedRows: feed?.rows,
        designVariants: dv,
        variantId: row.id,
        frameId,
      })
      return {
        row,
        index: idx,
        label: variantLabel(row, variables, idx, dv?.designOverrides?.[row.id]),
        tier: variantFrameProvenance(dv, row.id, frameId),
        variables: resolved.variables,
      }
    })
  }, [frameId, kit, editor, rows, feed, dv, variables])

  return (
    <div data-testid="variants-grid" className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-3 px-6 pt-4 pb-3">
        {frame && frameId && (
          <Select
            name="grid-size"
            label={v.chooseSize}
            value={frameId}
            options={pageFrames.map(([id, f]) => ({
              value: id,
              label: f.name,
              short: `${f.name} · ${format(v.dimensions, { w: f.width, h: f.height })}`,
              hint: format(v.dimensions, { w: f.width, h: f.height }),
            }))}
            onChange={setGridFrameId}
            className="h-8 max-w-64 min-w-44 bg-card/90 px-2.5 text-label"
          />
        )}
        <span className="text-label text-muted tabular-nums">
          {format(rows.length === 1 ? v.variantCountOne : v.variantCountMany, { count: rows.length })}
        </span>
      </div>
      <div ref={overlayScroll} className="min-h-0 flex-1 overflow-auto px-6 pt-2 pb-8">
        {feedIssue && rows.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-line bg-side/70">
            <FeedUnavailable
              issue={feedIssue}
              layout="stage"
              canEdit={!viewOnly}
              busy={refreshing}
              onChooseFeed={() => setVariantViewMode('sheet')}
              onDisconnect={handleDisconnect}
              onRetry={() => void handleRetry()}
            />
          </div>
        ) : !frameId || !frame || !rows.length ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-line bg-side/70">
            <EmptyState art={!frame ? 'board' : 'feeds'} title={!frame ? v.addFrameToPreview : v.noRows} />
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {feedIssue && (
              <FeedUnavailable
                issue={feedIssue}
                layout="banner"
                canEdit={!viewOnly}
                busy={refreshing}
                onChooseFeed={() => setVariantViewMode('sheet')}
                onDisconnect={handleDisconnect}
                onRetry={() => void handleRetry()}
              />
            )}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,244px),1fr))] gap-x-6 gap-y-7">
              {resolvedRows.map(({ row, index, label, tier, variables: vars }) => {
                const selected = row.id === activeVariantId
                return (
                  <button
                    key={row.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setActiveVariantId(row.id)}
                    onDoubleClick={() => {
                      setActiveVariantId(row.id)
                      setVariantViewMode('frames')
                    }}
                    className={cn(
                      'group flex min-w-0 cursor-pointer flex-col gap-2.5 rounded-xl text-start focus-visible:outline-offset-4 [content-visibility:auto] [contain-intrinsic-size:auto_310px]',
                      FOCUS_RING,
                    )}
                  >
                    <span
                      className={cn(
                        'relative block w-full rounded-xl border p-3.5 transition-[border-color,background-color,box-shadow,transform] duration-150 ease-[var(--ease-out)] group-active:scale-[0.985]',
                        selected
                          ? 'border-accent bg-card/90 ring-1 ring-inset ring-accent'
                          : 'border-line/75 bg-card/60 group-hover:border-line-strong group-hover:bg-card/80',
                      )}
                    >
                      <FrameCanvas
                        source={editor}
                        frameId={frameId}
                        variables={vars}
                        version={version}
                        lazy={observePreview}
                        placeholder={v.rendering}
                        className="w-full"
                        canvasClassName={cn(
                          'rounded-[2px] shadow-[0_6px_22px_rgb(0_0_0/0.42)] ring-1 ring-white/10',
                          !hasFill && 'checker',
                        )}
                        style={{ aspectRatio: Math.max(0.72, Math.min(frame.width / frame.height, 1.85)) }}
                      />
                    </span>
                    <span className="flex w-full min-w-0 items-center gap-2 px-0.5 leading-[1.3]">
                      <span
                        title={label}
                        className={cn(
                          'min-w-0 flex-1 truncate text-label font-medium transition-colors duration-150',
                          selected ? 'text-text' : 'text-text/80 group-hover:text-text',
                        )}
                      >
                        {label}
                      </span>
                      {tier !== 'feed' && (
                        <span
                          aria-hidden
                          title={
                            tier === 'frame' ? format(v.frameOverrideNamed, { frame: frame.name }) : v.designOverride
                          }
                          className={cn(
                            'size-1.5 shrink-0 rounded-full',
                            tier === 'frame' ? 'bg-warning' : 'bg-accent',
                          )}
                        />
                      )}
                      <span
                        className={cn(
                          'shrink-0 text-caption tabular-nums',
                          selected ? 'font-medium text-accent-text' : 'text-muted/65',
                        )}
                      >
                        {index + 1}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
