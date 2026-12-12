'use client'

// Filesystem breadcrumbs (with drag-and-drop targets) shared by the Brand Assets page and Editor/Board panels.
import { type DragEvent, Fragment, useState } from 'react'

import type { AssetFolderTree } from '@dazbee/schema'

import { CaretRightIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { ASSET_DRAG_MIME, FOLDER_DRAG_MIME, isInternalAssetDrag } from './asset-folder-api.ts'
import { type AssetLocation, breadcrumbsOf, type FolderDropTarget } from './asset-folders-model.ts'

export function AssetBreadcrumbs({
  tree,
  location,
  viewOnly,
  compact = false,
  onNavigate,
  onDropAsset,
  onDropFolder,
}: {
  tree: AssetFolderTree
  location: AssetLocation
  viewOnly: boolean
  compact?: boolean
  onNavigate: (loc: AssetLocation) => void
  onDropAsset: (assetId: string, target: FolderDropTarget) => void
  onDropFolder: (folderId: string, target: FolderDropTarget) => void
}) {
  const t = useMessages().editor.assetLibrary
  const f = t.folders
  const segments = breadcrumbsOf(tree, location, {
    root: f.brandRoot,
    projects: f.projectsAuto,
    ai: t.madeWithAi,
    drafts: f.draftsAuto,
  })
  if (segments.length <= 1) return null

  return (
    <nav
      aria-label={f.location}
      className={cn(
        'flex flex-wrap items-center gap-0.5 text-muted',
        compact ? 'text-micro' : 'mb-1.5 gap-1 text-ctl-sm',
      )}
    >
      {segments.map((seg, idx) => {
        const last = idx === segments.length - 1
        return (
          <Fragment key={seg.key}>
            {idx > 0 && <CaretRightIcon aria-hidden className="size-3 shrink-0 opacity-60 rtl:-scale-x-100" />}
            {last ? (
              <span aria-current="page" className="truncate font-medium text-text">
                {seg.label}
              </span>
            ) : (
              <BreadcrumbLink
                label={seg.label}
                dropTarget={!viewOnly ? seg.dropTarget : undefined}
                onClick={() => onNavigate(seg.location)}
                onDropAsset={onDropAsset}
                onDropFolder={onDropFolder}
              />
            )}
          </Fragment>
        )
      })}
    </nav>
  )
}

function BreadcrumbLink({
  label,
  dropTarget,
  onClick,
  onDropAsset,
  onDropFolder,
}: {
  label: string
  dropTarget?: FolderDropTarget | undefined
  onClick: () => void
  onDropAsset: (assetId: string, target: FolderDropTarget) => void
  onDropFolder: (folderId: string, target: FolderDropTarget) => void
}) {
  const [over, setOver] = useState(false)
  const onDragOver = (e: DragEvent) => {
    if (!dropTarget || !isInternalAssetDrag([...e.dataTransfer.types])) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    setOver(true)
  }
  const onDrop = (e: DragEvent) => {
    setOver(false)
    if (!dropTarget) return
    const assetId = e.dataTransfer.getData(ASSET_DRAG_MIME)
    const folderId = e.dataTransfer.getData(FOLDER_DRAG_MIME)
    if (!assetId && !folderId) return
    e.preventDefault()
    e.stopPropagation()
    if (assetId) onDropAsset(assetId, dropTarget)
    else if (folderId) onDropFolder(folderId, dropTarget)
  }

  return (
    <button
      type="button"
      onClick={onClick}
      onDragOver={onDragOver}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn(
        'cursor-pointer rounded-md px-1.5 py-0.5 transition-colors hover:bg-hover hover:text-text',
        over && 'bg-accent-soft text-accent-text ring-1 ring-accent',
        FOCUS_RING,
      )}
    >
      {label}
    </button>
  )
}
