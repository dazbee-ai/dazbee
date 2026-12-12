'use client'

// Filesystem folder cards (auto-folders, project folders, and user nested folders) for the Brand Assets page.
import { type DragEvent, type ReactNode, useState } from 'react'

import type { AssetFolderSummary } from '@dazbee/schema'

import {
  DotsThreeIcon,
  FilesIcon,
  FolderIcon,
  PencilSimpleIcon,
  SparksIcon,
  TrashIcon,
} from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Menu, MenuDivider, MenuItem } from '@/components/ui/menu.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'

import { ASSET_DRAG_MIME, FOLDER_DRAG_MIME, isInternalAssetDrag } from './asset-folder-api.ts'
import type { FolderDropTarget } from './asset-folders-model.ts'

export interface FolderCardItem {
  key: string
  kind: 'user' | 'project' | 'projects-root' | 'ai' | 'drafts'
  name: string
  meta: string
  previewAssetIds: readonly string[]
  folder?: AssetFolderSummary
  badge?: string | undefined
  dropTarget?: FolderDropTarget | undefined
  onOpen: () => void
}

export function FolderCardsGrid({
  workspaceId,
  brandId,
  items,
  viewOnly,
  compact = false,
  onRename,
  onMove,
  onDelete,
  onDropAsset,
  onDropFolder,
}: {
  workspaceId: string
  brandId: string
  items: readonly FolderCardItem[]
  viewOnly: boolean
  compact?: boolean
  onRename: (folder: AssetFolderSummary) => void
  onMove: (folder: AssetFolderSummary) => void
  onDelete: (folder: AssetFolderSummary) => void
  onDropAsset: (assetId: string, target: FolderDropTarget) => void
  onDropFolder: (folderId: string, target: FolderDropTarget) => void
}) {
  if (items.length === 0) return null
  return (
    <ul
      className={cn(
        'grid',
        compact ? 'mb-2.5 grid-cols-1 gap-1.5' : 'grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5',
      )}
    >
      {items.map((item) => (
        <li key={item.key}>
          <FolderCard
            workspaceId={workspaceId}
            brandId={brandId}
            item={item}
            viewOnly={viewOnly}
            compact={compact}
            onRename={onRename}
            onMove={onMove}
            onDelete={onDelete}
            onDropAsset={onDropAsset}
            onDropFolder={onDropFolder}
          />
        </li>
      ))}
    </ul>
  )
}

