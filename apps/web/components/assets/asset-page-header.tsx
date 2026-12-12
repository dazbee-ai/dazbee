'use client'

// Page-mode header bar for AssetBrowser: aligns the Assets heading (h1 on Brand Assets, h2 on a
// Project page) with expandable search, filter/sort popover, and the Upload action
// so Brand Assets and Project Assets match the Projects and Designs headers.
import { type ReactNode, useState } from 'react'

import type { AssetSummary } from '@dazbee/schema'

import { AssetFilterPopover, UploadButton } from '@/components/editor/flyouts/asset-upload-box.tsx'
import { Button, buttonStyles } from '@/components/ui/button.tsx'
import { Field } from '@/components/ui/field.tsx'
import { FolderIcon, FolderPlusIcon, MagnifyingGlassIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, PAGE_TITLE, SECTION_TITLE } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import type { AssetSort } from '@/lib/editor/asset-filter.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import type { AssetUploadOwner } from '@/lib/upload-asset.ts'

export interface AssetPageHeaderConfig {
  title: string
  headingId?: string
  level?: 'h1' | 'h2'
}

export function AssetPageHeader({
  header,
  breadcrumb,
  workspaceId,
  brandId,
  owner,
  scopeSwitch,
  query,
  onQuery,
  sort,
  onSort,
  anyAi,
  madeWithAi,
  onMadeWithAi,
  viewOnly,
  showControls,
  canCreateFolder = false,
  canUpload = true,
  onNewFolder,
  onFiles,
  onUrlAdded,
}: {
  header: AssetPageHeaderConfig
  breadcrumb?: ReactNode
  workspaceId: string
  brandId: string
  owner?: AssetUploadOwner | undefined
  scopeSwitch?: ReactNode
  query: string
  onQuery: (value: string) => void
  sort: AssetSort
  onSort: (sort: AssetSort) => void
  anyAi: boolean
  madeWithAi: boolean
  onMadeWithAi: (value: boolean) => void
  viewOnly: boolean
  showControls: boolean
  canCreateFolder?: boolean
  canUpload?: boolean
  onNewFolder?: () => void
  onFiles: (files: File[]) => void
  onUrlAdded: (asset: AssetSummary) => void
}) {
  const t = useMessages().editor.assetLibrary
  const [searchOpen, setSearchOpen] = useState(false)
  const level = header.level ?? 'h1'
  const filterActive = sort !== 'newest' || madeWithAi

  const closeSearch = () => {
    onQuery('')
    setSearchOpen(false)
  }

  return (
    <div className="flex flex-col">
      {breadcrumb}
      <div className={cn('flex flex-wrap items-center gap-4', level === 'h1' ? 'min-h-11.5' : 'gap-2')}>
        {level === 'h1' ? (
          <h1 id={header.headingId} className={PAGE_TITLE}>
            {header.title}
          </h1>
        ) : (
          <h2 id={header.headingId} className={cn(SECTION_TITLE, 'me-1')}>
            {header.title}
          </h2>
        )}

        {scopeSwitch}

        <div className="flex-1" />

        <div className="flex items-center gap-1">
          {showControls &&
            (searchOpen || query.length > 0 ? (
              <div className="relative flex items-center">
                <MagnifyingGlassIcon
                  aria-hidden
                  className="pointer-events-none absolute inset-s-3.5 size-4 text-muted"
                />
                <Field
                  name="asset-search"
                  type="search"
                  value={query}
                  onChange={(event) => onQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') closeSearch()
                  }}
                  placeholder={t.searchAssets}
                  aria-label={t.search}
                  autoFocus
                  className="w-56 rounded-row ps-10 pe-10 text-ctl-sm [&::-webkit-search-cancel-button]:hidden"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t.done}
                  onClick={closeSearch}
                  className="absolute inset-e-1.5 size-8 px-0"
                >
                  <XIcon aria-hidden className="size-3.5" />
                </Button>
              </div>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                aria-label={t.search}
                onClick={() => setSearchOpen(true)}
                className="size-11"
              >
                <MagnifyingGlassIcon aria-hidden className="size-4.5" />
              </Button>
            ))}

          {showControls && (
            <AssetFilterPopover
              workspaceId={workspaceId}
              brandId={brandId}
              owner={owner}
              sort={sort}
              onSort={onSort}
              anyAi={anyAi}
              madeWithAi={madeWithAi}
              onMadeWithAi={onMadeWithAi}
              viewOnly={viewOnly || !canUpload}
              onUrlAdded={onUrlAdded}
              iconSize={18}
              triggerClassName={cn(
                buttonStyles({ variant: 'ghost', size: 'icon', className: 'size-11' }),
                filterActive && 'bg-accent-soft text-accent-text hover:bg-accent-soft hover:text-accent-text',
              )}
            />
          )}

          {!viewOnly && canCreateFolder && onNewFolder && (
            <Button
              variant="secondary"
              size="lg"
              data-testid="new-folder-button"
              onClick={onNewFolder}
              className="ms-1 ps-3.5"
            >
              <FolderIcon aria-hidden className="size-4" />
              {t.folders.newFolder}
            </Button>
          )}

          {!viewOnly && canUpload && (
            <UploadButton
              iconSize={16}
              className={cn(buttonStyles({ variant: 'primary', size: 'lg', className: 'ms-1 ps-3.5' }), FOCUS_RING)}
              label={t.uploadShort}
              onFiles={onFiles}
            />
          )}
        </div>
      </div>
    </div>
  )
}

