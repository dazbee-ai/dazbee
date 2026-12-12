'use client'

// The single unified AssetBrowser used across Brand Assets page, Design Editor flyout, Board left
// panel, and Replace/Fill/Logo pickers. Provides filesystem-style nested user folders, auto-folders
// (Projects, Made with AI, Drafts), global search across folders, real media-type filters
// (All | Images | Vectors | Videos | Audio), drag-and-drop uploads & moves, and inline panel navigation.
import { type DragEvent, type ReactNode, useCallback, useMemo, useState } from 'react'

import type { AssetFolderSummary, AssetFolderTree, AssetSummary } from '@dazbee/schema'

import { AssetUploadBox } from '@/components/editor/flyouts/asset-upload-box.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { cn } from '@/lib/cn.ts'
import { type AssetCategory, type AssetSort, filterAssets, isAiAsset } from '@/lib/editor/asset-filter.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { AssetBreadcrumbs } from './asset-breadcrumbs.tsx'
import { AssetCategoryBar, AssetResultsGrid } from './asset-browser-body.tsx'
import { useAssetBrowserData, useFolderCards } from './asset-browser-helpers.ts'
import type { AssetContext } from './asset-context.ts'
import {
  createFolderRequest,
  deleteFolderRequest,
  moveAssetToTarget,
  moveFolderToTarget,
  updateFolderRequest,
} from './asset-folder-api.ts'
import { FolderCardsGrid } from './asset-folder-cards.tsx'
import { DeleteFolderDialog, FolderNameDialog, MoveFolderDialog } from './asset-folder-dialogs.tsx'
import {
  type AssetLocation,
  assetsUrlForLocation,
  breadcrumbsOf,
  canCreateSubfolder,
  canMoveFolderTo,
  canUploadAt,
  defaultLocationFor,
  EMPTY_FOLDER_TREE,
  type FolderDropTarget,
  parentLocationOf,
  subfoldersOf,
  uploadOwnerForLocation,
  visibleProjectFolders,
} from './asset-folders-model.ts'
import { AssetCompactToolbar, AssetPageHeader, type AssetPageHeaderConfig } from './asset-page-header.tsx'
import { AssetStockTab } from './asset-stock-tab.tsx'

type SourceTab = 'assets' | 'graphics' | 'stock'

export interface AssetBrowserProps {
  mode: 'page' | 'panel' | 'picker'
  context: AssetContext
  /** Controlled filesystem location (used by BrandAssetsView to sync with URL search params). */
  location?: AssetLocation | undefined
  onLocationChange?: ((next: AssetLocation, tree: AssetFolderTree) => void) | undefined
  /** Optional Graphics tab content (Design Editor only). */
  graphicsTab?: ReactNode
  /** Show Stock photos underline tab. */
  showStock?: boolean
  /** Hide SVG vector & video/audio assets (used by image fills, Replace Image, and Board pictures). */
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
  /** Optional trailing header control (e.g. Close button on Board panel). */
  headerEnd?: ReactNode
  /** Optional heading rendered above the browser when no top tabs are shown (picker mode). */
  title?: string
  /** Optional top-row page header (Brand Assets page h1). */
  pageHeader?: AssetPageHeaderConfig
}

