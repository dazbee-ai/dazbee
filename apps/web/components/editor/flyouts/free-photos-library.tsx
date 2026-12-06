'use client'

// The Assets panel's Free photos tab: Pixabay stock search with orientation and colour filters,
// helper line naming the brand, 2-column masonry with Pixabay badges, attribution popover, and
// click-to-save-and-place into the brand's library.
import * as Popover from '@radix-ui/react-popover'
import { useEffect, useState } from 'react'
import { z } from 'zod'

import type { Editor } from '@dazbee/editor'
import { AssetSummary, STOCK_COLOURS, STOCK_ORIENTATIONS, type StockPhoto, StockResults } from '@dazbee/schema'

import { useViewOnly } from '@/components/editor/view-only.tsx'
import { EmptyState, NoMatch } from '@/components/ui/empty-state.tsx'
import {
  ArrowUpRightIcon,
  DotsThreeIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  SortListIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { brandPath, readJson, workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { splitColumns } from '@/lib/editor/asset-filter.ts'
import { placeAsset } from '@/lib/editor/place-asset.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

const StockProxyResponse = StockResults.extend({ available: z.boolean() })
type Orientation = (typeof STOCK_ORIENTATIONS)[number]
type Colour = (typeof STOCK_COLOURS)[number] | ''

const SEARCH_DELAY_MS = 220
const DEFAULT_SEED_QUERY = 'coffee'

export function FreePhotosLibrary({
  editor,
  workspaceId,
  brandId,
  brandName,
  onAssetAdded,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  brandName?: string
  onAssetAdded: () => void
}) {
  const t = useMessages().editor.assetLibrary
  const viewOnly = useViewOnly()
  const [query, setQuery] = useState('')
  const [orientation, setOrientation] = useState<Orientation>('any')
  const [colour, setColour] = useState<Colour>('')
  const [available, setAvailable] = useState<boolean | null>(null)
  const [photos, setPhotos] = useState<StockPhoto[] | null>(null)
  const [savingId, setSavingId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const effective = query.trim() || DEFAULT_SEED_QUERY
    const timer = setTimeout(
      () => {
        const params = new URLSearchParams({ q: effective })
        if (orientation !== 'any') params.set('orientation', orientation)
        if (colour) params.set('colour', colour)
        fetch(`${workspacePath(workspaceId, 'stock', 'photos')}?${params}`, { signal: controller.signal })
          .then(async (res) => {
            if (!res.ok) return
            const parsed = StockProxyResponse.parse(await res.json())
            setAvailable(parsed.available)
            setPhotos(parsed.photos)
            setError(null)
          })
          .catch(() => undefined)
      },
      query ? SEARCH_DELAY_MS : 0,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [workspaceId, query, orientation, colour])

  const saveAndPlace = async (photo: StockPhoto) => {
    if (viewOnly || savingId !== null) return
    setSavingId(photo.id)
    setError(null)
    try {
      const res = await fetch(brandPath(workspaceId, brandId, 'assets', 'from-stock'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: photo.id }),
      })
      const asset = AssetSummary.parse(await readJson(res))
      onAssetAdded()
      placeAsset(editor, workspaceId, brandId, asset)
    } catch (e: unknown) {
      setError(format(t.savePhotoFailed, { reason: e instanceof Error ? e.message : String(e) }))
    } finally {
      setSavingId(null)
    }
  }

  const filterActive = orientation !== 'any' || colour !== ''
  const [left, right] = photos ? splitColumns(photos, (p) => p.width / Math.max(1, p.height)) : [[], []]

  return (
    <div data-testid="free-photos-library" className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2 px-1 pb-2.5">
        <div className="flex items-center gap-1.5">
          <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full border border-line bg-bg px-3 focus-within:border-accent">
            <MagnifyingGlassIcon size={14} aria-hidden className="shrink-0 text-subtle" />
            <input
              name="stock-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={t.searchPhotos}
              placeholder={t.searchPhotos}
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

          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                aria-label={t.freePhotosFilters}
                className={cn(
                  'grid size-9 shrink-0 cursor-pointer place-items-center rounded-full border border-line bg-bg text-muted hover:border-line-strong hover:text-text',
                  filterActive && 'border-accent text-accent-text',
                )}
              >
                <SortListIcon size={15} aria-hidden />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="end"
                sideOffset={6}
                className="pop-in z-30 flex w-60 flex-col gap-3 rounded-2xl border border-line bg-bg p-3 text-text shadow-panel"
              >
                <div className="flex flex-col gap-1.5">
                  <span className="text-tiny font-medium text-muted">{t.orientation}</span>
                  <div className="flex gap-1">
                    {STOCK_ORIENTATIONS.map((o) => (
                      <button
                        key={o}
                        type="button"
                        aria-pressed={orientation === o}
                        onClick={() => setOrientation(o)}
                        className={cn(
                          'h-7 flex-1 cursor-pointer rounded-full px-2 text-tiny font-medium',
                          orientation === o ? 'bg-text text-bg' : 'bg-surface text-muted hover:text-text',
                        )}
                      >
                        {t.orientations[o]}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-tiny font-medium text-muted">{t.colour}</span>
                    {colour && (
                      <button
                        type="button"
                        onClick={() => setColour('')}
                        className="cursor-pointer text-micro text-accent-text hover:underline"
                      >
                        {t.anyColour}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {STOCK_COLOURS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={colour === c}
                        onClick={() => setColour(colour === c ? '' : c)}
                        className={cn(
                          'h-6 cursor-pointer rounded-full px-2 text-micro capitalize',
                          colour === c ? 'bg-text text-bg' : 'bg-surface text-muted hover:text-text',
                        )}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>

        <p className="text-micro text-muted">
          {brandName ? format(t.freePhotosHelper, { brand: brandName }) : t.freePhotosHelperPlain}
        </p>

        {error && (
          <p role="alert" className="text-tiny text-danger">
            {error}
          </p>
        )}
      </div>

      <div ref={overlayScroll} className="min-h-0 flex-1 overflow-y-auto px-1 pt-1 pb-4">
        {available === null && (
          <div className="grid grid-cols-2 gap-2">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="studio-shim aspect-[4/3] rounded-[0.625rem] bg-surface" />
            ))}
          </div>
        )}

        {available === false && <EmptyState art="pictures" tight {...t.freePhotosOff} />}

        {available === true && photos && photos.length === 0 && <NoMatch query={query.trim() || DEFAULT_SEED_QUERY} />}

        {available === true && photos && photos.length > 0 && (
          <div className="grid grid-cols-2 items-start gap-2">
            {[left, right].map((col, colIndex) => (
              <div key={colIndex} className="flex flex-col gap-2">
                {col.map((photo) => (
                  <StockPhotoTile
                    key={photo.id}
                    photo={photo}
                    saving={savingId === photo.id}
                    disabled={viewOnly || savingId !== null}
                    onPick={() => void saveAndPlace(photo)}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function StockPhotoTile({
  photo,
  saving,
  disabled,
  onPick,
}: {
  photo: StockPhoto
  saving: boolean
  disabled: boolean
  onPick: () => void
}) {
  const t = useMessages().editor.assetLibrary
  const aspectRatio = Math.min(1.85, Math.max(0.62, photo.width / Math.max(1, photo.height)))

  return (
    <div className="group relative w-full">
      <button
        type="button"
        disabled={disabled}
        aria-label={format(t.byPhotographer, { name: photo.photographer })}
        style={{ aspectRatio }}
        onClick={onPick}
        className={cn(
          'relative block w-full cursor-pointer overflow-hidden rounded-[0.625rem] border border-line bg-surface transition-[border-color,box-shadow] duration-[var(--chrome-fast)] hover:border-accent hover:ring-1 hover:ring-accent disabled:cursor-default',
          saving && 'border-accent opacity-70 ring-2 ring-accent',
        )}
      >
        <img src={photo.preview} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
        <span className="pointer-events-none absolute start-1.5 bottom-1.5 rounded-full bg-media-badge px-2 py-0.5 text-micro font-medium text-on-media">
          {saving ? t.savingPhoto : t.stockSource}
        </span>
      </button>

      <div className="absolute end-1.5 top-1.5 flex items-center gap-1 opacity-0 transition-opacity duration-[var(--chrome-fast)] group-hover:opacity-100 group-focus-within:opacity-100">
        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              aria-label={format(t.moreFor, { name: photo.photographer })}
              onClick={(e) => e.stopPropagation()}
              className="grid size-6 cursor-pointer place-items-center rounded-full bg-media-control text-media-control-ink shadow-sm hover:scale-105"
            >
              <DotsThreeIcon size={13} aria-hidden />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              sideOffset={6}
              className="pop-in z-30 flex w-52 flex-col gap-2 rounded-xl border border-line bg-bg p-3 text-text shadow-panel"
            >
              <p className="text-tiny text-text">{format(t.byPhotographer, { name: photo.photographer })}</p>
              <p className="font-mono text-micro text-muted">
                {format(t.dimensions, { w: photo.width, h: photo.height })}
              </p>
              <a
                href={photo.page}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-tiny font-medium text-accent-text hover:underline"
              >
                {t.viewOnSource}
                <ArrowUpRightIcon size={11} aria-hidden />
              </a>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        {!disabled && (
          <button
            type="button"
            aria-label={format(t.place, { name: photo.tags[0] || photo.photographer })}
            onClick={(e) => {
              e.stopPropagation()
              onPick()
            }}
            className="grid size-6 cursor-pointer place-items-center rounded-full bg-media-control text-media-control-ink shadow-sm hover:scale-105"
          >
            <PlusIcon size={13} aria-hidden />
          </button>
        )}
      </div>
    </div>
  )
}
