'use client'

// The Assets flyout: Images, Graphics and Free photos tabs. Images is the brand's asset library
// (search, filter/sort/add-from-link popover, Upload, drop zone & progress cards, "In this design"
// strip, All/Photos/Cut-outs/Logos chips, 2-column masonry, floating AssetDetails). Graphics shows
// bundled icons, shapes, stickers, 3D and doodles. Free photos searches Pixabay stock.
import { type DragEvent, useCallback, useEffect, useRef, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { AssetSummary, imageAssetIds } from '@dazbee/schema'

import { useBrandKit } from '@/components/brand-kit/use-brand-kit.ts'
import { useEditState } from '@/components/editor/edit-store.ts'
import { useEditorDesign } from '@/components/editor/editor-hooks.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { EmptyState, NoMatch } from '@/components/ui/empty-state.tsx'
import { CameraIcon, ImagesIcon, MagnifyingGlassIcon, ShapesIcon, XIcon } from '@/components/ui/icons.tsx'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { type AssetCategory, type AssetSort, filterAssets, isAiAsset, splitColumns } from '@/lib/editor/asset-filter.ts'
import { armsOnClick, placeAsset } from '@/lib/editor/place-asset.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { sendAsset as send } from '@/lib/upload-asset.ts'

import { AssetDetails } from './asset-details.tsx'
import { AssetTile } from './asset-tile.tsx'
import { AssetFilterPopover, AssetUploadBox, type AssetUploadItem, UploadButton } from './asset-upload-box.tsx'
import { FreePhotosLibrary } from './free-photos-library.tsx'
import { GraphicsLibrary } from './graphics-library.tsx'
import { PanelTabs } from './panel-tabs.tsx'

type AssetsTab = 'images' | 'graphics' | 'freePhotos'
const CATEGORIES: readonly AssetCategory[] = ['all', 'photos', 'cutouts', 'logos']
const SEARCH_DELAY_MS = 150

export function AssetLibrary(props: {
  editor: Editor
  workspaceId: string
  brandId: string
  brandName?: string
  changed?: number
}) {
  const t = useMessages().editor.assetLibrary
  const [tab, setTab] = useState<AssetsTab>('images')
  const [addedCount, setAddedCount] = useState(0)
  const onAssetAdded = useCallback(() => setAddedCount((n) => n + 1), [])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelTabs
        label={t.tabs}
        idPrefix="assets"
        shown={tab}
        onShow={setTab}
        tabs={[
          { id: 'images', label: t.images, icon: ImagesIcon },
          { id: 'graphics', label: t.graphics, icon: ShapesIcon },
          { id: 'freePhotos', label: t.freePhotos, icon: CameraIcon },
        ]}
      />
      <div
        role="tabpanel"
        id="assets-images"
        aria-labelledby="assets-tab-images"
        hidden={tab !== 'images'}
        className="flex min-h-0 flex-1 flex-col"
      >
        <ImageLibrary {...props} changed={(props.changed ?? 0) + addedCount} />
      </div>
      {tab === 'graphics' && (
        <div
          role="tabpanel"
          id="assets-graphics"
          aria-labelledby="assets-tab-graphics"
          className="flex min-h-0 flex-1 flex-col"
        >
          <GraphicsLibrary
            editor={props.editor}
            workspaceId={props.workspaceId}
            brandId={props.brandId}
            onAssetAdded={onAssetAdded}
          />
        </div>
      )}
      {tab === 'freePhotos' && (
        <div
          role="tabpanel"
          id="assets-freePhotos"
          aria-labelledby="assets-tab-freePhotos"
          className="flex min-h-0 flex-1 flex-col"
        >
          <FreePhotosLibrary
            editor={props.editor}
            workspaceId={props.workspaceId}
            brandId={props.brandId}
            {...(props.brandName ? { brandName: props.brandName } : {})}
            onAssetAdded={onAssetAdded}
          />
        </div>
      )}
    </div>
  )
}

