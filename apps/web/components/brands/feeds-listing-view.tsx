'use client'

// Listing view for Brand Home Feeds: header actions, empty state, search filter, and table.
import type { FeedSummary } from '@dazbee/schema'

import { PageHead } from '@/components/library/page-head.tsx'
import { SortMenu } from '@/components/library/pick-menu.tsx'
import { Button } from '@/components/ui/button.tsx'
import { EmptyState, NoMatch } from '@/components/ui/empty-state.tsx'
import { MagnifyingGlassIcon, PlusIcon, UploadSimpleIcon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

import type { FeedDeleteTarget } from './delete-feed-dialog.tsx'
import { FeedsListTable } from './feeds-list-table.tsx'

export function FeedsListingView({
  feeds,
  visible,
  canEdit,
  pending,
  busy,
  loadingId,
  sort,
  query,
  error,
  onSortChange,
  onQueryChange,
  onUploadCsv,
  onCreateBlank,
  onOpen,
  onRename,
  onClone,
  onRequestDelete,
}: {
  feeds: readonly FeedSummary[]
  visible: readonly FeedSummary[]
  canEdit: boolean
  pending: boolean
  busy: boolean
  loadingId: string | null
  sort: string
  query: string
  error: string | null
  onSortChange: (sort: string) => void
  onQueryChange: (query: string) => void
  onUploadCsv: () => void
  onCreateBlank: () => void
  onOpen: (feedId: string) => void
  onRename: (feed: FeedSummary, nextName: string) => Promise<void>
  onClone: (feed: FeedSummary) => Promise<void>
  onRequestDelete: (target: FeedDeleteTarget) => void
}) {
  const t = useMessages()
  const v = t.editor.variantsUi
  return (
    <>
      <PageHead title={t.home.feeds} {...(feeds.length ? { meta: String(feeds.length) } : {})}>
        {feeds.length > 0 && (
          <SortMenu
            label={v.sortBy}
            picked={sort}
            orders={[
              { value: 'recent', label: v.recent },
              { value: 'name', label: v.alphabetical },
            ]}
            onPick={onSortChange}
          />
        )}
        {canEdit && feeds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="outline" size="lg" disabled={pending} onClick={onUploadCsv}>
              <UploadSimpleIcon size={18} aria-hidden />
              {busy ? v.loading : v.uploadCsv}
            </Button>
            <Button variant="primary" size="lg" disabled={pending} onClick={onCreateBlank}>
              <PlusIcon size={18} aria-hidden />
              {v.newFeed}
            </Button>
          </div>
        )}
      </PageHead>
      <p className="-mt-2 text-small text-muted">{v.feedIntro}</p>
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-small text-danger"
        >
          {error}
        </div>
      )}
      {feeds.length === 0 ? (
        <EmptyState
          art="feeds"
          title={v.noFeedsTitle}
          line={canEdit ? v.noFeedsBody : v.emptyFeeds}
          artClassName="h-72 w-111 max-w-full"
          className="mt-4 px-4 pt-6 pb-4 [&_h2]:mt-5 [&_h2]:text-heading-lg [&_p]:max-w-115 [&_p]:text-ctl"
          action={
            canEdit && (
              <Button variant="primary" size="lg" disabled={pending} onClick={onUploadCsv}>
                <UploadSimpleIcon size={16} aria-hidden />
                {busy ? v.loading : v.uploadCsv}
              </Button>
            )
          }
          secondary={
            canEdit && (
              <Button variant="outline" size="lg" disabled={pending} onClick={onCreateBlank}>
                <PlusIcon size={16} aria-hidden />
                {v.newFeed}
              </Button>
            )
          }
        />
      ) : (
        <div className="flex min-w-0 flex-col gap-3">
          <label className="flex h-11 w-full max-w-sm items-center gap-2.5 rounded-row border border-line bg-side px-3.5 text-muted focus-within:border-accent">
            <MagnifyingGlassIcon size={16} className="shrink-0" aria-hidden />
            <input
              type="search"
              name="feed-search"
              aria-label={v.searchFeeds}
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={v.searchFeeds}
              className="min-w-0 flex-1 bg-transparent text-ctl-sm text-text outline-none"
            />
          </label>
          {visible.length === 0 ? (
            <NoMatch query={query.trim()} />
          ) : (
            <FeedsListTable
              feeds={visible}
              canEdit={canEdit}
              loadingId={loadingId}
              busy={pending}
              onOpen={onOpen}
              onRename={onRename}
              onClone={onClone}
              onDelete={(feed) =>
                onRequestDelete({
                  id: feed.id,
                  name: feed.name,
                  rowCount: feed.rowCount,
                  variableCount: feed.variableCount,
                })
              }
            />
          )}
        </div>
      )}
    </>
  )
}
