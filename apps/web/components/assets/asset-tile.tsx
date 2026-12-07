'use client'

// One thumbnail card inside AssetBrowser: supports panel drag-to-place, click-to-pick, quick "+"
// placement, and the flat AssetDetailsPopover with rename, 1-click Save to Brand, and delete.
import { useRef } from 'react'

import type { AssetSummary } from '@dazbee/schema'

import { carryAsset } from '@/components/editor/asset-drag.ts'
import { PlusIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { isCutoutAsset } from '@/lib/editor/asset-filter.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { AssetDetailsPopover } from './asset-details-popover.tsx'

export function AssetBrowserTile({
  asset,
  workspaceId,
  brandId,
  mode,
  square,
  viewOnly,
  isArmed,
  menuOpen,
  usedHere,
  openDesignId,
  onPick,
  onQuickPlace,
  onSaved,
  onPromoted,
  onDeleted,
  onMenuOpenChange,
}: {
  asset: AssetSummary
  workspaceId: string
  brandId: string
  mode: 'page' | 'panel' | 'picker'
  square: boolean
  viewOnly: boolean
  isArmed: boolean
  menuOpen: boolean
  usedHere: boolean
  openDesignId?: string | undefined
  onPick?: ((asset: AssetSummary, detail: number, pointerType: string) => void) | undefined
  onQuickPlace?: ((asset: AssetSummary) => void) | undefined
  onSaved: (updated: AssetSummary) => void
  onPromoted: () => void
  onDeleted: () => void
  onMenuOpenChange: (open: boolean) => void
}) {
  const t = useMessages().editor.assetLibrary
  const pressedWith = useRef<string>('mouse')

  const name = asset.name || t.untitled
  const cutout = isCutoutAsset(asset)
  const ratio = square ? 1 : Math.min(1.85, Math.max(0.62, asset.width / Math.max(1, asset.height)))
  const dims = asset.width > 0 && asset.height > 0 ? format(t.dimensions, { w: asset.width, h: asset.height }) : null
  const interactive = Boolean(onPick) && !viewOnly
  const thumbUrl = brandPath(workspaceId, brandId, 'assets', asset.id, 'thumbnail')

  return (
    <div data-asset={asset.id} className="group relative w-full">
      {interactive ? (
        <button
          type="button"
          draggable={mode === 'panel'}
          aria-label={format(t.place, { name })}
          aria-pressed={isArmed || undefined}
          title={name}
          style={{ aspectRatio: ratio }}
          onPointerDown={(e) => {
            pressedWith.current = e.pointerType
          }}
          onClick={(e) => onPick?.(asset, e.detail, pressedWith.current)}
          onDragStart={(e) => {
            if (mode !== 'panel') return
            carryAsset(e, asset)
            e.dataTransfer.effectAllowed = 'copy'
          }}
          className={cn(
            'relative block w-full overflow-hidden rounded-lg border border-line transition-colors duration-[var(--chrome-fast)]',
            mode === 'panel' ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
            cutout ? 'checker' : 'bg-surface',
            'group-hover:border-accent',
            (menuOpen || isArmed) && 'border-accent ring-1 ring-accent',
            FOCUS_RING,
          )}
        >
          <img
            src={thumbUrl}
            alt=""
            width={asset.width}
            height={asset.height}
            draggable={false}
            loading="lazy"
            className={cn('size-full', cutout ? 'object-contain p-2' : 'object-cover')}
          />
          <TileOverlay name={name} dims={mode === 'picker' ? null : dims} visible={menuOpen || isArmed} />
        </button>
      ) : (
        <div
          style={{ aspectRatio: ratio }}
          title={name}
          className={cn(
            'relative block w-full overflow-hidden rounded-lg border border-line',
            cutout ? 'checker' : 'bg-surface',
            menuOpen && 'border-accent ring-1 ring-accent',
          )}
        >
          <img
            src={thumbUrl}
            alt=""
            width={asset.width}
            height={asset.height}
            draggable={false}
            loading="lazy"
            className={cn('size-full', cutout ? 'object-contain p-2' : 'object-cover')}
          />
          <TileOverlay name={name} dims={dims} visible={menuOpen} />
        </div>
      )}

      {!viewOnly && (
        <div
          className={cn(
            'absolute end-1.5 top-1.5 flex items-center gap-1 opacity-0 transition-opacity duration-[var(--chrome-fast)] group-hover:opacity-100 group-focus-within:opacity-100',
            menuOpen && 'opacity-100',
          )}
        >
          <AssetDetailsPopover
            asset={asset}
            workspaceId={workspaceId}
            brandId={brandId}
            openDesignId={openDesignId}
            usedHere={usedHere}
            onSaved={onSaved}
            onPromoted={onPromoted}
            onDeleted={onDeleted}
            onOpenChange={onMenuOpenChange}
          />
          {onQuickPlace && (
            <button
              type="button"
              aria-label={format(t.place, { name })}
              onClick={(e) => {
                e.stopPropagation()
                onQuickPlace(asset)
              }}
              className={cn(
                'grid size-6 cursor-pointer place-items-center rounded-full bg-media-control text-media-control-ink transition-transform hover:scale-105',
                FOCUS_RING,
              )}
            >
              <PlusIcon size={13} aria-hidden />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function TileOverlay({ name, dims, visible }: { name: string; dims: string | null; visible: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-start bg-gradient-to-t from-media-scrim via-media-scrim/60 to-transparent px-2 pt-5 pb-1.5 text-start text-on-media opacity-0 transition-opacity duration-[var(--chrome-fast)] group-hover:opacity-100 group-focus-within:opacity-100',
        visible && 'opacity-100',
      )}
    >
      <span className="w-full truncate text-caption leading-tight font-medium">{name}</span>
      {dims && <span className="font-mono text-micro opacity-85">{dims}</span>}
    </span>
  )
}
