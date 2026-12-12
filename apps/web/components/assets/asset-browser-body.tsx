'use client'

// Category filter pills and responsive asset grid / masonry / empty / loading views for AssetBrowser.
import type { AssetFolderTree, AssetSummary } from '@dazbee/schema'

import { EmptyState, NoMatch } from '@/components/ui/empty-state.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Pill } from '@/components/ui/pill.tsx'
import { Skeleton } from '@/components/ui/skeleton.tsx'
import { cn } from '@/lib/cn.ts'
import { type AssetCategory, splitColumns } from '@/lib/editor/asset-filter.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { emptyCopyFor } from './asset-browser-helpers.ts'
import { type AssetLocation, assetPathLabel } from './asset-folders-model.ts'
import { AssetBrowserTile } from './asset-tile.tsx'

const ALL_CATEGORIES: readonly AssetCategory[] = ['all', 'images', 'vectors', 'videos', 'audio']

export function AssetCategoryBar({
  category,
  onSelect,
  pageStyle,
}: {
  category: AssetCategory
  onSelect: (category: AssetCategory) => void
  pageStyle: boolean
}) {
  const t = useMessages().editor.assetLibrary
  return (
    <div
      role="group"
      aria-label={t.filter}
      className={cn('flex flex-wrap items-center', pageStyle ? 'mt-5 gap-1' : 'gap-1.5')}
    >
      {ALL_CATEGORIES.map((id) => {
        const active = category === id
        return pageStyle ? (
          <Pill key={id} on={active} onClick={() => onSelect(id)}>
            {t.categories[id]}
          </Pill>
        ) : (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(id)}
            className={cn(
              'h-7 cursor-pointer rounded-md px-2.5 text-tiny font-medium transition-colors duration-[var(--chrome-fast)]',
              active ? 'bg-accent-soft text-accent-text' : 'bg-surface text-muted hover:bg-hover hover:text-text',
              FOCUS_RING,
            )}
          >
            {t.categories[id]}
          </button>
        )
      })}
    </div>
  )
}

export function AssetResultsGrid({
  workspaceId,
  brandId,
  tree,
  location,
  mode,
  category,
  searched,
  hasVisibleFolders,
  fetched,
  filtered,
  loadFailed,
  viewOnly,
  armedId,
  openMenuId,
  usedIds,
  openDesignId,
  onPick,
  onQuickPlace,
  onSaved,
  onRefresh,
  onDeleted,
  onMenuOpenChange,
}: {
  workspaceId: string
  brandId: string
  tree: AssetFolderTree
  location: AssetLocation
  mode: 'page' | 'panel' | 'picker'
  category: AssetCategory
  searched: string
  hasVisibleFolders: boolean
  fetched: AssetSummary[] | null
  filtered: AssetSummary[] | null
  loadFailed: boolean
  viewOnly: boolean
  armedId: string | null
  openMenuId: string | null
  usedIds?: ReadonlySet<string> | undefined
  openDesignId?: string | undefined
  onPick?: ((asset: AssetSummary, detail: number, pointerType: string) => void) | undefined
  onQuickPlace?: ((asset: AssetSummary) => void) | undefined
  onSaved: (updated: AssetSummary) => void
  onRefresh: () => void
  onDeleted: (id: string) => void
  onMenuOpenChange: (id: string | null) => void
}) {
  const t = useMessages().editor.assetLibrary
  const f = t.folders
  const isPage = mode === 'page'

  const noAssetsHere = !searched && filtered !== null && filtered.length === 0
  const showEmptyState = noAssetsHere && (category !== 'all' || !hasVisibleFolders)
  const empty = emptyCopyFor(t, category, location)

  const [left, right] = filtered ? splitColumns(filtered, (a) => a.width / Math.max(1, a.height)) : [[], []]

  const tileProps = (asset: AssetSummary, square: boolean) => ({
    asset,
    workspaceId,
    brandId,
    folderTree: tree,
    pathLabel: searched
      ? assetPathLabel(tree, asset, { root: f.brandRoot, projects: f.projectsAuto, drafts: f.draftsAuto })
      : undefined,
    mode,
    square,
    viewOnly,
    isArmed: armedId === asset.id,
    menuOpen: openMenuId === asset.id,
    usedHere: usedIds?.has(asset.id) ?? false,
    openDesignId,
    onPick,
    onQuickPlace,
    onSaved,
    onPromoted: onRefresh,
    onMoved: onRefresh,
    onDeleted: () => {
      onDeleted(asset.id)
      onRefresh()
    },
    onMenuOpenChange: (isOpen: boolean) => onMenuOpenChange(isOpen ? asset.id : null),
  })

  return (
    <>
      {fetched === null && !loadFailed && (
        <div
          aria-busy
          className={cn(
            'grid gap-3',
            isPage ? 'grid-cols-[repeat(auto-fill,minmax(min(100%,11.5rem),1fr))]' : 'grid-cols-2 gap-2',
          )}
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
            onClick={onRefresh}
            className={cn('cursor-pointer font-semibold text-text hover:underline', FOCUS_RING)}
          >
            {t.tryAgain}
          </button>
        </p>
      )}

      {showEmptyState && (
        <EmptyState
          art={isPage ? empty.art : category === 'images' || category === 'vectors' ? 'pictures' : 'upload'}
          tight={!isPage}
          artClassName={isPage ? 'h-72 w-111 max-w-full' : undefined}
          title={empty.title}
          {...(viewOnly ? {} : { line: empty.line })}
          className={
            isPage ? 'px-4 pt-8 pb-4 [&_h2]:mt-5 [&_h2]:text-heading-lg [&_p]:max-w-115 [&_p]:text-ctl' : undefined
          }
        />
      )}

      {filtered?.length === 0 && searched && !hasVisibleFolders && <NoMatch query={searched} />}

      {filtered && filtered.length > 0 && isPage && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,11.5rem),1fr))] gap-3">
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
    </>
  )
}
