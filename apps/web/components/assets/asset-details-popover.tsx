'use client'

// Unified asset details popover: preview, editable name, tags, live "Used in …" list, 1-click
// "Save to Brand" promotion (for Project or Draft assets), and safe Delete. Works on Brand page,
// Project page, Board panel, Design Editor flyout, and compact pickers.
import * as Popover from '@radix-ui/react-popover'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'

import {
  type AssetFolderTree,
  AssetInUse,
  AssetSummary,
  AssetUse,
  isAudioAsset,
  isVideoAsset,
  type UpdateAsset,
} from '@dazbee/schema'

import {
  ArrowUpRightIcon,
  DotsThreeIcon,
  FolderIcon,
  MusicNoteIcon,
  PlusIcon,
  TrashIcon,
  XIcon,
} from '@/components/ui/icons.tsx'
import { DANGER_SOLID, FOCUS_RING } from '@/components/ui/looks.ts'
import { brandPath, readJson, RouteError } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { isCutoutAsset } from '@/lib/editor/asset-filter.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { canPromoteToBrand } from './asset-context.ts'
import { moveAssetToTarget } from './asset-folder-api.ts'
import { flattenedFolderTargets, type FolderDropTarget } from './asset-folders-model.ts'

async function save(workspaceId: string, brandId: string, id: string, update: UpdateAsset): Promise<AssetSummary> {
  const response = await fetch(brandPath(workspaceId, brandId, 'assets', id), {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(update),
  })
  return AssetSummary.parse(await readJson(response))
}

async function usesOf(workspaceId: string, brandId: string, id: string): Promise<AssetUse[]> {
  const response = await fetch(brandPath(workspaceId, brandId, 'assets', id, 'uses'))
  return AssetUse.array().parse(await readJson(response))
}

async function remove(workspaceId: string, brandId: string, id: string): Promise<AssetUse[] | null> {
  const response = await fetch(brandPath(workspaceId, brandId, 'assets', id), { method: 'DELETE' })
  if (response.status === 204) return null
  const body: unknown = await response.json().catch(() => null)
  const used = AssetInUse.safeParse(body)
  if (response.status === 409 && used.success) return used.data.usedIn
  throw RouteError.fromBody(response.status, body)
}