export function AssetCompactToolbar({
  isPage,
  showFilter,
  workspaceId,
  brandId,
  owner,
  breadcrumb,
  query,
  onQuery,
  sort,
  onSort,
  anyAi,
  madeWithAi,
  onMadeWithAi,
  viewOnly,
  canCreateFolder = false,
  canUpload = true,
  onNewFolder,
  onFiles,
  onUrlAdded,
}: {
  isPage: boolean
  showFilter: boolean
  workspaceId: string
  brandId: string
  owner?: AssetUploadOwner | undefined
  breadcrumb?: ReactNode
  query: string
  onQuery: (value: string) => void
  sort: AssetSort
  onSort: (sort: AssetSort) => void
  anyAi: boolean
  madeWithAi: boolean
  onMadeWithAi: (value: boolean) => void
  viewOnly: boolean
  canCreateFolder?: boolean
  canUpload?: boolean
  onNewFolder?: () => void
  onFiles: (files: File[]) => void
  onUrlAdded: (asset: AssetSummary) => void
}) {
  const t = useMessages().editor.assetLibrary
  const f = t.folders
  return (
    <>
      {breadcrumb}

      <div className={cn('flex flex-wrap items-center gap-2', !isPage && 'flex-nowrap gap-1.5')}>
        <label
          className={cn(
            'flex h-9 min-w-0 items-center gap-2 rounded-lg border border-line bg-bg px-3 focus-within:border-accent',
            isPage ? 'w-64 max-w-full' : 'flex-1',
          )}
        >
          <MagnifyingGlassIcon size={14} aria-hidden className="shrink-0 text-subtle" />
          <input
            name="asset-search"
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            aria-label={t.search}
            placeholder={t.searchAssets}
            className="h-full min-w-0 flex-1 bg-transparent text-small outline-none placeholder:text-subtle [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label={t.done}
              onClick={() => onQuery('')}
              className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-md text-subtle hover:bg-hover hover:text-text"
            >
              <XIcon size={11} aria-hidden />
            </button>
          )}
        </label>

        {isPage && <div className="flex-1" />}

        {showFilter && (
          <AssetFilterPopover
            workspaceId={workspaceId}
            brandId={brandId}
            owner={owner}
            sort={sort}
            onSort={onSort}
            anyAi={anyAi}
            madeWithAi={madeWithAi}
            onMadeWithAi={onMadeWithAi}
            viewOnly={viewOnly || !canUpload}
            onUrlAdded={onUrlAdded}
          />
        )}

        {!viewOnly && canCreateFolder && onNewFolder && (
          <button
            type="button"
            title={f.newFolder}
            aria-label={f.newFolder}
            data-testid="panel-new-folder-button"
            onClick={onNewFolder}
            className={cn(
              'grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-line bg-bg text-muted transition-colors hover:border-line-strong hover:text-text',
              FOCUS_RING,
            )}
          >
            <FolderPlusIcon size={15} aria-hidden />
          </button>
        )}

        {!viewOnly && canUpload && (
          <UploadButton
            iconOnly={!isPage}
            iconSize={15}
            className={cn(
              isPage
                ? 'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-accent-solid px-3 text-caption font-semibold text-on-accent transition-colors hover:bg-accent-solid-hover'
                : 'grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg bg-accent-solid text-on-accent transition-colors hover:bg-accent-solid-hover',
              FOCUS_RING,
            )}
            label={t.uploadShort}
            onFiles={onFiles}
          />
        )}
      </div>
    </>
  )
}