function FolderCard({
  workspaceId,
  brandId,
  item,
  viewOnly,
  compact,
  onRename,
  onMove,
  onDelete,
  onDropAsset,
  onDropFolder,
}: {
  workspaceId: string
  brandId: string
  item: FolderCardItem
  viewOnly: boolean
  compact: boolean
  onRename: (folder: AssetFolderSummary) => void
  onMove: (folder: AssetFolderSummary) => void
  onDelete: (folder: AssetFolderSummary) => void
  onDropAsset: (assetId: string, target: FolderDropTarget) => void
  onDropFolder: (folderId: string, target: FolderDropTarget) => void
}) {
  const f = useMessages().editor.assetLibrary.folders
  const [menuOpen, setMenuOpen] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  const icon =
    item.kind === 'ai' ? (
      <SparksIcon aria-hidden className="size-4.5 text-accent-text" />
    ) : item.kind === 'drafts' ? (
      <FilesIcon aria-hidden className="size-4.5 text-muted" />
    ) : (
      <FolderIcon aria-hidden className={cn('size-4.5', item.kind === 'user' ? 'text-text' : 'text-accent-text')} />
    )

  const canDrop = !viewOnly && Boolean(item.dropTarget)
  const handleDragOver = (e: DragEvent) => {
    if (!canDrop || !isInternalAssetDrag([...e.dataTransfer.types])) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    setDragOver(true)
  }
  const handleDrop = (e: DragEvent) => {
    setDragOver(false)
    if (!canDrop || !item.dropTarget) return
    const assetId = e.dataTransfer.getData(ASSET_DRAG_MIME)
    const folderId = e.dataTransfer.getData(FOLDER_DRAG_MIME)
    if (!assetId && !folderId) return
    e.preventDefault()
    e.stopPropagation()
    if (assetId) onDropAsset(assetId, item.dropTarget)
    else if (folderId && folderId !== item.folder?.id) onDropFolder(folderId, item.dropTarget)
  }

  return (
    <div
      data-folder-card={item.key}
      draggable={!viewOnly && item.kind === 'user' && Boolean(item.folder)}
      onDragStart={(e) => {
        if (!item.folder) return
        e.dataTransfer.setData(FOLDER_DRAG_MIME, item.folder.id)
        e.dataTransfer.effectAllowed = 'move'
      }}
      onDragOver={handleDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false)
      }}
      onDrop={handleDrop}
      className={cn(
        'group relative flex items-center rounded-xl border border-line bg-card/75 transition-[border-color,background-color] duration-[var(--chrome-fast)] hover:border-line-strong hover:bg-card',
        compact ? 'gap-2 p-2' : 'gap-3 p-2.5',
        dragOver && 'border-accent bg-accent-soft/35 ring-1 ring-accent',
        menuOpen && 'border-accent',
      )}
    >
      <button
        type="button"
        onClick={item.onOpen}
        className={cn(
          'flex min-w-0 flex-1 cursor-pointer items-center rounded-lg text-start',
          compact ? 'gap-2.5' : 'gap-3',
          FOCUS_RING,
        )}
      >
        <FolderThumb
          workspaceId={workspaceId}
          brandId={brandId}
          previewAssetIds={item.previewAssetIds}
          fallbackIcon={icon}
          compact={compact}
        />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="flex items-center gap-1.5">
            <span title={item.name} className="truncate text-small font-medium text-text">
              {item.name}
            </span>
            {item.badge && (
              <span className="shrink-0 rounded bg-surface px-1.5 py-0.5 font-mono text-[0.625rem] text-muted">
                {item.badge}
              </span>
            )}
          </span>
          <span className="mt-0.5 truncate text-micro text-muted">{item.meta}</span>
        </span>
      </button>

      {!viewOnly && item.kind === 'user' && item.folder && (
        <div
          className={cn(
            'shrink-0 opacity-0 transition-opacity duration-[var(--chrome-fast)] group-hover:opacity-100 group-focus-within:opacity-100',
            menuOpen && 'opacity-100',
          )}
        >
          <Menu
            open={menuOpen}
            onOpenChange={setMenuOpen}
            label={format(f.folderActions, { name: item.name })}
            place={{ side: 'bottom', align: 'end', sideOffset: 4 }}
            trigger={
              <button
                type="button"
                aria-label={format(f.folderActions, { name: item.name })}
                onClick={(e) => e.stopPropagation()}
                className={cn(
                  'grid size-7 cursor-pointer place-items-center rounded-lg text-muted hover:bg-hover hover:text-text',
                  FOCUS_RING,
                )}
              >
                <DotsThreeIcon size={15} aria-hidden />
              </button>
            }
          >
            <MenuItem label={f.rename} onSelect={() => item.folder && onRename(item.folder)}>
              <span className="flex items-center gap-2">
                <PencilSimpleIcon aria-hidden className="size-3.5" />
                {f.rename}
              </span>
            </MenuItem>
            <MenuItem label={f.moveTo} onSelect={() => item.folder && onMove(item.folder)}>
              <span className="flex items-center gap-2">
                <FolderIcon aria-hidden className="size-3.5" />
                {f.moveTo}
              </span>
            </MenuItem>
            <MenuDivider />
            <MenuItem label={f.delete} danger onSelect={() => item.folder && onDelete(item.folder)}>
              <span className="flex items-center gap-2">
                <TrashIcon aria-hidden className="size-3.5" />
                {f.delete}
              </span>
            </MenuItem>
          </Menu>
        </div>
      )}
    </div>
  )
}

function FolderThumb({
  workspaceId,
  brandId,
  previewAssetIds,
  fallbackIcon,
  compact,
}: {
  workspaceId: string
  brandId: string
  previewAssetIds: readonly string[]
  fallbackIcon: ReactNode
  compact: boolean
}) {
  const sizeClass = compact ? 'size-9' : 'size-11'
  if (previewAssetIds.length === 0) {
    return <span className={cn('grid shrink-0 place-items-center rounded-lg bg-surface', sizeClass)}>{fallbackIcon}</span>
  }
  const picks = previewAssetIds.slice(0, 4)
  if (picks.length === 1) {
    return (
      <span className={cn('shrink-0 overflow-hidden rounded-lg bg-surface', sizeClass)}>
        <img
          src={brandPath(workspaceId, brandId, 'assets', picks[0] ?? '', 'thumbnail')}
          alt=""
          loading="lazy"
          draggable={false}
          className="size-full object-cover"
        />
      </span>
    )
  }
  return (
    <span className={cn('grid shrink-0 grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-lg bg-surface p-0.5', sizeClass)}>
      {picks.map((id) => (
        <img
          key={id}
          src={brandPath(workspaceId, brandId, 'assets', id, 'thumbnail')}
          alt=""
          loading="lazy"
          draggable={false}
          className="size-full rounded-[0.1875rem] object-cover"
        />
      ))}
    </span>
  )
}

/** Formats "2 folders · 5 files", "5 files", "2 folders", or "Empty". */
export function useFolderMeta() {
  const locale = useLocale()
  const f = useMessages().editor.assetLibrary.folders
  return (subfolderCount: number, assetCount: number): string => {
    if (subfolderCount === 0 && assetCount === 0) return f.empty
    if (subfolderCount > 0 && assetCount > 0) {
      return format(f.countJoin, {
        folders: counted(locale, f.folderCount, subfolderCount),
        files: counted(locale, f.fileCount, assetCount),
      })
    }
    if (subfolderCount > 0) return counted(locale, f.folderCount, subfolderCount)
    return counted(locale, f.fileCount, assetCount)
  }
}
