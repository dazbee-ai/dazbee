'use client'

// Filesystem folder cards (auto-folders, project folders, and user nested folders) for the Brand Assets page.
import { type DragEvent, useCallback, useState } from 'react'

import type { AssetFolderSummary } from '@dazbee/schema'

import { DotsThreeIcon, FolderIcon, PencilSimpleIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Menu, MenuDivider, MenuItem } from '@/components/ui/menu.tsx'
import { StudioArt } from '@/components/ui/studio-art.tsx'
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
  folder?: AssetFolderSummary
  badge?: string | undefined
  dropTarget?: FolderDropTarget | undefined
  onOpen: () => void
}

/** Formats "2 folders · 5 files", "5 files", "2 folders", or "Empty". */
export function useFolderMeta() {
  const locale = useLocale()
  const f = useMessages().editor.assetLibrary.folders
  return useCallback(
    (subfolderCount: number, assetCount: number): string => {
      if (subfolderCount === 0 && assetCount === 0) return f.empty
      if (subfolderCount > 0 && assetCount > 0) {
        return format(f.countJoin, {
          folders: counted(locale, f.folderCount, subfolderCount),
          files: counted(locale, f.fileCount, assetCount),
        })
      }
      if (subfolderCount > 0) return counted(locale, f.folderCount, subfolderCount)
      return counted(locale, f.fileCount, assetCount)
    },
    [locale, f],
  )
}

export function FolderCardsGrid({
  items,
  viewOnly,
  compact = false,
  onRename,
  onMove,
  onDelete,
  onDropAsset,
  onDropFolder,
}: {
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
        compact ? 'mb-2.5 grid-cols-1 gap-1.5' : 'grid-cols-[repeat(auto-fill,minmax(min(100%,13.5rem),1fr))] gap-3',
      )}
    >
      {items.map((item) => (
        <li key={item.key}>
          <FolderCard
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
  item,
  viewOnly,
  compact,
  onRename,
  onMove,
  onDelete,
  onDropAsset,
  onDropFolder,
}: {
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

  const art = { ai: 'bloom', drafts: 'pictures', project: 'parcel', 'projects-root': 'layers', user: 'folder' } as const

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
        'group relative isolate flex rounded-lg',
        compact ? 'items-center gap-2 p-2 hover:bg-hover' : 'mt-8 items-start gap-1 px-4 pe-3',
        (dragOver || menuOpen) && 'ring-2 ring-accent',
      )}
    >
      {!compact && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
          <svg
            className="absolute -top-8 h-14 w-full text-accent"
            viewBox="0 0 220 56"
            preserveAspectRatio="none"
            fill="currentColor"
          >
            <path d="M1 56V9Q1 0 10 0H74Q80 0 84 5L91 12Q94 15 99 15H210Q219 15 219 24V56Z" />
          </svg>
          <span className="absolute inset-x-3 -top-3 h-6 -rotate-2 rounded-md border border-line-strong bg-raised motion-safe:transition-transform motion-safe:group-hover:-translate-y-1" />
          <span className="absolute inset-x-2 -top-1.5 h-5 rounded-md border border-line-strong bg-card motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5" />
          <span className="absolute inset-0 rounded-lg border border-[color-mix(in_srgb,var(--accent)_42%,var(--card))] bg-[color-mix(in_srgb,var(--accent)_12%,var(--card))] group-hover:bg-[color-mix(in_srgb,var(--accent)_17%,var(--card))]" />
        </span>
      )}
      <button
        type="button"
        onClick={item.onOpen}
        className={cn(
          'flex min-w-0 flex-1 cursor-pointer rounded-lg text-start',
          compact
            ? 'items-center gap-2.5'
            : 'min-h-28 flex-col justify-between gap-3 py-3.5 before:absolute before:inset-x-0 before:-top-8 before:bottom-0',
          FOCUS_RING,
        )}
      >
        <StudioArt
          kind={compact ? 'folder' : art[item.kind]}
          className={cn('shrink-0', compact ? 'size-9' : 'size-11')}
        />
        <span className="flex w-full min-w-0 flex-col leading-tight">
          <span className="flex items-center gap-1.5">
            <span
              title={item.name}
              className={cn('truncate text-text', compact ? 'text-small font-medium' : 'text-body font-semibold')}
            >
              {item.name}
            </span>
            {item.badge && (
              <span className="shrink-0 rounded bg-card/60 px-1.5 py-0.5 font-mono text-micro text-muted">
                {item.badge}
              </span>
            )}
          </span>
          <span className={cn('mt-0.5 truncate text-muted', compact ? 'text-micro' : 'text-caption')}>{item.meta}</span>
        </span>
      </button>

      {!viewOnly && item.kind === 'user' && item.folder && (
        <div
          className={cn(
            'relative shrink-0 opacity-0 transition-opacity duration-[var(--chrome-fast)] group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100',
            !compact && 'mt-3',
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
