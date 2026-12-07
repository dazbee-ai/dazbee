'use client'

// The toolbar's Add picture panel (`mood-add-picture`): Upload, Brand library and Stock tabs, each
// putting a picture in the middle of the view. A drop or paste puts a picture on the board without it.
import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'

import { AssetSummary, type StockPhoto, StockResults } from '@dazbee/schema'

import type { PlacedAsset } from '@/components/board/board-actions.ts'
import { MagnifyingGlassIcon, UploadSimpleIcon, XIcon } from '@/components/ui/icons.tsx'
import { brandPath, readJson, workspacePath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { IMAGE_ACCEPT } from '@/lib/upload-asset.ts'

const StockAnswer = StockResults.extend({ available: z.boolean() })

type Tab = 'upload' | 'library' | 'stock'
const TABS: readonly Tab[] = ['upload', 'library', 'stock']

/** How long typing waits before it searches. */
const SEARCH_DELAY_MS = 220
/** What Stock shows before anything is typed. */
const STOCK_SEED = 'moodboard'

export function AddPicturePanel({
  workspaceId,
  brandId,
  onAdd,
  onUpload,
  onClose,
}: {
  workspaceId: string
  brandId: string
  /** Puts a brand asset on the board; the panel stays open for more. */
  onAdd: (asset: PlacedAsset) => void
  onUpload: (files: readonly File[]) => void
  onClose: () => void
}) {
  const p = useMessages().board.addPicture
  const [tab, setTab] = useState<Tab>('upload')
  const fileRef = useRef<HTMLInputElement>(null)
  return (
    <div
      role="dialog"
      aria-label={p.title}
      data-testid="add-picture-panel"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
      className="pop-in pointer-events-auto absolute inset-s-16 top-1/2 z-30 flex max-h-[min(36rem,calc(100%-2rem))] w-[26rem] max-w-[calc(100%-5rem)] -translate-y-1/2 flex-col rounded-[1.25rem] border border-line-strong bg-bg p-4 shadow-panel md:inset-s-20"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-label font-semibold text-text">{p.title}</h2>
        <button
          type="button"
          aria-label={p.close}
          onClick={onClose}
          className="grid size-7 cursor-pointer place-items-center rounded-full text-muted hover:bg-hover hover:text-text"
        >
          <XIcon size={14} aria-hidden />
        </button>
      </div>
      <div role="tablist" aria-label={p.title} className="mb-3 grid grid-cols-3 rounded-full bg-surface p-1">
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            data-testid={`add-picture-tab-${id}`}
            onClick={() => setTab(id)}
            className={cn(
              'h-8 cursor-pointer rounded-full text-small font-medium',
              tab === id ? 'bg-text text-bg' : 'text-muted hover:text-text',
            )}
          >
            {p.tabs[id]}
          </button>
        ))}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {tab === 'upload' && (
          <button
            type="button"
            data-testid="add-picture-upload"
            onClick={() => fileRef.current?.click()}
            className="flex h-56 cursor-pointer flex-col items-center justify-center gap-2 rounded-[1rem] border border-dashed border-line-strong text-small text-muted hover:border-accent hover:text-text"
          >
            <UploadSimpleIcon size={20} aria-hidden />
            <span className="font-semibold text-text">{p.choose}</span>
            <span>{p.uploadLine}</span>
          </button>
        )}
        {tab === 'library' && <LibraryTab workspaceId={workspaceId} brandId={brandId} onAdd={onAdd} />}
        {tab === 'stock' && <StockTab workspaceId={workspaceId} brandId={brandId} onAdd={onAdd} />}
      </div>
      <p className="mt-3 text-caption text-muted">{tab === 'stock' ? p.stockFoot : p.foot}</p>
      <input
        ref={fileRef}
        type="file"
        name="add-picture-files"
        accept={IMAGE_ACCEPT}
        multiple
        hidden
        onChange={(event) => {
          onUpload([...(event.target.files ?? [])])
          event.target.value = ''
        }}
      />
    </div>
  )
}

/** A grid of pictures to add, or a line when there are none. */
function PictureGrid<T>({
  items,
  empty,
  src,
  keyOf,
  busy,
  onPick,
}: {
  items: readonly T[] | null
  empty: string
  src: (item: T) => string
  keyOf: (item: T) => string
  busy: string | null
  onPick: (item: T) => void
}) {
  if (items === null) return <div className="h-56" />
  if (items.length === 0) return <p className="grid h-56 place-items-center text-small text-muted">{empty}</p>
  return (
    <div className="grid min-h-0 flex-1 grid-cols-3 gap-2 overflow-y-auto">
      {items.map((item) => (
        <button
          key={keyOf(item)}
          type="button"
          disabled={busy !== null}
          data-testid="add-picture-item"
          onClick={() => onPick(item)}
          className={cn(
            'aspect-square cursor-pointer overflow-hidden rounded-[0.625rem] border border-line bg-surface disabled:cursor-default',
            busy === keyOf(item) && 'opacity-50',
          )}
        >
          <img src={src(item)} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
        </button>
      ))}
    </div>
  )
}

