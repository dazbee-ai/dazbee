'use client'

// An asset's floating details card beside the Assets flyout: thumbnail preview, editable name,
// removable tag chips with an inline "Add a tag" pill, live "Used in …" list, Delete (confirming
// when unused, listing places when in use) and Done.
import * as Popover from '@radix-ui/react-popover'
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { AssetInUse, AssetSummary, AssetUse, type UpdateAsset } from '@dazbee/schema'

import { useBesideFlyout } from '@/components/editor/beside-panel.ts'
import { QUIET_BUTTON } from '@/components/editor/styles.ts'
import { PlusIcon, TrashIcon, XIcon } from '@/components/ui/icons.tsx'
import { DANGER_SOLID } from '@/components/ui/looks.ts'
import { brandPath, readJson, RouteError } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { isCutoutAsset } from '@/lib/editor/asset-filter.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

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

export function AssetDetails({
  asset,
  anchor,
  workspaceId,
  brandId,
  usedHere,
  openDesign,
  askNow,
  onSaved,
  onDeleted,
  onDone,
}: {
  asset: AssetSummary
  anchor: HTMLElement | null
  workspaceId: string
  brandId: string
  usedHere: () => boolean
  openDesign: string
  askNow: boolean
  onSaved: (asset: AssetSummary) => void
  onDeleted: () => void
  onDone: () => void
}) {
  const t = useMessages().editor.assetLibrary
  const beside = useBesideFlyout()
  const [error, setError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [places, setPlaces] = useState<string[] | null>(null)
  const [blockedUses, setBlockedUses] = useState<string[] | null>(null)
  const [addingTag, setAddingTag] = useState(false)
  const [name, setName] = useState(asset.name)
  const [tags, setTags] = useState(asset.tags)
  const [tag, setTag] = useState('')
  const deleteButton = useRef<HTMLButtonElement>(null)
  const nameField = useRef<HTMLInputElement>(null)
  const tagField = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setTags(asset.tags)
  }, [asset.tags])

  useLayoutEffect(() => {
    beside.measure(anchor)
  }, [anchor, beside])

  const where = (use: AssetUse) =>
    use.kind === 'logo'
      ? t.logo
      : use.kind === 'design' && use.id === openDesign
        ? t.thisDesign
        : use.name || (use.kind === 'template' ? t.untitledTemplate : t.untitledDesign)

  const listPlaces = (uses: AssetUse[]) => [...new Set([...(usedHere() ? [t.thisDesign] : []), ...uses.map(where)])]

  useEffect(() => {
    let live = true
    usesOf(workspaceId, brandId, asset.id)
      .then((uses) => {
        if (!live) return
        const listed = listPlaces(uses)
        setPlaces(listed)
        if (askNow) {
          if (listed.length > 0) setBlockedUses(listed)
          else setAsking(true)
        }
      })
      .catch(() => {
        if (!live) return
        setPlaces(usedHere() ? [t.thisDesign] : [])
      })
    return () => {
      live = false
    }
    // Runs when this asset's card opens.
  }, [asset.id])

  useEffect(() => {
    if (addingTag) tagField.current?.focus()
  }, [addingTag])

  const askToDelete = () => {
    setDeleteError(null)
    setBlockedUses(null)
    setBusy(true)
    usesOf(workspaceId, brandId, asset.id)
      .then((uses) => {
        const listed = listPlaces(uses)
        setPlaces(listed)
        if (listed.length > 0) setBlockedUses(listed)
        else setAsking(true)
      })
      .catch((e: unknown) => setDeleteError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false))
  }

  const keep = () => {
    setAsking(false)
    setTimeout(() => deleteButton.current?.focus())
  }

  const confirmDelete = () => {
    setAsking(false)
    setBusy(true)
    remove(workspaceId, brandId, asset.id)
      .then((uses) => {
        if (!uses) return onDeleted()
        const listed = listPlaces(uses)
        setPlaces(listed)
        setBlockedUses(listed)
      })
      .catch((e: unknown) => setDeleteError(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        setBusy(false)
        deleteButton.current?.focus()
      })
  }

  const commit = (update: UpdateAsset) => {
    setError(null)
    save(workspaceId, brandId, asset.id, update)
      .then(onSaved)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }

  const saveName = () => {
    const trimmed = name.trim()
    if (trimmed && trimmed !== asset.name) commit({ name: trimmed })
    else setName(asset.name)
  }

  const saveTags = (next: string[]) => {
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

  const submitTag = () => {
    const word = tag.trim().toLowerCase()
    setTag('')
    setAddingTag(false)
    if (word && !tags.includes(word)) saveTags([...tags, word])
  }

  const onTagKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      setTag('')
      setAddingTag(false)
      return
    }
    if (e.key !== 'Enter' && e.key !== ',') return
    e.preventDefault()
    const word = tag.trim().toLowerCase()
    if (!word) return
    setTag('')
    if (!tags.includes(word)) saveTags([...tags, word])
  }

  const virtualRef = useRef<{ getBoundingClientRect: () => DOMRect }>({
    getBoundingClientRect: () =>
      anchor?.getBoundingClientRect() ??
      document.getElementById('editor-flyout')?.getBoundingClientRect() ??
      new DOMRect(340, 120, 0, 0),
  })
  virtualRef.current = {
    getBoundingClientRect: () =>
      anchor?.getBoundingClientRect() ??
      document.getElementById('editor-flyout')?.getBoundingClientRect() ??
      new DOMRect(340, 120, 0, 0),
  }

  const cutout = isCutoutAsset(asset)

  return (
    <Popover.Root open onOpenChange={(open) => !open && onDone()}>
      <Popover.Anchor virtualRef={virtualRef} />
      <Popover.Portal>
        <Popover.Content
          side={beside.side}
          sideOffset={beside.sideOffset}
          align="start"
          collisionPadding={12}
          onOpenAutoFocus={(e) => {
            if (!askNow) {
              e.preventDefault()
              nameField.current?.focus()
              nameField.current?.select()
            }
          }}
          aria-label={format(t.editing, { name: asset.name || t.untitled })}
          data-testid="asset-details"
          className="pop-in z-30 flex w-75 max-w-[calc(100vw-24px)] flex-col gap-3 rounded-2xl border border-line bg-bg p-3.5 text-text shadow-panel outline-none"
        >
          <div
            className={cn(
              'flex h-34 w-full items-center justify-center overflow-hidden rounded-[0.625rem] border border-line',
              cutout ? 'checker p-3' : 'bg-surface',
            )}
          >
            <img
              src={brandPath(workspaceId, brandId, 'assets', asset.id, 'thumbnail')}
              alt=""
              draggable={false}
              className={cn(cutout ? 'max-h-full max-w-full object-contain' : 'size-full object-cover')}
            />
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-tiny font-medium text-muted">{t.name}</span>
            <input
              name="asset-name"
              ref={nameField}
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
              onBlur={saveName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
              className="h-9 rounded-[0.625rem] border border-line bg-bg px-2.5 text-small text-text outline-none focus:border-accent"
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span id={`tags-${asset.id}`} className="text-tiny font-medium text-muted">
              {t.tags}
            </span>
            <div aria-labelledby={`tags-${asset.id}`} className="flex flex-wrap items-center gap-1.5">
              {tags.map((x) => (
                <span
                  key={x}
                  className="inline-flex h-6.5 items-center gap-1 rounded-full border border-line bg-surface ps-2.5 pe-1 text-tiny text-text"
                >
                  {x}
                  <button
                    type="button"
                    aria-label={format(t.removeTag, { tag: x })}
                    onClick={() => saveTags(tags.filter((y) => y !== x))}
                    className="grid size-4.5 cursor-pointer place-items-center rounded-full text-muted hover:bg-hover hover:text-text"
                  >
                    <XIcon size={10} aria-hidden />
                  </button>
                </span>
              ))}
              {addingTag ? (
                <input
                  ref={tagField}
                  name="asset-tag"
                  value={tag}
                  maxLength={40}
                  onChange={(e) => setTag(e.target.value)}
                  onKeyDown={onTagKeyDown}
                  onBlur={submitTag}
                  aria-label={t.addTag}
                  placeholder={t.addTagPill}
                  className="h-6.5 w-28 rounded-full border border-accent bg-bg px-2.5 text-tiny text-text outline-none placeholder:text-subtle"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingTag(true)}
                  className="inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-full border border-dashed border-line-strong px-2.5 text-tiny text-muted hover:border-text hover:text-text"
                >
                  <PlusIcon size={11} aria-hidden />
                  {t.addTagPill}
                </button>
              )}
            </div>
          </div>

          {places !== null && (
            <p className="text-tiny text-muted">
              {places.length === 0
                ? t.notUsedYet
                : format(places.length === 1 ? t.inUseOnce : t.inUse, {
                    n: places.length,
                    places: places.join(', '),
                  })}
            </p>
          )}

          {error && (
            <p role="alert" className="text-tiny text-danger">
              {format(t.saveFailed, { reason: error })}
            </p>
          )}
          {deleteError && (
            <p role="alert" className="text-tiny text-danger">
              {format(t.deleteFailed, { reason: deleteError })}
            </p>
          )}
          {blockedUses && (
            <p role="alert" data-testid="asset-in-use" className="text-tiny text-danger">
              {format(blockedUses.length === 1 ? t.inUseOnce : t.inUse, {
                n: blockedUses.length,
                places: blockedUses.join(', '),
              })}
            </p>
          )}
          {asking && (
            <p
              id={`delete-ask-${asset.id}`}
              data-testid="asset-delete-ask"
              className="text-small leading-snug break-words"
            >
              {format(t.deleteConfirm, { name: asset.name || t.untitled })}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
            {asking ? (
              <span
                className="flex items-center gap-1"
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return
                  event.stopPropagation()
                  event.preventDefault()
                  keep()
                }}
              >
                <button
                  type="button"
                  aria-describedby={`delete-ask-${asset.id}`}
                  onClick={confirmDelete}
                  data-testid="asset-delete-confirm"
                  className={cn(QUIET_BUTTON, DANGER_SOLID, 'whitespace-nowrap')}
                >
                  {t.delete}
                </button>
                <button type="button" autoFocus onClick={keep} className={QUIET_BUTTON}>
                  {t.keep}
                </button>
              </span>
            ) : (
              <button
                type="button"
                ref={deleteButton}
                disabled={busy}
                aria-busy={busy}
                onClick={askToDelete}
                data-testid="asset-delete"
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-row px-2 text-small font-medium text-danger hover:bg-hover disabled:opacity-50"
              >
                <TrashIcon size={13} aria-hidden />
                {t.delete}
              </button>
            )}
            <button
              type="button"
              onClick={onDone}
              className="inline-flex h-8 cursor-pointer items-center rounded-full bg-text px-4 text-small font-medium text-bg hover:opacity-90"
            >
              {t.done}
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