export function AssetBrowser({
  mode,
  context,
  location: controlledLocation,
  onLocationChange,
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
  headerEnd,
  title,
  pageHeader,
}: AssetBrowserProps) {
  const t = useMessages().editor.assetLibrary
  const f = t.folders
  const { workspaceId, brandId, projectId, designId, boardId } = context
  const stableContext = useMemo<AssetContext>(
    () => ({ workspaceId, brandId, projectId, designId, boardId }),
    [workspaceId, brandId, projectId, designId, boardId],
  )

  const [source, setSource] = useState<SourceTab>('assets')
  const [innerLocation, setInnerLocation] = useState<AssetLocation>(() => defaultLocationFor(stableContext))
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<AssetCategory>('all')
  const [sort, setSort] = useState<AssetSort>('newest')
  const [madeWithAi, setMadeWithAi] = useState(false)
  const [dropping, setDropping] = useState(false)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const [creatingFolder, setCreatingFolder] = useState(false)
  const [renamingFolder, setRenamingFolder] = useState<AssetFolderSummary | null>(null)
  const [movingFolder, setMovingFolder] = useState<AssetFolderSummary | null>(null)
  const [deletingFolder, setDeletingFolder] = useState<AssetFolderSummary | null>(null)

  const location = controlledLocation ?? innerLocation
  const isPage = mode === 'page'

  const [treeSnapshot, setTreeSnapshot] = useState<AssetFolderTree>(EMPTY_FOLDER_TREE)
  const activeOwner = useMemo(
    () => uploadOwnerForLocation(treeSnapshot, location, stableContext),
    [treeSnapshot, location, stableContext],
  )
  const listUrl = useMemo(
    () => assetsUrlForLocation(workspaceId, brandId, treeSnapshot, location, query),
    [workspaceId, brandId, treeSnapshot, location, query],
  )

  const { tree, fetched, loadFailed, uploads, refresh, upload, replaceAsset, removeFromList, dismissUpload } =
    useAssetBrowserData({
      workspaceId,
      brandId,
      context: stableContext,
      source,
      location,
      listUrl,
      query,
      activeOwner,
      changed,
      mode,
      rasterOnly,
      onPick,
    })

  if (tree !== treeSnapshot) setTreeSnapshot(tree)

  const navigate = useCallback(
    (next: AssetLocation) => {
      setActionError(null)
      setQuery('')
      setCategory('all')
      setMadeWithAi(false)
      if (onLocationChange) onLocationChange(next, tree)
      else setInnerLocation(next)
    },
    [onLocationChange, tree],
  )

  const canManageFolders = !viewOnly && mode !== 'picker'
  const allowUpload = !viewOnly && canUploadAt(location, stableContext)
  const allowNewFolder = canManageFolders && canCreateSubfolder(tree, location)

  const handleDropAsset = useCallback(
    (assetId: string, target: FolderDropTarget) => {
      setActionError(null)
      moveAssetToTarget(workspaceId, brandId, assetId, target)
        .then(() => refresh())
        .catch((err: unknown) => setActionError(err instanceof Error ? err.message : String(err)))
    },
    [workspaceId, brandId, refresh],
  )

  const handleDropFolder = useCallback(
    (folderId: string, target: FolderDropTarget) => {
      if (!canMoveFolderTo(tree, folderId, target)) return
      setActionError(null)
      moveFolderToTarget(workspaceId, brandId, folderId, target)
        .then(() => refresh())
        .catch((err: unknown) => setActionError(err instanceof Error ? err.message : String(err)))
    },
    [workspaceId, brandId, tree, refresh],
  )

  const handleCreateFolder = async (name: string) => {
    const input =
      location.kind === 'folder'
        ? { name, parentId: location.folderId }
        : location.kind === 'project-root'
          ? { name, projectId: location.projectId }
          : { name }
    await createFolderRequest(workspaceId, brandId, input)
    refresh()
  }

  const handleRenameFolder = async (name: string) => {
    if (!renamingFolder) return
    await updateFolderRequest(workspaceId, brandId, renamingFolder.id, { name })
    refresh()
  }

  const handleMoveFolder = async (folderId: string, target: FolderDropTarget) => {
    await moveFolderToTarget(workspaceId, brandId, folderId, target)
    refresh()
  }

  const handleDeleteFolder = async (folderId: string) => {
    const fallback =
      location.kind === 'folder' && location.folderId === folderId ? parentLocationOf(tree, location) : null
    await deleteFolderRequest(workspaceId, brandId, folderId)
    if (fallback) navigate(fallback)
    refresh()
  }

  const searched = query.trim()
  const aiMode: boolean | 'all' = searched ? 'all' : location.kind === 'ai' ? true : madeWithAi
  const anyAi = location.kind !== 'ai' && (fetched?.some(isAiAsset) ?? false)
  const filtered =
    fetched &&
    filterAssets(fetched, {
      category: mode === 'picker' || rasterOnly ? 'all' : category,
      madeWithAi: aiMode,
      sort,
    })

  const activeProjects = useMemo(() => visibleProjectFolders(tree), [tree])
  const directSubfolders = useMemo(() => subfoldersOf(tree, location), [tree, location])
  const locationLabels = useMemo(
    () => ({
      root: pageHeader?.title ?? f.brandRoot,
      projects: f.projectsAuto,
      ai: t.madeWithAi,
      drafts: f.draftsAuto,
    }),
    [pageHeader?.title, f, t.madeWithAi],
  )

  const folderCards = useFolderCards({
    searched,
    tree,
    activeProjects,
    location,
    directSubfolders,
    navigate,
  })

  const currentHeading = useMemo(() => {
    const segs = breadcrumbsOf(tree, location, locationLabels)
    return segs[segs.length - 1]?.label ?? pageHeader?.title ?? f.brandRoot
  }, [tree, location, locationLabels, pageHeader?.title, f.brandRoot])

  const sourceTabs: { id: SourceTab; label: string }[] = [
    { id: 'assets', label: t.scopeTabs.assets },
    ...(graphicsTab ? [{ id: 'graphics' as const, label: t.graphics }] : []),
    ...(showStock ? [{ id: 'stock' as const, label: t.freePhotos }] : []),
  ]
  const showSourceBar = sourceTabs.length > 1 || Boolean(headerEnd)
  const hasFiles = (e: DragEvent) => allowUpload && e.dataTransfer.types.includes('Files')
  const showCategoryPills = mode !== 'picker' && !rasterOnly && location.kind !== 'projects-root'

  const handleStockPick = (asset: AssetSummary) => {
    refresh()
    onPick?.(asset, 1, 'mouse')
  }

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
            {sourceTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={source === tab.id}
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
            ))}
          </div>
          {headerEnd}
        </div>
      )}

      {source === 'graphics' && graphicsTab}

      {source === 'stock' && (
        <AssetStockTab
          workspaceId={workspaceId}
          brandId={brandId}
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
                header={{ ...pageHeader, title: currentHeading }}
                breadcrumb={
                  <AssetBreadcrumbs
                    tree={tree}
                    location={location}
                    viewOnly={viewOnly}
                    onNavigate={navigate}
                    onDropAsset={handleDropAsset}
                    onDropFolder={handleDropFolder}
                  />
                }
                workspaceId={workspaceId}
                brandId={brandId}
                owner={activeOwner}
                query={query}
                onQuery={setQuery}
                sort={sort}
                onSort={setSort}
                anyAi={anyAi}
                madeWithAi={madeWithAi}
                onMadeWithAi={setMadeWithAi}
                viewOnly={viewOnly}
                showControls
                canCreateFolder={allowNewFolder}
                canUpload={allowUpload}
                onNewFolder={() => setCreatingFolder(true)}
                onFiles={upload}
                onUrlAdded={(asset) => {
                  refresh()
                  onPick?.(asset, 1, 'mouse')
                }}
              />
            ) : (
              <AssetCompactToolbar
                isPage={isPage}
                showFilter={mode !== 'picker'}
                workspaceId={workspaceId}
                brandId={brandId}
                owner={activeOwner}
                breadcrumb={
                  <AssetBreadcrumbs
                    tree={tree}
                    location={location}
                    viewOnly={!canManageFolders}
                    compact
                    onNavigate={navigate}
                    onDropAsset={handleDropAsset}
                    onDropFolder={handleDropFolder}
                  />
                }
                query={query}
                onQuery={setQuery}
                sort={sort}
                onSort={setSort}
                anyAi={anyAi}
                madeWithAi={madeWithAi}
                onMadeWithAi={setMadeWithAi}
                viewOnly={viewOnly}
                canCreateFolder={allowNewFolder}
                canUpload={allowUpload}
                onNewFolder={() => setCreatingFolder(true)}
                onFiles={upload}
                onUrlAdded={(asset) => {
                  refresh()
                  onPick?.(asset, 1, 'mouse')
                }}
              />
            )}

            {actionError && (
              <p role="alert" className="mt-2 text-ctl-sm text-danger">
                {actionError}
              </p>
            )}

            {(dropping || uploads.length > 0) && allowUpload && (
              <div className={cn(isPage && pageHeader && 'mt-4')}>
                <AssetUploadBox
                  dropping={dropping}
                  uploads={uploads}
                  onFiles={upload}
                  onDismissError={dismissUpload}
                />
              </div>
            )}

            {showCategoryPills && (
              <AssetCategoryBar
                category={category}
                onSelect={setCategory}
                pageStyle={Boolean(isPage && pageHeader)}
              />
            )}
          </div>

          <div
            ref={isPage ? undefined : overlayScroll}
            className={cn(
              !isPage && 'min-h-0 flex-1 overflow-y-auto pt-1 pb-3',
              isPage && pageHeader && 'mt-6 flex flex-col gap-6',
            )}
          >
            {folderCards.length > 0 && (
              <FolderCardsGrid
                workspaceId={workspaceId}
                brandId={brandId}
                items={folderCards}
                viewOnly={!canManageFolders}
                compact={!isPage}
                onRename={setRenamingFolder}
                onMove={setMovingFolder}
                onDelete={setDeletingFolder}
                onDropAsset={handleDropAsset}
                onDropFolder={handleDropFolder}
              />
            )}

            <AssetResultsGrid
              workspaceId={workspaceId}
              brandId={brandId}
              tree={tree}
              location={location}
              mode={mode}
              category={category}
              searched={searched}
              hasVisibleFolders={folderCards.length > 0}
              fetched={fetched}
              filtered={filtered}
              loadFailed={loadFailed}
              viewOnly={viewOnly}
              armedId={armedId}
              openMenuId={openMenuId}
              usedIds={usedIds}
              openDesignId={openDesignId}
              onPick={onPick}
              onQuickPlace={onQuickPlace}
              onSaved={replaceAsset}
              onRefresh={refresh}
              onDeleted={removeFromList}
              onMenuOpenChange={setOpenMenuId}
            />
          </div>
        </div>
      )}

      {canManageFolders && (
        <>
          <FolderNameDialog
            mode="create"
            open={creatingFolder}
            onClose={() => setCreatingFolder(false)}
            onSubmit={handleCreateFolder}
          />
          <FolderNameDialog
            mode="rename"
            initialName={renamingFolder?.name ?? ''}
            open={Boolean(renamingFolder)}
            onClose={() => setRenamingFolder(null)}
            onSubmit={handleRenameFolder}
          />
          <MoveFolderDialog
            folder={movingFolder}
            tree={tree}
            onClose={() => setMovingFolder(null)}
            onMove={handleMoveFolder}
          />
          <DeleteFolderDialog
            folder={deletingFolder}
            onClose={() => setDeletingFolder(null)}
            onConfirm={handleDeleteFolder}
          />
        </>
      )}
    </div>
  )
}
