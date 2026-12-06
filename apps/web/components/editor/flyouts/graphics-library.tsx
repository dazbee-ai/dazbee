'use client'

// The Assets panel's Graphics tab: search, category chips (All, Shapes, Stickers, 3D, Doodles,
// Icons), curated 4-column rows with "See all", and click-to-place for both local SVG graphics and
// storage-bundled artwork.
import { useEffect, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { AssetSummary } from '@dazbee/schema'

import { useViewOnly } from '@/components/editor/view-only.tsx'
import { EmptyState, NoMatch } from '@/components/ui/empty-state.tsx'
import { CaretLeftIcon, CaretRightIcon, MagnifyingGlassIcon, XIcon } from '@/components/ui/icons.tsx'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { brandPath, readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import {
  GRAPHIC_CATEGORIES,
  type GraphicCategory,
  type GraphicItem,
  GraphicsResponse,
} from '@/lib/editor/graphics-catalog.ts'
import { placeAsset } from '@/lib/editor/place-asset.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

const SEARCH_DELAY_MS = 150

export function GraphicsLibrary({
  editor,
  workspaceId,
  brandId,
  onAssetAdded,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  onAssetAdded: () => void
}) {
  const t = useMessages().editor.assetLibrary
  const viewOnly = useViewOnly()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<GraphicCategory>('all')
  const [data, setData] = useState<GraphicsResponse | null>(null)
  const [placingId, setPlacingId] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(
      () => {
        const params = new URLSearchParams({ kind: category })
        const q = query.trim()
        if (q) params.set('q', q)
        fetch(`${brandPath(workspaceId, brandId, 'graphics')}?${params}`, { signal: controller.signal })
          .then(async (res) => {
            if (res.ok) setData(GraphicsResponse.parse(await res.json()))
          })
          .catch(() => undefined)
      },
      query ? SEARCH_DELAY_MS : 0,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [workspaceId, brandId, query, category])

  const fileUrl = (item: GraphicItem) =>
    `${brandPath(workspaceId, brandId, 'graphics', 'file')}?id=${encodeURIComponent(item.id)}&style=${encodeURIComponent(item.style)}`

  const place = async (item: GraphicItem) => {
    if (viewOnly || placingId) return
    setPlacingId(item.id)
    try {
      if (item.source === 'svg') {
        const res = await fetch(fileUrl(item))
        if (!res.ok) return
        const svg = await res.text()
        const read = await editor.readSvg(svg, item.name)
        if (read) await editor.placeWhenSettled(read)
      } else if (item.sha256) {
        const res = await fetch(brandPath(workspaceId, brandId, 'assets', 'from-bundle'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sha256: item.sha256, name: item.name, tags: item.tags.slice(0, 6) }),
        })
        const asset = AssetSummary.parse(await readJson(res))
        onAssetAdded()
        placeAsset(editor, workspaceId, brandId, asset)
      }
    } catch {
      // Offline or unavailable bundled file: stay quiet.
    } finally {
      setPlacingId(null)
    }
  }

  const searched = query.trim()

  return (
    <div data-testid="graphics-library" className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2.5 px-1 pb-2.5">
        <label className="flex h-9 items-center gap-2 rounded-full border border-line bg-bg px-3 focus-within:border-accent">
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

        <div role="group" aria-label={t.filter} className="flex flex-wrap gap-1">
          {GRAPHIC_CATEGORIES.map((id) => {
            const active = category === id
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(id)}
                className={cn(
                  'h-7 cursor-pointer rounded-full px-2.5 text-tiny font-medium transition-colors duration-[var(--chrome-fast)]',
                  active ? 'bg-text text-bg' : 'bg-surface text-muted hover:bg-hover hover:text-text',
                )}
              >
                {t.graphicsCategories[id]}
              </button>
            )
          })}
        </div>
      </div>

      <div ref={overlayScroll} className="min-h-0 flex-1 overflow-y-auto px-1 pt-1 pb-4">
        {!data && (
          <div className="grid grid-cols-4 gap-2">
            {Array.from({ length: 12 }, (_, i) => (
              <div key={i} className="studio-shim aspect-square rounded-[0.625rem] bg-surface" />
            ))}
          </div>
        )}

        {data && !searched && category === 'all' && (
          <div className="flex flex-col gap-4">
            {data.sections.map((section) => (
              <section key={section.key} className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-caption font-semibold text-text">{t.graphicsCategories[section.key]}</h3>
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
                      src={fileUrl(item)}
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

        {data && (searched || category !== 'all') && (
          <div className="flex flex-col gap-2.5">
            {!searched && category !== 'all' && (
              <button
                type="button"
                onClick={() => setCategory('all')}
                className="inline-flex w-fit cursor-pointer items-center gap-1 text-tiny font-medium text-muted hover:text-text"
              >
                <CaretLeftIcon size={11} aria-hidden className="rtl:rotate-180" />
                {t.backToAll}
              </button>
            )}
            {data.items.length === 0 ? (
              searched ? (
                <NoMatch query={searched} />
              ) : (
                <EmptyState art="pictures" tight {...t.graphicsUnavailable} />
              )
            ) : (
              <div className="grid grid-cols-4 gap-2">
                {data.items.map((item) => (
                  <GraphicTile
                    key={item.id}
                    item={item}
                    src={fileUrl(item)}
                    busy={placingId === item.id}
                    disabled={viewOnly}
                    onPlace={() => void place(item)}
                  />
                ))}
              </div>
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
        'grid aspect-square cursor-pointer place-items-center overflow-hidden rounded-[0.625rem] border border-transparent bg-surface p-2.5 transition-colors duration-[var(--chrome-fast)] hover:border-accent disabled:cursor-default disabled:opacity-60',
        busy && 'border-accent bg-accent-soft',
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
