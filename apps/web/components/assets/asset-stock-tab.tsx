'use client'

// Unified Stock photos browser tab used across Design Editor, Board, and Replace/Fill pickers:
// Pixabay search with flat orientation & colour filters, clean grid/masonry, and click-to-save
// into the active Project, Draft, or Brand asset scope.
import * as Popover from '@radix-ui/react-popover'
import { useEffect, useState } from 'react'
import { z } from 'zod'

import { AssetSummary, STOCK_COLOURS, STOCK_ORIENTATIONS, type StockPhoto, StockResults } from '@dazbee/schema'

import { EmptyState, NoMatch } from '@/components/ui/empty-state.tsx'
import { ArrowUpRightIcon, MagnifyingGlassIcon, PlusIcon, SortListIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { brandPath, readJson, workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { splitColumns } from '@/lib/editor/asset-filter.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import type { AssetUploadOwner } from '@/lib/upload-asset.ts'

const StockProxyResponse = StockResults.extend({ available: z.boolean() })
type Orientation = (typeof STOCK_ORIENTATIONS)[number]
type Colour = (typeof STOCK_COLOURS)[number] | ''

const SEARCH_DELAY_MS = 220
const DEFAULT_SEED_QUERY = 'studio minimal'

const COLOUR_DOT: Record<Exclude<Colour, ''>, string> = {
  grayscale: 'linear-gradient(135deg, #1b1e1c 50%, #e5e5e5 50%)',
  transparent: 'repeating-conic-gradient(#d4d4d4 0 25%, #ffffff 0 50%) 50% / 8px 8px',
  red: '#ef4444',
  orange: '#f97316',
  yellow: '#facc15',
  green: '#22c55e',
  turquoise: '#14b8a6',
  blue: '#3b82f6',
  lilac: '#a855f7',
  pink: '#ec4899',
  white: '#ffffff',
  gray: '#9ca3af',
  black: '#18181b',
  brown: '#92400e',
}

export function AssetStockTab({
  workspaceId,
  brandId,
  owner,
  compact = false,
  viewOnly = false,
  onPick,
}: {
  workspaceId: string
  brandId: string
  owner: AssetUploadOwner
  compact?: boolean
  viewOnly?: boolean
  onPick: (asset: AssetSummary) => void
}) {
  const t = useMessages().editor.assetLibrary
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

  const pickPhoto = async (photo: StockPhoto) => {
    if (viewOnly || savingId !== null) return
    setSavingId(photo.id)
    setError(null)
    try {
      const res = await fetch(brandPath(workspaceId, brandId, 'assets', 'from-stock'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: photo.id,
          ...(owner.projectId ? { projectId: owner.projectId } : {}),
          ...(owner.designId ? { designId: owner.designId } : {}),
          ...(owner.boardId ? { boardId: owner.boardId } : {}),
        }),
      })
      const asset = AssetSummary.parse(await readJson(res))
      onPick(asset)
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
      <div className="flex shrink-0 flex-col gap-2 pb-2.5">
        <div className="flex items-center gap-1.5">
          <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-bg px-3 focus-within:border-accent">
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
                className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-md text-subtle hover:bg-hover hover:text-text"
              >
                <XIcon size={11} aria-hidden />
              </button>
            )}
          </label>

          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                aria-label={t.filtersAndSort}
                className={cn(
                  'grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-line bg-bg text-muted transition-colors hover:border-line-strong hover:text-text',
                  FOCUS_RING,
                  filterActive && 'border-transparent bg-accent-soft text-accent-text',
                )}
              >
                <SortListIcon size={15} aria-hidden />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="end"
                sideOffset={6}
                className="pop-in z-50 flex w-64 flex-col gap-3 rounded-xl border border-line-strong bg-bg p-3 text-text"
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
                          'h-7 flex-1 cursor-pointer rounded-md px-2 text-tiny font-medium transition-colors',
                          orientation === o
                            ? 'bg-accent-soft text-accent-text'
                            : 'bg-surface text-muted hover:text-text',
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
                        className="cursor-pointer text-micro font-medium text-accent-text hover:underline"
                      >
                        {t.anyColour}
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {STOCK_COLOURS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-label={c}
                        aria-pressed={colour === c}
                        title={c}
                        onClick={() => setColour((cur) => (cur === c ? '' : c))}
                        style={{ background: COLOUR_DOT[c] }}
                        className={cn(
                          'size-6 cursor-pointer rounded-md border border-line transition-transform hover:scale-105',
                          colour === c && 'border-accent ring-1 ring-accent',
                        )}
                      />
                    ))}
                  </div>
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </div>

        {error && (
          <p role="alert" className="text-caption text-danger">
            {error}
          </p>
        )}
      </div>

      <div ref={overlayScroll} className="min-h-0 flex-1 overflow-y-auto pt-1 pb-3">
        {available === false && <EmptyState art="pictures" tight {...t.freePhotosOff} />}
        {available !== false && photos?.length === 0 && <NoMatch query={query.trim()} />}

        {available !== false && photos && photos.length > 0 && compact && (
          <div className="grid grid-cols-3 gap-2">
            {photos.map((photo) => {
              const label = photo.tags.slice(0, 3).join(', ') || photo.photographer
              return (
                <button
                  key={photo.id}
                  type="button"
                  disabled={viewOnly || savingId !== null}
                  title={label}
                  onClick={() => void pickPhoto(photo)}
                  className={cn(
                    'group relative aspect-square w-full cursor-pointer overflow-hidden rounded-lg border border-line bg-surface transition-colors hover:border-accent disabled:opacity-50',
                    FOCUS_RING,
                  )}
                >
                  <img
                    src={photo.preview}
                    alt={label}
                    draggable={false}
                    loading="lazy"
                    className="size-full object-cover"
                  />
                  {savingId === photo.id && (
                    <span className="absolute inset-0 grid place-items-center bg-media-scrim/60 text-micro font-medium text-on-media">
                      {t.savingPhoto}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}

        {available !== false && photos && photos.length > 0 && !compact && (
          <div className="grid grid-cols-2 items-start gap-2">
            {[left, right].map((col, colIndex) => (
              <div key={colIndex} className="flex flex-col gap-2">
                {col.map((photo) => {
                  const ratio = Math.min(1.85, Math.max(0.62, photo.width / Math.max(1, photo.height)))
                  const label = photo.tags.slice(0, 3).join(', ') || photo.photographer
                  return (
                    <div key={photo.id} className="group relative w-full">
                      <button
                        type="button"
                        disabled={viewOnly || savingId !== null}
                        title={label}
                        style={{ aspectRatio: ratio }}
                        onClick={() => void pickPhoto(photo)}
                        className={cn(
                          'relative block w-full cursor-pointer overflow-hidden rounded-lg border border-line bg-surface transition-colors hover:border-accent disabled:opacity-50',
                          FOCUS_RING,
                        )}
                      >
                        <img
                          src={photo.preview}
                          alt={label}
                          draggable={false}
                          loading="lazy"
                          className="size-full object-cover"
                        />
                        {savingId === photo.id && (
                          <span className="absolute inset-0 grid place-items-center bg-media-scrim/60 text-caption font-medium text-on-media">
                            {t.savingPhoto}
                          </span>
                        )}
                        <span
                          aria-hidden
                          className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-media-scrim via-media-scrim/55 to-transparent px-2 pt-5 pb-1.5 text-micro text-on-media opacity-0 transition-opacity group-hover:opacity-100"
                        >
                          <span className="truncate">{photo.photographer}</span>
                        </span>
                      </button>
                      <div className="absolute end-1.5 top-1.5 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                        <a
                          href={photo.page}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={photo.photographer}
                          onClick={(e) => e.stopPropagation()}
                          className="grid size-6 place-items-center rounded-full bg-media-control text-media-control-ink hover:scale-105"
                        >
                          <ArrowUpRightIcon size={12} aria-hidden />
                        </a>
                        {!viewOnly && (
                          <button
                            type="button"
                            aria-label={format(t.place, { name: label })}
                            disabled={savingId !== null}
                            onClick={(e) => {
                              e.stopPropagation()
                              void pickPhoto(photo)
                            }}
                            className="grid size-6 cursor-pointer place-items-center rounded-full bg-media-control text-media-control-ink hover:scale-105"
                          >
                            <PlusIcon size={13} aria-hidden />
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