/** The brand's pictures, newest first, searched by name. */
function LibraryTab({
  workspaceId,
  brandId,
  onAdd,
}: {
  workspaceId: string
  brandId: string
  onAdd: (asset: PlacedAsset) => void
}) {
  const p = useMessages().board.addPicture
  const [query, setQuery] = useState('')
  const [assets, setAssets] = useState<AssetSummary[] | null>(null)
  useEffect(() => {
    const ask = new AbortController()
    const q = query.trim()
    const timer = setTimeout(
      () => {
        fetch(`${brandPath(workspaceId, brandId, 'assets')}${q ? `?q=${encodeURIComponent(q)}` : ''}`, {
          signal: ask.signal,
        })
          .then(async (res) => {
            if (res.ok) setAssets(AssetSummary.array().parse(await res.json()))
          })
          .catch(() => undefined)
      },
      q ? SEARCH_DELAY_MS : 0,
    )
    return () => {
      clearTimeout(timer)
      ask.abort()
    }
  }, [workspaceId, brandId, query])
  return (
    <>
      <SearchField value={query} label={p.searchLibrary} onChange={setQuery} />
      <PictureGrid
        items={assets}
        empty={p.libraryEmpty}
        src={(asset) => brandPath(workspaceId, brandId, 'assets', asset.id, 'thumbnail')}
        keyOf={(asset) => asset.id}
        busy={null}
        onPick={onAdd}
      />
    </>
  )
}

/** Free photos from Pixabay: picking one saves it to the brand's pictures, then adds it. */
function StockTab({
  workspaceId,
  brandId,
  onAdd,
}: {
  workspaceId: string
  brandId: string
  onAdd: (asset: PlacedAsset) => void
}) {
  const p = useMessages().board.addPicture
  const [query, setQuery] = useState('')
  const [photos, setPhotos] = useState<StockPhoto[] | null>(null)
  const [available, setAvailable] = useState(true)
  const [saving, setSaving] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const ask = new AbortController()
    const timer = setTimeout(
      () => {
        const params = new URLSearchParams({ q: query.trim() || STOCK_SEED })
        fetch(`${workspacePath(workspaceId, 'stock', 'photos')}?${params}`, { signal: ask.signal })
          .then(async (res) => {
            if (!res.ok) return
            const answer = StockAnswer.parse(await res.json())
            setAvailable(answer.available)
            setPhotos(answer.photos)
          })
          .catch(() => undefined)
      },
      query ? SEARCH_DELAY_MS : 0,
    )
    return () => {
      clearTimeout(timer)
      ask.abort()
    }
  }, [workspaceId, query])
  const save = async (photo: StockPhoto) => {
    setSaving(String(photo.id))
    setFailed(false)
    try {
      const res = await fetch(brandPath(workspaceId, brandId, 'assets', 'from-stock'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: photo.id }),
      })
      onAdd(AssetSummary.parse(await readJson(res)))
    } catch {
      setFailed(true)
    } finally {
      setSaving(null)
    }
  }
  return (
    <>
      <SearchField value={query} label={p.searchStock} onChange={setQuery} />
      {failed && <p className="mb-2 text-caption text-danger">{p.stockFailed}</p>}
      <PictureGrid
        items={available ? photos : []}
        empty={available ? p.stockEmpty : p.stockOff}
        src={(photo) => photo.preview}
        keyOf={(photo) => String(photo.id)}
        busy={saving}
        onPick={(photo) => void save(photo)}
      />
    </>
  )
}

function SearchField({ value, label, onChange }: { value: string; label: string; onChange: (next: string) => void }) {
  return (
    <label className="mb-3 flex h-10 items-center gap-2 rounded-full border border-line bg-bg px-3 focus-within:border-accent">
      <MagnifyingGlassIcon size={14} aria-hidden className="shrink-0 text-muted" />
      <input
        name="add-picture-search"
        type="search"
        value={value}
        aria-label={label}
        placeholder={label}
        onChange={(event) => onChange(event.target.value)}
        className="h-full min-w-0 flex-1 bg-transparent text-small text-text outline-none placeholder:text-muted"
      />
    </label>
  )
}
