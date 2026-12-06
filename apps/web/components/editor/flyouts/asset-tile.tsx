'use client'

// One masonry tile in the Assets panel's Images tab: natural aspect ratio (clamped for balance),
// checkerboard ground for cut-outs and vectors, hover cobalt ring, bottom scrim with name and
// dimensions, and floating top-end ⋯ (details) and + (quick place) controls.
import { type AssetSummary, isVectorAsset } from '@dazbee/schema'

import { carryAsset } from '@/components/editor/asset-drag.ts'
import { DotsThreeIcon, PlusIcon } from '@/components/ui/icons.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { isCutoutAsset } from '@/lib/editor/asset-filter.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export function AssetTile({
  asset,
  workspaceId,
  brandId,
  armed,
  editing,
  viewOnly,
  onPointerDown,
  onPick,
  onQuickPlace,
  onEdit,
}: {
  asset: AssetSummary
  workspaceId: string
  brandId: string
  armed: boolean
  editing: boolean
  viewOnly: boolean
  onPointerDown: (pointerType: string) => void
  onPick: (detail: number) => void
  onQuickPlace: () => void
  onEdit: (anchor: HTMLElement) => void
}) {
  const t = useMessages().editor.assetLibrary
  const name = asset.name || t.untitled
  const cutout = isCutoutAsset(asset)
  const rawRatio = asset.width > 0 && asset.height > 0 ? asset.width / asset.height : 1
  const aspectRatio = Math.min(1.85, Math.max(0.62, rawRatio))
  const dims = asset.width > 0 && asset.height > 0 ? format(t.dimensions, { w: asset.width, h: asset.height }) : null

  const image = (
    <img
      src={brandPath(workspaceId, brandId, 'assets', asset.id, 'thumbnail')}
      alt=""
      width={asset.width}
      height={asset.height}
      draggable={false}
      loading="lazy"
      className={cn('size-full', cutout ? 'object-contain p-2' : 'object-cover')}
    />
  )

  if (viewOnly) {
    return (
      <div
        data-asset={asset.id}
        style={{ aspectRatio }}
        title={name}
        className={cn(
          'relative w-full overflow-hidden rounded-[0.625rem] border border-line',
          cutout ? 'checker' : 'bg-surface',
        )}
      >
        {image}
      </div>
    )
  }

  return (
    <div data-asset={asset.id} className="group relative w-full">
      <button
        type="button"
        draggable
        aria-label={format(t.place, { name })}
        aria-pressed={armed}
        title={isVectorAsset(asset) ? t.placeHint : t.armHint}
        style={{ aspectRatio }}
        onPointerDown={(e) => onPointerDown(e.pointerType)}
        onClick={(e) => onPick(e.detail)}
        onDragStart={(e) => {
          carryAsset(e, asset)
          e.dataTransfer.effectAllowed = 'copy'
        }}
        className={cn(
          'relative block w-full cursor-grab overflow-hidden rounded-[0.625rem] border border-line transition-[border-color,box-shadow] duration-[var(--chrome-fast)] active:cursor-grabbing',
          cutout ? 'checker' : 'bg-surface',
          'group-hover:border-accent group-hover:ring-1 group-hover:ring-accent',
          (editing || armed) && 'border-accent ring-2 ring-accent',
        )}
      >
        {image}
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-start bg-gradient-to-t from-media-scrim via-media-scrim/60 to-transparent px-2 pt-5 pb-1.5 text-start text-on-media opacity-0 transition-opacity duration-[var(--chrome-fast)] group-hover:opacity-100 group-focus-within:opacity-100',
            (editing || armed) && 'opacity-100',
          )}
        >
          <span className="w-full truncate text-caption font-medium leading-tight">{name}</span>
          {dims && <span className="font-mono text-micro opacity-85">{dims}</span>}
        </span>
      </button>

      <div
        className={cn(
          'absolute end-1.5 top-1.5 flex items-center gap-1 opacity-0 transition-opacity duration-[var(--chrome-fast)] group-hover:opacity-100 group-focus-within:opacity-100',
          editing && 'opacity-100',
        )}
      >
        <button
          type="button"
          aria-label={format(t.moreFor, { name })}
          aria-pressed={editing}
          onClick={(e) => {
            e.stopPropagation()
            onEdit(e.currentTarget)
          }}
          className="grid size-6 cursor-pointer place-items-center rounded-full bg-media-control text-media-control-ink shadow-sm hover:scale-105"
        >
          <DotsThreeIcon size={13} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={format(t.place, { name })}
          onClick={(e) => {
            e.stopPropagation()
            onQuickPlace()
          }}
          className="grid size-6 cursor-pointer place-items-center rounded-full bg-media-control text-media-control-ink shadow-sm hover:scale-105"
        >
          <PlusIcon size={13} aria-hidden />
        </button>
      </div>
    </div>
  )
}