function ImageLibrary({
  editor,
  workspaceId,
  brandId,
  changed = 0,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  changed?: number
}) {
  const t = useMessages().editor.assetLibrary
  const kit = useBrandKit(workspaceId, brandId)
  const { design } = useEditorDesign(editor)
  const viewOnly = useViewOnly()
  const [query, setQuery] = useState('')
  const [fetched, setFetched] = useState<AssetSummary[] | null>(null)
  const [category, setCategory] = useState<AssetCategory>('all')
  const [sort, setSort] = useState<AssetSort>('newest')
  const [madeWithAi, setMadeWithAi] = useState(false)
  const [uploads, setUploads] = useState<AssetUploadItem[]>([])
  const [editing, setEditing] = useState<{ id: string; anchor: HTMLElement | null } | null>(null)
  const [dropping, setDropping] = useState(false)
  const [version, setVersion] = useState(0)
  const refresh = useCallback(() => setVersion((v) => v + 1), [])
  const [armed, setArmed] = useState<string | null>(null)
  const pressedWith = useRef<string | null>(null)

  useEffect(() => {
    const stop = editor.onTool((tool) => {
      if (tool !== 'image') setArmed(null)
    })
    return () => {
      stop()
    }
  }, [editor])

  const shown = useEditState().flyout === 'assets'
  useEffect(() => {
    if (!shown && editor.imageArmed()) editor.armImage(null)
    return () => {
      if (editor.imageArmed()) editor.armImage(null)
    }
  }, [editor, shown])

  useEffect(() => {
    const ask = new AbortController()
    const timer = setTimeout(
      () => {
        const q = query.trim()
        fetch(`${brandPath(workspaceId, brandId, 'assets')}${q ? `?q=${encodeURIComponent(q)}` : ''}`, {
          signal: ask.signal,
        })
          .then(async (response) => {
            if (response.ok) setFetched(AssetSummary.array().parse(await response.json()))
          })
          .catch(() => undefined)
      },
      version === 0 && !query ? 0 : SEARCH_DELAY_MS,
    )
    return () => {
      clearTimeout(timer)
      ask.abort()
    }
  }, [workspaceId, brandId, query, version, changed])

  const pick = (asset: AssetSummary, detail: number) => {
    const by = pressedWith.current
    pressedWith.current = null
    if (!armsOnClick(asset, by, detail)) placeAsset(editor, workspaceId, brandId, asset)
    else if (armed === asset.id) editor.armImage(null)
    else {
      editor.armImage(asset)
      setArmed(asset.id)
    }
  }

  const upload = useCallback(
    (files: File[]) => {
      for (const file of files) {
        const key = `${file.name}-${file.size}-${Math.random()}`
        const change = (patch: Partial<AssetUploadItem>) =>
          setUploads((all) => all.map((u) => (u.key === key ? { ...u, ...patch } : u)))
        setUploads((all) => [...all, { key, name: file.name, progress: 0 }])
        send(workspaceId, brandId, file, (progress) => change({ progress }))
          .then(() => {
            setUploads((all) => all.filter((u) => u.key !== key))
            refresh()
          })
          .catch((error: unknown) => change({ error: error instanceof Error ? error.message : String(error) }))
      }
    },
    [workspaceId, brandId, refresh],
  )

  const anyAi = fetched?.some(isAiAsset) ?? false
  const assets =
    fetched &&
    filterAssets(fetched, {
      category,
      madeWithAi,
      sort,
      logoAssetId: kit?.logoAssetId ?? null,
    })
  const usedIds = new Set(imageAssetIds(design))
  const inDesign = fetched?.filter((a) => usedIds.has(a.id)) ?? []
  const replace = (asset: AssetSummary) => setFetched((all) => all?.map((a) => (a.id === asset.id ? asset : a)) ?? null)
  const edited = viewOnly || !editing ? undefined : fetched?.find((a) => a.id === editing.id)
  const hasFiles = (e: DragEvent) => !viewOnly && e.dataTransfer.types.includes('Files')
  const searched = query.trim()
  const totalInBrand = fetched ? fetched.filter((a) => isAiAsset(a) === madeWithAi).length : null
  const noImages = totalInBrand === 0 && !searched
  const [left, right] = assets ? splitColumns(assets, (a) => a.width / Math.max(1, a.height)) : [[], []]

  return (
    <div
      data-testid="asset-library"
      className={cn('flex min-h-0 flex-1 flex-col', dropping && 'rounded-xl bg-accent-soft/50')}
      onDragOver={(e) => {
        if (viewOnly) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'none'
          return
        }
        if (!hasFiles(e)) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
      }}
      onDrop={(e) => {
        if (viewOnly) e.preventDefault()
        if (!hasFiles(e)) return
        e.preventDefault()
        setDropping(false)
        upload([...e.dataTransfer.files])
      }}
    >
      <div className="flex shrink-0 flex-col gap-2.5 px-1 pb-2.5">
        <div className="flex items-center gap-1.5">
          <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full border border-line bg-bg px-3 focus-within:border-accent">
            <MagnifyingGlassIcon size={14} aria-hidden className="shrink-0 text-subtle" />
            <input
              name="asset-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={t.search}
              placeholder={t.searchAssets}
              className="h-full min-w-0 flex-1 bg-transparent text-small outline-none placeholder:text-subtle"
            />
            {query && (
              <button
                type="button"
                aria-label={t.done}
                onClick={() => setQuery('')}
                className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full text-subtle hover:bg-hover hover:text-text"
              >
                <XIcon size={11} aria-hidden />
              </button>
            )}
          </label>

          <AssetFilterPopover
            workspaceId={workspaceId}
            brandId={brandId}
            sort={sort}
            onSort={setSort}
            anyAi={anyAi}
            madeWithAi={madeWithAi}
            onMadeWithAi={setMadeWithAi}
            viewOnly={viewOnly}
            onUrlAdded={(asset) => {
              setFetched((all) => (all ? [asset, ...all.filter((a) => a.id !== asset.id)] : [asset]))
              placeAsset(editor, workspaceId, brandId, asset)
            }}
          />

          {!viewOnly && !noImages && (
            <UploadButton
              className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-bg px-3 text-small font-medium text-text hover:border-line-strong hover:bg-hover"
              label={t.uploadShort}
              onFiles={upload}
            />
          )}
        </div>

        {(dropping || uploads.length > 0) && !viewOnly && (
          <AssetUploadBox
            dropping={dropping}
            uploads={uploads}
            onFiles={upload}
            onDismissError={(key) => setUploads((all) => all.filter((x) => x.key !== key))}
          />
        )}

        {!noImages && (
          <div role="group" aria-label={t.filter} className="flex flex-wrap gap-1">
            {CATEGORIES.map((id) => {
              const active = category === id
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(id)}
                  className={cn(
                    'h-7 cursor-pointer rounded-full px-2.5 text-tiny font-medium transition-colors duration-[var(--chrome-fast)]',
                    active ? 'bg-text text-bg' : 'bg-surface text-muted hover:bg-hover hover:text-text',
                  )}
                >
                  {t.categories[id]}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {edited && (
        <AssetDetails
          key={edited.id}
          asset={edited}
          anchor={editing?.anchor ?? null}
          workspaceId={workspaceId}
          brandId={brandId}
          usedHere={() => imageAssetIds(editor.session.design()).includes(edited.id)}
          openDesign={editor.session.design().meta.designId}
          askNow={false}
          onSaved={replace}
          onDeleted={() => {
            setEditing(null)
            setFetched((now) => now && now.filter((a) => a.id !== edited.id))
          }}
          onDone={() => {
            setEditing(null)
            refresh()
          }}
        />
      )}

      <div ref={overlayScroll} className="min-h-0 flex-1 overflow-y-auto px-1 pt-1 pb-4">
        {!searched && inDesign.length > 0 && category === 'all' && !madeWithAi && (
          <section className="mb-3 flex flex-col gap-1.5">
            <h3 className="text-caption font-semibold text-muted">{t.inThisDesign}</h3>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {inDesign.map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  disabled={viewOnly}
                  title={asset.name || t.untitled}
                  aria-label={format(t.place, { name: asset.name || t.untitled })}
                  onPointerDown={(e) => {
                    pressedWith.current = e.pointerType
                  }}
                  onClick={(e) => !viewOnly && pick(asset, e.detail)}
                  className={cn(
                    'size-12 shrink-0 cursor-pointer overflow-hidden rounded-[0.5rem] border border-line bg-surface hover:border-accent disabled:cursor-default',
                    armed === asset.id && 'border-accent ring-2 ring-accent',
                  )}
                >
                  <img
                    src={brandPath(workspaceId, brandId, 'assets', asset.id, 'thumbnail')}
                    alt=""
                    draggable={false}
                    className="size-full object-cover"
                  />
                </button>
              ))}
            </div>
          </section>
        )}

        {noImages && (
          <EmptyState
            art="upload"
            tight
            title={t.empty.title}
            {...(viewOnly ? {} : { line: t.empty.line })}
            action={
              !viewOnly && (
                <UploadButton
                  className={cn(
                    buttonStyles({ variant: 'primary', size: 'md' }),
                    'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent',
                  )}
                  label={dropping ? t.dropHere : t.upload}
                  onFiles={upload}
                />
              )
            }
          />
        )}

        {assets?.length === 0 && searched && <NoMatch query={searched} />}
        {assets?.length === 0 && !searched && !noImages && (
          <EmptyState art="pictures" tight {...t.noPhotosInCategory} />
        )}

        {assets && assets.length > 0 && (
          <div aria-label={t.images} className="grid grid-cols-2 items-start gap-2">
            {[left, right].map((col, colIndex) => (
              <div key={colIndex} className="flex flex-col gap-2">
                {col.map((asset) => (
                  <AssetTile
                    key={asset.id}
                    asset={asset}
                    workspaceId={workspaceId}
                    brandId={brandId}
                    armed={armed === asset.id}
                    editing={editing?.id === asset.id}
                    viewOnly={viewOnly}
                    onPointerDown={(pt) => {
                      pressedWith.current = pt
                    }}
                    onPick={(detail) => pick(asset, detail)}
                    onQuickPlace={() => placeAsset(editor, workspaceId, brandId, asset)}
                    onEdit={(anchor) => setEditing((cur) => (cur?.id === asset.id ? null : { id: asset.id, anchor }))}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
