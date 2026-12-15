'use client'

// The Assets panel's Graphics tab: search, curated 4-column category sections with "See all",
// infinite-scrolling category grids, and click-to-place for local SVGs and R2/storage-bundled artwork.
import { useCallback, useEffect, useRef, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { AssetSummary } from '@dazbee/schema'

import { useViewOnly } from '@/components/editor/view-only.tsx'
import { EmptyState, NoMatch } from '@/components/ui/empty-state.tsx'
import { CaretLeftIcon, CaretRightIcon, MagnifyingGlassIcon, XIcon } from '@/components/ui/icons.tsx'
import { useOverlayScroll } from '@/components/ui/overlay-scroll.ts'
import { brandPath, readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { placeAsset } from '@/lib/editor/place-asset.ts'
import { type GraphicCategory, type GraphicItem, GraphicsResponse } from '@/lib/graphics-catalog.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { type AssetUploadOwner, sendAsset } from '@/lib/upload-asset.ts'

const SEARCH_DELAY_MS = 150
const PAGE_SIZE = 48

export function GraphicsLibrary({
  editor,
  workspaceId,
  brandId,
  owner,
  onAssetAdded,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  owner?: AssetUploadOwner | undefined
  onAssetAdded: () => void
}) {
  const t = useMessages().editor.assetLibrary
  const viewOnly = useViewOnly()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const scrollRefCallback = useOverlayScroll(scrollRef)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const loadMoreController = useRef<AbortController | null>(null)

  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<GraphicCategory>('all')
  const [data, setData] = useState<GraphicsResponse | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [placingId, setPlacingId] = useState<string | null>(null)

  const searched = query.trim()

  useEffect(() => {
    loadMoreController.current?.abort()
    loadMoreController.current = null
    setLoadingMore(false)
    setLoadFailed(false)
    if (scrollRef.current) scrollRef.current.scrollTop = 0

    const controller = new AbortController()
    const timer = setTimeout(
      () => {
        const params = new URLSearchParams({ kind: category, offset: '0', limit: String(PAGE_SIZE) })
        if (searched) params.set('q', searched)
        fetch(`${brandPath(workspaceId, brandId, 'graphics')}?${params}`, { signal: controller.signal })
          .then(async (res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const next = GraphicsResponse.parse(await res.json())
            if (controller.signal.aborted) return
            setLoadFailed(false)
            setData(next)
          })
          .catch(() => {
            if (!controller.signal.aborted) {
              setData(null)
              setLoadFailed(true)
            }
          })
      },
      searched ? SEARCH_DELAY_MS : 0,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
      loadMoreController.current?.abort()
      loadMoreController.current = null
    }
  }, [workspaceId, brandId, searched, category, attempt])

  const loadMore = useCallback(() => {
    if (!data || !data.hasMore || loadingMore) return
    const nextOffset = data.items.length
    loadMoreController.current?.abort()
    const controller = new AbortController()
    loadMoreController.current = controller
    setLoadingMore(true)

    const params = new URLSearchParams({
      kind: category,
      offset: String(nextOffset),
      limit: String(PAGE_SIZE),
    })
    if (searched) params.set('q', searched)

    fetch(`${brandPath(workspaceId, brandId, 'graphics')}?${params}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) return
        const next = GraphicsResponse.parse(await res.json())
        setData((prev) => {
          if (!prev) return next
          const seen = new Set(prev.items.map((item) => item.id))
          const merged = [...prev.items, ...next.items.filter((item) => !seen.has(item.id))]
          return { ...next, items: merged }
        })
      })
      .catch(() => undefined)
      .finally(() => {
        if (loadMoreController.current === controller) {
          loadMoreController.current = null
          setLoadingMore(false)
        }
      })
  }, [workspaceId, brandId, category, searched, data, loadingMore])

  useEffect(() => {
    const sentinel = sentinelRef.current
    const root = scrollRef.current
    if (!sentinel || !data?.hasMore || loadingMore) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore()
      },
      { root, rootMargin: '240px' },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [data?.hasMore, data?.items.length, loadingMore, loadMore])

  const fileUrl = (item: GraphicItem) =>
    `${brandPath(workspaceId, brandId, 'graphics', 'file')}?id=${encodeURIComponent(item.id)}&style=${encodeURIComponent(item.style)}`

  const place = async (item: GraphicItem) => {
    if (viewOnly || placingId) return
    setPlacingId(item.id)
    try {
      if (item.format === 'svg') {
        const res = await fetch(fileUrl(item))
        if (!res.ok) return
        const svg = await res.text()
        const read = await editor.readSvg(svg, item.name)
        if (read) await editor.placeWhenSettled(read)
      } else if (item.sha256) {
        const res = await fetch(brandPath(workspaceId, brandId, 'assets', 'from-bundle'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            sha256: item.sha256,
            name: item.name,
            tags: item.tags.slice(0, 6),
            ...(owner?.projectId
              ? { projectId: owner.projectId }
              : owner?.designId
                ? { designId: owner.designId }
                : owner?.boardId
                  ? { boardId: owner.boardId }
                  : {}),
          }),
        })
        if (res.ok) {
          const asset = AssetSummary.parse(await readJson(res))
          onAssetAdded()
          placeAsset(editor, workspaceId, brandId, asset)
        } else if (res.status === 404 && item.previewUrl) {
          const fileRes = await fetch(fileUrl(item))
          if (!fileRes.ok) return
          const blob = await fileRes.blob()
          const file = new File([blob], `${item.name}.png`, { type: blob.type || 'image/png' })
          const asset = await sendAsset(workspaceId, brandId, file, () => undefined, owner)
          onAssetAdded()
          placeAsset(editor, workspaceId, brandId, asset)
        }
      }
    } catch {
      // Offline or unavailable bundled file: stay quiet.
    } finally {
      setPlacingId(null)
    }
  }

  const showingGrid = Boolean(data && (searched || category !== 'all'))

  return (
    <div data-testid="graphics-library" className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2 pb-2.5">
        <label className="flex h-9 items-center gap-2 rounded-lg border border-line bg-bg px-3 focus-within:border-accent">
          <MagnifyingGlassIcon size={14} aria-hidden className="shrink-0 text-subtle" />
          <input
            name="graphics-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t.searchGraphics}
            placeholder={t.searchGraphics}
            className="h-full min-w-0 flex-1 bg-transparent text-small outline-none placeholder:text-subtle"
          />
          {query && (
            <button
              type="button"
              aria-label={t.done}
              onClick={() => setQuery('')}
              className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full text-subtle hover:bg-hover hover:text-text"
            >
              <XIcon size={11} aria-hidden />
            </button>
          )}
        </label>
      </div>

      <div ref={scrollRefCallback} className="min-h-0 flex-1 overflow-y-auto px-1 pt-1 pb-4">
        {!data && !loadFailed && (
          <div className="grid grid-cols-4 gap-2">
            {Array.from({ length: 16 }, (_, i) => (
              <div key={i} className="studio-shim aspect-square rounded-[0.625rem] bg-surface" />
            ))}
          </div>
        )}

        {loadFailed && (
          <p role="alert" className="flex items-center gap-2 py-6 text-small text-muted">
            {t.loadFailed}
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="cursor-pointer font-semibold text-text hover:underline"
            >
              {t.tryAgain}
            </button>
          </p>
        )}

        {data && !searched && category === 'all' && (
          <div className="flex flex-col gap-4">
            {data.sections.map((section) => (
              <section key={section.key} className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <h3 className="text-caption font-semibold text-text">{t.graphicsCategories[section.key]}</h3>
                    <span className="text-tiny tabular-nums text-subtle">{section.total.toLocaleString()}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCategory(section.key)}
                    className="inline-flex cursor-pointer items-center gap-0.5 text-tiny font-medium text-muted hover:text-text"
                  >
                    {t.seeAll}
                    <CaretRightIcon size={11} aria-hidden className="rtl:rotate-180" />
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {section.items.map((item) => (
                    <GraphicTile
                      key={item.id}
                      item={item}
                      src={item.previewUrl ?? fileUrl(item)}
                      busy={placingId === item.id}
                      disabled={viewOnly}
                      onPlace={() => void place(item)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        {showingGrid && data && (
          <div className="flex flex-col gap-2.5">
            {category !== 'all' && (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setCategory('all')}
                  className="inline-flex w-fit cursor-pointer items-center gap-1 text-tiny font-medium text-muted hover:text-text"
                >
                  <CaretLeftIcon size={11} aria-hidden className="rtl:rotate-180" />
                  {t.backToAll}
                </button>
                <span className="text-tiny font-medium tabular-nums text-subtle">
                  {t.graphicsCategories[category]} · {data.total.toLocaleString()}
                </span>
              </div>
            )}
            {data.items.length === 0 ? (
              searched ? (
                <NoMatch query={searched} />
              ) : (
                <EmptyState art="pictures" tight {...t.graphicsUnavailable} />
              )
            ) : (
              <>
                <div className="grid grid-cols-4 gap-2">
                  {data.items.map((item) => (
                    <GraphicTile
                      key={item.id}
                      item={item}
                      src={item.previewUrl ?? fileUrl(item)}
                      busy={placingId === item.id}
                      disabled={viewOnly}
                      onPlace={() => void place(item)}
                    />
                  ))}
                </div>
                {data.hasMore && (
                  <div ref={sentinelRef} className="flex justify-center pt-2">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={loadMore}
                      className="h-8 cursor-pointer rounded-full border border-line bg-bg px-3.5 text-tiny font-medium text-muted hover:bg-hover hover:text-text disabled:cursor-default disabled:opacity-60"
                    >
                      {loadingMore ? t.loadingMore : t.loadMore}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function GraphicTile({
  item,
  src,
  busy,
  disabled,
  onPlace,
}: {
  item: GraphicItem
  src: string
  busy: boolean
  disabled: boolean
  onPlace: () => void
}) {
  const t = useMessages().editor.assetLibrary
  return (
    <button
      type="button"
      disabled={disabled || busy}
      aria-label={format(t.placeGraphic, { name: item.name })}
      title={item.name}
      onClick={onPlace}
      className={cn(
        'grid aspect-square cursor-pointer place-items-center overflow-hidden rounded-[0.625rem] border border-transparent bg-surface p-2.5 transition-colors duration-[var(--chrome-fast)] hover:border-accent disabled:cursor-default disabled:opacity-60 [content-visibility:auto] [contain-intrinsic-size:auto_64px]',
        busy && 'bg-accent-soft',
      )}
    >
      <img
        src={src}
        alt=""
        draggable={false}
        loading="lazy"
        className={cn('size-full object-contain', item.monochrome && 'dark:invert')}
      />
    </button>
  )
}
