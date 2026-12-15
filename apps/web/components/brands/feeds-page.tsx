'use client'

// Brand Home Feeds screen: full-width Feeds listing table (with Edit, Rename, Clone, Delete)
// that opens a full-width spreadsheet Feed Editor when editing or creating a feed.
import { type ChangeEvent, useEffect, useRef, useState } from 'react'

import type { FeedDetail, FeedSummary, FeedVariable } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { ArrowLeftIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import {
  createBrandFeed,
  deleteBrandFeed,
  importBrandFeedCsv,
  makeFeedItemId,
  refreshFeedDetail,
  updateBrandFeed,
  useBrandFeeds,
} from '@/lib/feeds-client.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { DeleteFeedDialog, type FeedDeleteTarget } from './delete-feed-dialog.tsx'
import { FeedEditorCard } from './feed-editor-card.tsx'
import { FeedsListingView } from './feeds-listing-view.tsx'

export function BrandFeedsPage({
  workspaceId,
  brandId,
  initialFeeds,
  initialFeed = null,
  canEdit,
}: {
  workspaceId: string
  brandId: string
  initialFeed?: FeedDetail | null
  initialFeeds: readonly FeedSummary[]
  canEdit: boolean
}) {
  const t = useMessages()
  const v = t.editor.variantsUi
  const feeds = useBrandFeeds(workspaceId, brandId, initialFeeds) ?? [...initialFeeds]
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [selected, setSelected] = useState<FeedDetail | null>(initialFeed)
  const original = useRef(initialFeed)
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const locale = useLocale()
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('recent')
  const [dirty, setDirty] = useState(false)
  const [warnings, setWarnings] = useState<string[]>([])
  const [deleteTarget, setDeleteTarget] = useState<FeedDeleteTarget | null>(null)
  const pending = busy || saving || loadingId !== null

  const visible = feeds
    .filter((f) =>
      [f.name, ...f.variables.map((column) => column.name)].some((name) =>
        name.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    )
    .sort((a, b) =>
      sort === 'recent' ? Date.parse(b.updatedAt) - Date.parse(a.updatedAt) : a.name.localeCompare(b.name, locale),
    )

  const confirmDiscard = () => !dirty || window.confirm(v.discard)
  const reset = () => {
    setDirty(false)
    setNotice(null)
    setWarnings([])
    setError(null)
  }

  useEffect(() => {
    if (!dirty) return
    const leave = (e: MouseEvent) => {
      const link = e.target instanceof Element && e.target.closest('a[href]')
      if (
        !link ||
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        e.altKey ||
        link.getAttribute('target') === '_blank'
      )
        return
      if (!window.confirm(v.discard)) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    document.addEventListener('click', leave, true)
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('click', leave, true)
    }
  }, [dirty, v.discard])

  const openFeed = async (feedId: string) => {
    if (pending || !confirmDiscard()) return
    setError(null)
    setLoadingId(feedId)
    try {
      const detail = await refreshFeedDetail(workspaceId, brandId, feedId)
      if (detail) {
        reset()
        original.current = detail
        setSelected(detail)
      } else setError(v.loadError)
    } catch (e) {
      setError(e instanceof Error ? e.message : v.loadError)
    } finally {
      setLoadingId(null)
    }
  }

  const handleCreateBlank = () => {
    if (!confirmDiscard()) return
    reset()
    setDirty(true)
    const column: FeedVariable = { id: makeFeedItemId('v'), name: v.nameColumn, type: 'text' }
    setSelected({
      id: '',
      name: v.newDraft,
      variables: [column],
      rows: [{ id: makeFeedItemId('r'), values: {} }],
      createdAt: '',
      updatedAt: '',
    })
  }

  const handleCsvChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !confirmDiscard()) return
    setError(null)
    setNotice(null)
    setBusy(true)
    try {
      const csv = await file.text()
      const name = file.name.replace(/\.csv$/i, '').trim() || 'Imported CSV'
      const result = await importBrandFeedCsv(workspaceId, brandId, { name, csv, ingestUrls: true })
      reset()
      setQuery('')
      original.current = result.feed
      setSelected(result.feed)
      setWarnings(result.warnings)
      setNotice(format(v.importSummary, { count: result.feed.rows.length }))
    } catch (e) {
      setError(e instanceof Error ? e.message : v.loadError)
    } finally {
      setBusy(false)
    }
  }

  const handleSave = async (next: FeedDetail) => {
    setError(null)
    setSaving(true)
    try {
      const input = { name: next.name, variables: next.variables, rows: next.rows }
      const saved = next.id
        ? await updateBrandFeed(workspaceId, brandId, next.id, {
            ...input,
            ...(next.updatedAt ? { basedOn: next.updatedAt } : {}),
          })
        : await createBrandFeed(workspaceId, brandId, input)
      setDirty(false)
      setQuery('')
      original.current = saved
      setSelected(saved)
      setNotice(v.savedFeed)
    } catch (e) {
      setError(e instanceof Error ? e.message : v.loadError)
    } finally {
      setSaving(false)
    }
  }

  const handleRenameFromList = async (feed: FeedSummary, nextName: string) => {
    setError(null)
    setBusy(true)
    try {
      await updateBrandFeed(workspaceId, brandId, feed.id, { name: nextName })
    } catch (e) {
      setError(e instanceof Error ? e.message : v.loadError)
    } finally {
      setBusy(false)
    }
  }

  const handleCloneFromList = async (feed: FeedSummary) => {
    if (pending) return
    setError(null)
    setLoadingId(feed.id)
    setBusy(true)
    try {
      const detail = await refreshFeedDetail(workspaceId, brandId, feed.id)
      if (!detail) {
        setError(v.loadError)
        return
      }
      const cloneName = format(v.cloneSuffix, { name: detail.name }).slice(0, 120)
      await createBrandFeed(workspaceId, brandId, {
        name: cloneName,
        variables: detail.variables,
        rows: detail.rows.map((r) => ({ id: makeFeedItemId('r'), values: { ...r.values } })),
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : v.loadError)
    } finally {
      setLoadingId(null)
      setBusy(false)
    }
  }

  const handleDelete = async (feedId: string) => {
    setError(null)
    setBusy(true)
    try {
      await deleteBrandFeed(workspaceId, brandId, feedId)
      if (selected?.id === feedId) {
        reset()
        original.current = null
        setSelected(null)
      }
    } finally {
      setBusy(false)
    }
  }

  const closeEditor = () => {
    if (!confirmDiscard()) return
    reset()
    original.current = null
    setSelected(null)
  }

  return (
    <div className={cn('flex min-w-0 flex-col', selected ? 'h-[calc(100dvh-6rem)] min-h-[28rem] gap-3' : 'gap-5')}>
      <input
        ref={fileInputRef}
        name="brand-feeds-csv-upload"
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={handleCsvChange}
      />

      {selected ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <Button variant="ghost" size="md" disabled={pending} onClick={closeEditor} className="-ms-2">
              <ArrowLeftIcon size={16} className="rtl:rotate-180" aria-hidden />
              {v.backFeeds}
            </Button>
          </div>
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-small text-danger"
            >
              {error}
            </div>
          )}
          {warnings.length > 0 && (
            <details className="max-h-36 overflow-auto rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-small text-warning">
              <summary className="cursor-pointer">
                {notice} · {format(v.warningCount, { count: warnings.length })}
              </summary>
              {warnings.map((w, i) => (
                <p key={i} className="break-all">
                  {w}
                </p>
              ))}
            </details>
          )}
          <FeedEditorCard
            key={selected.id}
            workspaceId={workspaceId}
            brandId={brandId}
            feed={selected}
            canEdit={canEdit}
            saving={saving}
            pending={pending}
            dirty={dirty}
            notice={notice}
            onChange={(next) => {
              setDirty(true)
              setSelected(next)
              setNotice(null)
              setError(null)
            }}
            onSave={() => void handleSave(selected)}
            onDelete={() =>
              setDeleteTarget({
                id: selected.id,
                name: selected.name,
                rowCount: selected.rows.length,
                variableCount: selected.variables.length,
              })
            }
            onCancel={() => {
              if (confirmDiscard()) {
                reset()
                setSelected(original.current)
              }
            }}
          />
        </>
      ) : (
        <FeedsListingView
          feeds={feeds}
          visible={visible}
          canEdit={canEdit}
          pending={pending}
          busy={busy}
          loadingId={loadingId}
          sort={sort}
          query={query}
          error={error}
          onSortChange={setSort}
          onQueryChange={setQuery}
          onUploadCsv={() => fileInputRef.current?.click()}
          onCreateBlank={handleCreateBlank}
          onOpen={(id) => void openFeed(id)}
          onRename={handleRenameFromList}
          onClone={handleCloneFromList}
          onRequestDelete={setDeleteTarget}
        />
      )}

      <DeleteFeedDialog feed={deleteTarget} onClose={() => setDeleteTarget(null)} onConfirm={handleDelete} />
    </div>
  )
}
