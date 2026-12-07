'use client'

// The single unified AssetBrowser used across Brand Assets page, Project page, Design Editor
// flyout, Board left panel, and Replace/Fill/Logo pickers. Consistent flat design language,
// underline top tabs (Assets | Graphics | Stock), calm tonal Project/Draft | Brand scope bar,
// search + upload + filter/sort, drag-and-drop upload into the active scope, and 1-click Save to Brand.
import { type DragEvent, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'

import { AssetSummary, isVectorAsset } from '@dazbee/schema'

import { AssetUploadBox, type AssetUploadItem, UploadButton } from '@/components/editor/flyouts/asset-upload-box.tsx'
import { buttonStyles } from '@/components/ui/button.tsx'
import { EmptyState, NoMatch } from '@/components/ui/empty-state.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { Pill } from '@/components/ui/pill.tsx'
import { Skeleton } from '@/components/ui/skeleton.tsx'
import { cn } from '@/lib/cn.ts'
import { type AssetCategory, type AssetSort, filterAssets, isAiAsset, splitColumns } from '@/lib/editor/asset-filter.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { sendAsset } from '@/lib/upload-asset.ts'

import {
  type AssetContext,
  assetsListUrl,
  type BrowserScope,
  defaultScopeFor,
  ownerForScope,
  scopesFor,
} from './asset-context.ts'
import { AssetCompactToolbar, AssetPageHeader, type AssetPageHeaderConfig } from './asset-page-header.tsx'
import { AssetStockTab } from './asset-stock-tab.tsx'
import { AssetBrowserTile } from './asset-tile.tsx'

type SourceTab = 'assets' | 'graphics' | 'stock'
const CATEGORIES: readonly AssetCategory[] = ['all', 'photos', 'cutouts', 'logos']
const SEARCH_DELAY_MS = 150

export interface AssetBrowserProps {
  mode: 'page' | 'panel' | 'picker'
  context: AssetContext
  /** Optional Graphics tab content (Design Editor only). */
  graphicsTab?: ReactNode
  /** Show Stock photos underline tab. */
  showStock?: boolean
  /** Hide SVG vector assets (used by image fills, Replace Image, and Board pictures). */
  rasterOnly?: boolean
  viewOnly?: boolean
  /** External counter incremented whenever another surface uploads an asset. */
  changed?: number
  /** Click handler on an asset tile (place on canvas, replace image, pick logo). */
  onPick?: (asset: AssetSummary, detail: number, pointerType: string) => void
  /** Quick-place "+" hover button (Design Editor / Board panel mode). */
  onQuickPlace?: (asset: AssetSummary) => void
  /** Currently armed asset id (Design Editor click-to-place). */
  armedId?: string | null
  /** Ids currently placed in the active design (for AssetDetails "This design" readout). */
  usedIds?: ReadonlySet<string>
  openDesignId?: string
  logoAssetId?: string | null
  /** Optional trailing header control (e.g. Close button on Board panel). */
  headerEnd?: ReactNode
  /** Optional heading rendered above the browser when no top tabs are shown (picker mode). */
  title?: string
  /** Optional top-row page/section header (Brand Assets page h1 or Project page h2). */
  pageHeader?: AssetPageHeaderConfig
}

export function AssetBrowser({
  mode,
  context,
  graphicsTab,
  showStock = false,
  rasterOnly = false,
  viewOnly = false,
  changed = 0,
  onPick,
  onQuickPlace,
  armedId = null,
  usedIds,
  openDesignId,
  logoAssetId = null,
  headerEnd,
  title,
  pageHeader,
}: AssetBrowserProps) {
  const t = useMessages().editor.assetLibrary
  const { workspaceId, brandId, projectId, designId, boardId } = context
  const stableContext = useMemo<AssetContext>(
    () => ({ workspaceId, brandId, projectId, designId, boardId }),
    [workspaceId, brandId, projectId, designId, boardId],
  )
  const scopes = useMemo(() => scopesFor(stableContext), [stableContext])
  const [source, setSource] = useState<SourceTab>('assets')
  const [scope, setScope] = useState<BrowserScope>(() => defaultScopeFor(stableContext))
  const [query, setQuery] = useState('')
  const [fetched, setFetched] = useState<AssetSummary[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [category, setCategory] = useState<AssetCategory>('all')
  const [sort, setSort] = useState<AssetSort>('newest')
  const [madeWithAi, setMadeWithAi] = useState(false)
  const [uploads, setUploads] = useState<AssetUploadItem[]>([])
  const [dropping, setDropping] = useState(false)
  const [version, setVersion] = useState(0)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)

  const refresh = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    if (!scopes.includes(scope)) setScope(defaultScopeFor(stableContext))
  }, [stableContext, scope, scopes])

  const activeOwner = useMemo(() => ownerForScope(stableContext, scope), [stableContext, scope])

  useEffect(() => {
    if (source !== 'assets') return
    const ask = new AbortController()
    setLoadFailed(false)
    const timer = setTimeout(
      () => {
        fetch(assetsListUrl(stableContext, scope, query), { signal: ask.signal })
          .then(async (response) => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const list = AssetSummary.array().parse(await response.json())
            if (ask.signal.aborted) return
            setLoadFailed(false)
            setFetched(rasterOnly ? list.filter((a) => !isVectorAsset(a)) : list)
          })
          .catch(() => {
            if (!ask.signal.aborted) {
              setFetched(null)
              setLoadFailed(true)
            }
          })
      },
      version === 0 && !query ? 0 : SEARCH_DELAY_MS,
    )
    return () => {
      clearTimeout(timer)
      ask.abort()
    }
  }, [stableContext, scope, query, version, changed, source, rasterOnly])

  const upload = useCallback(
    (files: File[]) => {
      for (const file of files) {
        const key = `${file.name}-${file.size}-${Math.random()}`
        const change = (patch: Partial<AssetUploadItem>) =>
          setUploads((all) => all.map((u) => (u.key === key ? { ...u, ...patch } : u)))
        setUploads((all) => [...all, { key, name: file.name, progress: 0 }])
        sendAsset(workspaceId, brandId, file, (progress) => change({ progress }), activeOwner)
          .then((asset) => {
            setUploads((all) => all.filter((u) => u.key !== key))
            refresh()
            if (mode === 'picker' && (!rasterOnly || !isVectorAsset(asset))) {
              onPick?.(asset, 1, 'mouse')
            }
          })
          .catch((error: unknown) => change({ error: error instanceof Error ? error.message : String(error) }))
      }
    },
    [workspaceId, brandId, activeOwner, refresh, mode, rasterOnly, onPick],
  )

  const sourceTabs: { id: SourceTab; label: string }[] = [
    { id: 'assets', label: t.scopeTabs.assets },
    ...(graphicsTab ? [{ id: 'graphics' as const, label: t.graphics }] : []),
    ...(showStock ? [{ id: 'stock' as const, label: t.freePhotos }] : []),
  ]
  const showSourceBar = sourceTabs.length > 1 || Boolean(headerEnd)

  const anyAi = fetched?.some(isAiAsset) ?? false
  const filtered =
    fetched &&
    filterAssets(fetched, {
      category: mode === 'picker' ? 'all' : category,
      madeWithAi,
      sort,
      logoAssetId,
    })
  const searched = query.trim()
  const totalInScope = fetched ? fetched.filter((a) => isAiAsset(a) === madeWithAi).length : null
  const isEmpty = totalInScope === 0 && !searched
  const hasFiles = (e: DragEvent) => !viewOnly && e.dataTransfer.types.includes('Files')

  const replaceAsset = (updated: AssetSummary) =>
    setFetched((all) => all?.map((a) => (a.id === updated.id ? updated : a)) ?? null)

  const removeFromList = (id: string) => setFetched((all) => all?.filter((a) => a.id !== id) ?? null)

  const handleStockPick = (asset: AssetSummary) => {
    refresh()
    onPick?.(asset, 1, 'mouse')
  }

  const [left, right] = filtered ? splitColumns(filtered, (a) => a.width / Math.max(1, a.height)) : [[], []]
  const isPage = mode === 'page'

  const scopeSwitch = scopes.length > 1 && (
    <div
      role="tablist"
      aria-label={t.scopeTabs.label}
      className={cn(
        'rounded-lg bg-surface p-0.5',
        isPage ? 'inline-grid grid-cols-2 shrink-0' : 'grid grid-cols-2 gap-0.5',
      )}
    >
      {scopes.map((id) => {
        const active = scope === id
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={active}
            data-testid={`asset-scope-${id}`}
            onClick={() => setScope(id)}
            className={cn(
              'h-8 cursor-pointer rounded-md text-caption font-medium transition-colors duration-[var(--chrome-fast)]',
              isPage && 'px-3.5',
              active ? 'bg-accent-soft text-accent-text' : 'text-muted hover:text-text',
              FOCUS_RING,
            )}
          >
            {t.scopeTabs[id]}
          </button>
        )
      })}
    </div>
  )

  const tileProps = (asset: AssetSummary, square: boolean) => ({
    asset,
    workspaceId: context.workspaceId,
    brandId: context.brandId,
    mode,
    square,
    viewOnly,
    isArmed: armedId === asset.id,
    menuOpen: openMenuId === asset.id,
    usedHere: usedIds?.has(asset.id) ?? false,
    openDesignId,
    onPick,
    onQuickPlace,
    onSaved: replaceAsset,
    onPromoted: () => {
      if (scope !== 'brand') removeFromList(asset.id)
    },
    onDeleted: () => removeFromList(asset.id),
    onMenuOpenChange: (isOpen: boolean) => setOpenMenuId(isOpen ? asset.id : null),
  })

  return (
    <div
      data-testid="asset-library"
      className={cn('flex min-h-0 flex-1 flex-col', dropping && 'rounded-xl bg-accent-soft/40')}
      onDragOver={(e) => {
        if (source !== 'assets' || !hasFiles(e)) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
      }}
      onDrop={(e) => {
        if (source !== 'assets' || !hasFiles(e)) return
        e.preventDefault()
        setDropping(false)
        upload([...e.dataTransfer.files])
      }}
    >
      {title && !showSourceBar && (
        <div className="flex shrink-0 items-center justify-between pb-2.5">
          <p className="text-small font-semibold text-text">{title}</p>
        </div>
      )}

      {showSourceBar && (
        <div className="mb-3 flex shrink-0 items-center justify-between gap-2 border-b border-line">
          <div role="tablist" aria-label={t.tabs} className="flex items-center gap-4">
            {sourceTabs.map((tab) => {
              const active = source === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`assets-source-${tab.id}`}
                  onClick={() => setSource(tab.id)}
                  className={cn(
                    'relative flex h-10 cursor-pointer items-center px-0.5 text-caption font-medium text-muted transition-colors duration-[var(--chrome-fast)] hover:text-text aria-selected:text-text',
                    'after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-transparent aria-selected:after:bg-accent',
                    FOCUS_RING,
                  )}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>
          {headerEnd}
        </div>
      )}

      {source === 'graphics' && graphicsTab}

      {source === 'stock' && (
        <AssetStockTab
          workspaceId={context.workspaceId}
          brandId={context.brandId}
          owner={activeOwner}
          compact={mode === 'picker'}
          viewOnly={viewOnly}
          onPick={handleStockPick}
        />
      )}

      {source === 'assets' && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className={cn('flex shrink-0 flex-col', isPage && pageHeader ? 'gap-0' : 'gap-2.5 pb-3')}>
            {isPage && pageHeader ? (
              <AssetPageHeader
                header={pageHeader}
                workspaceId={context.workspaceId}
                brandId={context.brandId}
                owner={activeOwner}
                scopeSwitch={scopeSwitch}
                query={query}
                onQuery={setQuery}
                sort={sort}
                onSort={setSort}
                anyAi={anyAi}
                madeWithAi={madeWithAi}
                onMadeWithAi={setMadeWithAi}
                viewOnly={viewOnly}
                showControls={!isEmpty}
                onFiles={upload}
                onUrlAdded={(asset) => {
                  setFetched((all) => (all ? [asset, ...all.filter((a) => a.id !== asset.id)] : [asset]))
                  onPick?.(asset, 1, 'mouse')
                }}
              />
            ) : (
              <AssetCompactToolbar
                isPage={isPage}
                showFilter={mode !== 'picker'}
                workspaceId={context.workspaceId}
                brandId={context.brandId}
                owner={activeOwner}
                scopeSwitch={scopeSwitch}
                query={query}
                onQuery={setQuery}
                sort={sort}
                onSort={setSort}
                anyAi={anyAi}
                madeWithAi={madeWithAi}
                onMadeWithAi={setMadeWithAi}
                viewOnly={viewOnly}
                onFiles={upload}
                onUrlAdded={(asset) => {
                  setFetched((all) => (all ? [asset, ...all.filter((a) => a.id !== asset.id)] : [asset]))
                  onPick?.(asset, 1, 'mouse')
                }}
              />
            )}

            {(dropping || uploads.length > 0) && !viewOnly && (
              <div className={cn(isPage && pageHeader && 'mt-4')}>
                <AssetUploadBox
                  dropping={dropping}
                  uploads={uploads}
                  onFiles={upload}
                  onDismissError={(key) => setUploads((all) => all.filter((x) => x.key !== key))}
                />
              </div>
            )}

            {mode !== 'picker' && !isEmpty && (
              <div
                role="group"
                aria-label={t.filter}
                className={cn(
                  'flex flex-wrap items-center',
                  isPage && pageHeader ? (pageHeader.level === 'h2' ? 'mt-3 gap-1' : 'mt-5 gap-1') : 'gap-1.5',
                )}
              >
                {CATEGORIES.map((id) => {
                  const active = category === id
                  return isPage && pageHeader ? (
                    <Pill key={id} on={active} onClick={() => setCategory(id)}>
                      {t.categories[id]}
                    </Pill>
                  ) : (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCategory(id)}
                      className={cn(
                        'h-7 cursor-pointer rounded-md px-2.5 text-tiny font-medium transition-colors duration-[var(--chrome-fast)]',
                        active
                          ? 'bg-accent-soft text-accent-text'
                          : 'bg-surface text-muted hover:bg-hover hover:text-text',
                        FOCUS_RING,
                      )}
                    >
                      {t.categories[id]}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div
            ref={isPage ? undefined : overlayScroll}
            className={cn(
              !isPage && 'min-h-0 flex-1 overflow-y-auto pt-1 pb-3',
              isPage && pageHeader && (pageHeader.level === 'h2' ? 'mt-3.5' : 'mt-6'),
            )}
          >
            {fetched === null && !loadFailed && (
              <div
                aria-busy
                className={cn('grid gap-3', isPage ? 'grid-cols-3 md:grid-cols-4 lg:grid-cols-5' : 'grid-cols-2 gap-2')}
              >
                {Array.from({ length: isPage ? 5 : 4 }, (_, i) => (
                  <Skeleton key={i} className="aspect-square rounded-lg" />
                ))}
              </div>
            )}
            {loadFailed && (
              <p role="alert" className="flex items-center gap-2 py-6 text-small text-muted">
                {t.loadFailed}
                <button
                  type="button"
                  onClick={refresh}
                  className={cn('cursor-pointer font-semibold text-text hover:underline', FOCUS_RING)}
                >
                  {t.tryAgain}
                </button>
              </p>
            )}
            {isEmpty && (
              <EmptyState
                art="upload"
                tight={!isPage}
                title={
                  scope === 'project' ? t.emptyProjectTitle : scope === 'draft' ? t.emptyDraftTitle : t.empty.title
                }
                {...(viewOnly
                  ? {}
                  : {
                      line:
                        scope === 'project' ? t.emptyProjectLine : scope === 'draft' ? t.emptyDraftLine : t.empty.line,
                    })}
                action={
                  !viewOnly && (
                    <UploadButton
                      className={cn(buttonStyles({ variant: 'primary', size: 'md' }), FOCUS_RING)}
                      label={dropping ? t.dropHere : t.upload}
                      onFiles={upload}
                    />
                  )
                }
                className={cn(isPage && 'rounded-[1.25rem] border border-dashed border-line-strong bg-bg px-6 py-10')}
              />
            )}

            {filtered?.length === 0 && searched && <NoMatch query={searched} />}
            {filtered?.length === 0 && !searched && !isEmpty && (
              <EmptyState art="pictures" tight {...t.noPhotosInCategory} />
            )}

            {filtered && filtered.length > 0 && isPage && (
              <div className="grid grid-cols-3 gap-3 md:grid-cols-4 lg:grid-cols-5">
                {filtered.map((asset) => (
                  <AssetBrowserTile key={asset.id} {...tileProps(asset, true)} />
                ))}
              </div>
            )}

            {filtered && filtered.length > 0 && mode === 'picker' && (
              <div className="grid grid-cols-3 gap-2">
                {filtered.map((asset) => (
                  <AssetBrowserTile key={asset.id} {...tileProps(asset, true)} />
                ))}
              </div>
            )}

            {filtered && filtered.length > 0 && mode === 'panel' && (
              <div aria-label={t.images} className="grid grid-cols-2 items-start gap-2">
                {[left, right].map((col, colIndex) => (
                  <div key={colIndex} className="flex flex-col gap-2">
                    {col.map((asset) => (
                      <AssetBrowserTile key={asset.id} {...tileProps(asset, false)} />
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