export function AssetDetailsPopover({
  asset,
  workspaceId,
  brandId,
  folderTree,
  openDesignId,
  usedHere = false,
  onSaved,
  onPromoted,
  onMoved,
  onDeleted,
  onOpenChange,
}: {
  asset: AssetSummary
  workspaceId: string
  brandId: string
  folderTree?: AssetFolderTree | undefined
  openDesignId?: string | undefined
  usedHere?: boolean
  onSaved: (asset: AssetSummary) => void
  onPromoted?: ((asset: AssetSummary) => void) | undefined
  onMoved?: ((asset: AssetSummary, target: FolderDropTarget) => void) | undefined
  onDeleted: () => void
  onOpenChange?: ((open: boolean) => void) | undefined
}) {
  const t = useMessages().editor.assetLibrary
  const f = t.folders
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(asset.name)
  const [tags, setTags] = useState(asset.tags)
  const [addingTag, setAddingTag] = useState(false)
  const [tag, setTag] = useState('')
  const [places, setPlaces] = useState<string[] | null>(null)
  const [blockedUses, setBlockedUses] = useState<string[] | null>(null)
  const [askingDelete, setAskingDelete] = useState(false)
  const [pickingMove, setPickingMove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const tagInput = useRef<HTMLInputElement>(null)

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
    if (!next) {
      setAskingDelete(false)
      setPickingMove(false)
      setBlockedUses(null)
      setError(null)
      setAddingTag(false)
    }
  }

  useEffect(() => {
    setName(asset.name)
    setTags(asset.tags)
  }, [asset.name, asset.tags])

  useEffect(() => {
    if (addingTag) tagInput.current?.focus()
  }, [addingTag])

  useEffect(() => {
    if (!open) return
    let live = true
    const where = (use: AssetUse) =>
      use.kind === 'logo'
        ? t.logo
        : use.kind === 'design' && openDesignId && use.id === openDesignId
          ? t.thisDesign
          : use.name || (use.kind === 'template' ? t.untitledTemplate : t.untitledDesign)
    usesOf(workspaceId, brandId, asset.id)
      .then((uses) => {
        if (!live) return
        setPlaces([...new Set([...(usedHere ? [t.thisDesign] : []), ...uses.map(where)])])
      })
      .catch(() => {
        if (live) setPlaces(usedHere ? [t.thisDesign] : [])
      })
    return () => {
      live = false
    }
  }, [open, asset.id, workspaceId, brandId, openDesignId, usedHere, t])

  const commitName = () => {
    const trimmed = name.trim()
    if (!trimmed || trimmed === asset.name) {
      setName(asset.name)
      return
    }
    setError(null)
    save(workspaceId, brandId, asset.id, { name: trimmed })
      .then(onSaved)
      .catch((e: unknown) => {
        setName(asset.name)
        setError(e instanceof Error ? e.message : String(e))
      })
  }

  const commitTags = (next: string[]) => {
    const prev = tags
    setTags(next)
    setError(null)
    save(workspaceId, brandId, asset.id, { tags: next })
      .then(onSaved)
      .catch((e: unknown) => {
        setTags(prev)
        setError(e instanceof Error ? e.message : String(e))
      })
  }

  const addTag = () => {
    const clean = tag.trim().toLowerCase()
    setTag('')
    setAddingTag(false)
    if (!clean || tags.includes(clean)) return
    commitTags([...tags, clean])
  }

  const onTagKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      addTag()
    } else if (e.key === 'Escape') {
      setTag('')
      setAddingTag(false)
    }
  }

  const promoteToBrand = () => {
    setBusy(true)
    setError(null)
    save(workspaceId, brandId, asset.id, { projectId: null })
      .then((promoted) => {
        onSaved(promoted)
        onPromoted?.(promoted)
        handleOpenChange(false)
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false))
  }

  const moveTo = (target: FolderDropTarget) => {
    setBusy(true)
    setError(null)
    moveAssetToTarget(workspaceId, brandId, asset.id, target)
      .then((moved) => {
        onSaved(moved)
        onMoved?.(moved, target)
        handleOpenChange(false)
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false))
  }

  const moveTargets = folderTree ? flattenedFolderTargets(folderTree, { root: f.brandRoot }) : []
  const isCurrentTarget = (target: FolderDropTarget) => {
    if (target.kind === 'brand-root') return !asset.projectId && !asset.designId && !asset.boardId && !asset.folderId
    if (target.kind === 'project-root') return asset.projectId === target.projectId && !asset.folderId
    return asset.folderId === target.folderId
  }

  const askDelete = () => {
    setError(null)
    setBlockedUses(null)
    if (places && places.length > 0) {
      setBlockedUses(places)
      return
    }
    setAskingDelete(true)
  }

  const confirmDelete = () => {
    setBusy(true)
    setError(null)
    remove(workspaceId, brandId, asset.id)
      .then((used) => {
        if (!used) {
          handleOpenChange(false)
          onDeleted()
          return
        }
        setAskingDelete(false)
        setBlockedUses(used.map((u) => (u.kind === 'logo' ? t.logo : u.name || t.untitledDesign)))
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false))
  }

  const isVideo = isVideoAsset(asset)
  const isAudio = isAudioAsset(asset)
  const cutout = !isVideo && !isAudio && isCutoutAsset(asset)
  const promotable = canPromoteToBrand(asset)
  const shownName = asset.name || t.untitled
  const durationLabel = asset.durationMs && asset.durationMs > 0 ? `${(asset.durationMs / 1000).toFixed(1)}s` : null
  const metaLine = isAudio
    ? durationLabel
    : asset.width > 0 && asset.height > 0
      ? durationLabel
        ? `${format(t.dimensions, { w: asset.width, h: asset.height })} · ${durationLabel}`
        : format(t.dimensions, { w: asset.width, h: asset.height })
      : durationLabel
  const thumbUrl =
    isVideo && asset.posterAssetId
      ? brandPath(workspaceId, brandId, 'assets', asset.posterAssetId, 'thumbnail')
      : brandPath(workspaceId, brandId, 'assets', asset.id, 'thumbnail')

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={format(t.moreFor, { name: shownName })}
          aria-pressed={open}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            'grid size-6 cursor-pointer place-items-center rounded-full bg-media-control text-media-control-ink transition-transform hover:scale-105',
            FOCUS_RING,
          )}
        >
          <DotsThreeIcon size={13} aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          onClick={(e) => e.stopPropagation()}
          className="pop-in z-50 flex w-72 flex-col gap-3 rounded-2xl border border-line-strong bg-bg p-3.5 text-text"
        >
          <div className="flex items-center gap-2.5">
            <div
              className={cn(
                'size-12 shrink-0 overflow-hidden rounded-lg border border-line',
                isAudio
                  ? 'grid place-items-center bg-clip-audio-bg text-clip-audio-fg'
                  : cutout
                    ? 'checker'
                    : 'bg-surface',
              )}
            >
              {isAudio ? (
                <MusicNoteIcon size={18} aria-hidden />
              ) : isVideo && !asset.posterAssetId ? (
                <video
                  src={`${brandPath(workspaceId, brandId, 'assets', asset.id)}#t=0.05`}
                  muted
                  playsInline
                  preload="metadata"
                  aria-hidden
                  className="size-full object-cover"
                />
              ) : (
                <img
                  src={thumbUrl}
                  alt=""
                  draggable={false}
                  className={cn('size-full', cutout ? 'object-contain p-1' : 'object-cover')}
                />
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <input
                name="asset-name"
                type="text"
                aria-label={t.name}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={commitName}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                className="h-8 w-full rounded-lg border border-line bg-bg px-2 text-small font-medium text-text outline-none focus:border-accent"
              />
              {metaLine && <span className="font-mono text-micro text-muted tabular-nums">{metaLine}</span>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {tags.map((item) => (
              <span
                key={item}
                className="inline-flex h-6 items-center gap-1 rounded-md bg-surface ps-2 pe-1 text-micro font-medium text-text"
              >
                {item}
                <button
                  type="button"
                  aria-label={format(t.removeTag, { tag: item })}
                  onClick={() => commitTags(tags.filter((x) => x !== item))}
                  className="grid size-4 cursor-pointer place-items-center rounded text-muted hover:bg-hover hover:text-text"
                >
                  <XIcon size={10} aria-hidden />
                </button>
              </span>
            ))}
            {addingTag ? (
              <input
                ref={tagInput}
                name="asset-tag"
                type="text"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                onBlur={addTag}
                onKeyDown={onTagKey}
                placeholder={t.addTag}
                className="h-6 w-24 rounded-md border border-accent bg-bg px-2 text-micro outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => setAddingTag(true)}
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-dashed border-line-strong px-2 text-micro font-medium text-muted hover:border-text hover:text-text"
              >
                <PlusIcon size={10} aria-hidden />
                {t.addTagPill}
              </button>
            )}
          </div>

          {places !== null && (
            <p className="text-micro text-muted">
              {places.length > 0 ? format(t.inUseOnce, { places: places.join(', ') }) : t.notUsedYet}
            </p>
          )}

          {blockedUses && (
            <p role="alert" className="text-micro text-danger">
              {format(t.inUseOnce, { places: blockedUses.join(', ') })}
            </p>
          )}

          {error && (
            <p role="alert" className="text-micro text-danger">
              {error}
            </p>
          )}

          {askingDelete ? (
            <div className="flex items-center justify-end gap-2 border-t border-line pt-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => setAskingDelete(false)}
                className="h-8 cursor-pointer rounded-lg px-2.5 text-caption font-medium text-muted hover:bg-hover hover:text-text"
              >
                {t.keep}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={confirmDelete}
                className={cn(DANGER_SOLID, 'h-8 cursor-pointer rounded-lg px-3 text-caption font-medium')}
              >
                {t.delete}
              </button>
            </div>
          ) : pickingMove ? (
            <div className="flex flex-col gap-1.5 border-t border-line pt-2.5">
              <div className="flex items-center justify-between">
                <span className="text-micro font-medium text-muted">{f.moveTo}</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPickingMove(false)}
                  className="cursor-pointer rounded px-1.5 py-0.5 text-micro text-muted hover:bg-hover hover:text-text"
                >
                  {f.cancel}
                </button>
              </div>
              <ul className="max-h-44 overflow-y-auto">
                {moveTargets.map((entry) => {
                  const current = isCurrentTarget(entry.target)
                  return (
                    <li key={entry.key}>
                      <button
                        type="button"
                        disabled={busy || current}
                        onClick={() => moveTo(entry.target)}
                        style={{ paddingInlineStart: `${0.375 + entry.depth * 0.75}rem` }}
                        className={cn(
                          'flex h-7.5 w-full cursor-pointer items-center gap-1.5 rounded-lg pe-2 text-start text-caption hover:bg-hover disabled:pointer-events-none disabled:opacity-45',
                          FOCUS_RING,
                        )}
                      >
                        <FolderIcon
                          size={13}
                          aria-hidden
                          className={cn('shrink-0', entry.isProject ? 'text-accent-text' : 'text-muted')}
                        />
                        <span className="truncate">{entry.label}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
              {folderTree ? (
                <button
                  type="button"
                  disabled={busy}
                  data-testid="move-asset-trigger"
                  onClick={() => setPickingMove(true)}
                  className={cn(
                    'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-surface px-2.5 text-caption font-medium text-text transition-colors hover:bg-hover disabled:opacity-45',
                    FOCUS_RING,
                  )}
                >
                  <FolderIcon size={13} aria-hidden />
                  <span>{f.moveTo}</span>
                </button>
              ) : promotable ? (
                <button
                  type="button"
                  disabled={busy}
                  data-testid="promote-to-brand"
                  onClick={promoteToBrand}
                  className={cn(
                    'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-accent-soft px-2.5 text-caption font-medium text-accent-text transition-colors hover:bg-accent-soft/80 disabled:opacity-45',
                    FOCUS_RING,
                  )}
                >
                  <ArrowUpRightIcon size={13} aria-hidden />
                  <span>{t.saveToBrand}</span>
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                disabled={busy}
                onClick={askDelete}
                className={cn(
                  'inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-caption font-medium text-muted transition-colors hover:bg-hover hover:text-danger disabled:opacity-45',
                  FOCUS_RING,
                )}
              >
                <TrashIcon size={13} aria-hidden />
                <span>{t.delete}</span>
              </button>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
