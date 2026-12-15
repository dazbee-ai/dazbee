'use client'

// One thumbnail card inside AssetBrowser: supports panel drag-to-place, click-to-pick, quick "+"
// placement, and the flat AssetDetailsPopover with rename, 1-click Save to Brand, and delete.
import { useRef } from 'react'

import { type AssetFolderTree, type AssetSummary, isAudioAsset, isVideoAsset } from '@dazbee/schema'

import { carryAsset } from '@/components/editor/asset-drag.ts'
import { MediaVideoIcon, MusicNoteIcon, PlusIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { isCutoutAsset } from '@/lib/editor/asset-filter.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { AssetDetailsPopover } from './asset-details-popover.tsx'
import { ASSET_DRAG_MIME } from './asset-folder-api.ts'
import type { FolderDropTarget } from './asset-folders-model.ts'

export function AssetBrowserTile({
  asset,
  workspaceId,
  brandId,
  folderTree,
  pathLabel,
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
  onMoved,
  onDeleted,
  onMenuOpenChange,
}: {
  asset: AssetSummary
  workspaceId: string
  brandId: string
  folderTree?: AssetFolderTree | undefined
  /** Optional location path shown beneath the tile on global search hits. */
  pathLabel?: string | undefined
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
  onMoved?: (updated: AssetSummary, target: FolderDropTarget) => void
  onDeleted: () => void
  onMenuOpenChange: (open: boolean) => void
}) {
  const t = useMessages().editor.assetLibrary
  const pressedWith = useRef<string>('mouse')

  const name = asset.name || t.untitled
  const isVideo = isVideoAsset(asset)
  const isAudio = isAudioAsset(asset)
  const cutout = !isVideo && !isAudio && isCutoutAsset(asset)
  const ratio = square
    ? 1
    : isAudio
      ? 1.5
      : asset.width > 0 && asset.height > 0
        ? Math.min(1.85, Math.max(0.62, asset.width / Math.max(1, asset.height)))
        : 16 / 9
  const durationLabel = asset.durationMs && asset.durationMs > 0 ? `${(asset.durationMs / 1000).toFixed(1)}s` : null
  const dims =
    durationLabel ??
    (asset.width > 0 && asset.height > 0 ? format(t.dimensions, { w: asset.width, h: asset.height }) : null)
  const interactive = Boolean(onPick) && !viewOnly
  const thumbUrl =
    isVideo && asset.posterAssetId
      ? brandPath(workspaceId, brandId, 'assets', asset.posterAssetId, 'thumbnail')
      : brandPath(workspaceId, brandId, 'assets', asset.id, 'thumbnail')
  const videoUrl = isVideo ? `${brandPath(workspaceId, brandId, 'assets', asset.id)}#t=0.05` : null

  const mediaPreview = isAudio ? (
    <div className="flex size-full flex-col items-center justify-center gap-1 bg-clip-audio-bg px-2 text-clip-audio-fg">
      <MusicNoteIcon size={20} aria-hidden />
      <span className="w-full truncate text-center text-tiny font-medium">{name}</span>
      {durationLabel && <span className="font-mono text-micro opacity-80 tabular-nums">{durationLabel}</span>}
    </div>
  ) : isVideo && !asset.posterAssetId && videoUrl ? (
    <video
      src={videoUrl}
      muted
      playsInline
      preload="metadata"
      aria-hidden
      className="pointer-events-none size-full object-cover"
    />
  ) : (
    <img
      src={thumbUrl}
      alt=""
      width={asset.width || 320}
      height={asset.height || 180}
      draggable={false}
      loading="lazy"
      className={cn('size-full', cutout ? 'object-contain p-2' : 'object-cover')}
    />
  )

  const videoBadge = isVideo && (
    <span className="pointer-events-none absolute start-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-media-badge px-1.5 py-0.5 font-mono text-micro font-medium text-on-media tabular-nums">
      <MediaVideoIcon size={11} aria-hidden />
      {durationLabel}
    </span>
  )

  return (
    <div
      data-asset={asset.id}
      className="group relative w-full [content-visibility:auto] [contain-intrinsic-size:auto_180px]"
    >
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
            if (!viewOnly) {
              e.dataTransfer.setData(ASSET_DRAG_MIME, asset.id)
              e.dataTransfer.effectAllowed = 'copyMove'
            } else {
              e.dataTransfer.effectAllowed = 'copy'
            }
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
          {mediaPreview}
          {videoBadge}
          {!isAudio && (
            <TileOverlay
              name={name}
              dims={mode === 'picker' ? null : (pathLabel ?? dims)}
              visible={menuOpen || isArmed || Boolean(pathLabel)}
            />
          )}
        </button>
      ) : (
        <div
          draggable={mode === 'page' && !viewOnly}
          onDragStart={(e) => {
            if (mode !== 'page' || viewOnly) return
            e.dataTransfer.setData(ASSET_DRAG_MIME, asset.id)
            e.dataTransfer.effectAllowed = 'move'
          }}
          style={{ aspectRatio: ratio }}
          title={name}
          className={cn(
            'relative block w-full overflow-hidden rounded-lg border border-line',
            mode === 'page' && !viewOnly && 'cursor-grab active:cursor-grabbing',
            cutout ? 'checker' : 'bg-surface',
            menuOpen && 'border-accent ring-1 ring-accent',
          )}
        >
          {mediaPreview}
          {videoBadge}
          {!isAudio && <TileOverlay name={name} dims={pathLabel ?? dims} visible={menuOpen || Boolean(pathLabel)} />}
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
            folderTree={folderTree}
            openDesignId={openDesignId}
            usedHere={usedHere}
            onSaved={onSaved}
            onPromoted={onPromoted}
            onMoved={onMoved}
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
