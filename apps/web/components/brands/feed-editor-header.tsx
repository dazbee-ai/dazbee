'use client'

// Top action bar and validation banner for `FeedEditorCard`.
import { type FeedDetail, MAX_FEED_ROWS, MAX_FEED_VARIABLES } from '@dazbee/schema'

import { Button } from '@/components/ui/button.tsx'
import { PlusIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export function FeedEditorHeader({
  feed,
  canEdit,
  saving,
  pending,
  dirty,
  notice,
  colorDraft,
  invalidName,
  onNameChange,
  onAddVariable,
  onAddRow,
  onDelete,
  onCancel,
  onSave,
}: {
  feed: FeedDetail
  canEdit: boolean
  saving: boolean
  pending: boolean
  dirty: boolean
  notice: string | null
  colorDraft: 'valid' | 'invalid' | null
  invalidName: boolean
  onNameChange: (name: string) => void
  onAddVariable: () => void
  onAddRow: () => void
  onDelete: () => void
  onCancel: () => void
  onSave: () => void
}) {
  const locale = useLocale()
  const v = useMessages().editor.variantsUi
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-3 px-4 py-3.5">
        <div className="flex min-w-40 flex-1 flex-col">
          <input
            type="text"
            name="feed-name"
            autoFocus={!feed.id}
            onFocus={(e) => {
              if (!feed.id) e.currentTarget.select()
            }}
            maxLength={120}
            placeholder={v.feedName}
            aria-label={v.feedName}
            disabled={!canEdit || pending}
            value={feed.name}
            onChange={(e) => onNameChange(e.target.value)}
            className="h-9 w-full min-w-0 truncate rounded-md border border-transparent bg-transparent px-1.5 font-display text-heading font-semibold tracking-tight text-text outline-none enabled:hover:bg-field focus:border-accent focus:bg-field"
          />
          <span className="flex flex-wrap items-center gap-1.5 px-2 text-label text-muted" role="status">
            {format(feed.rows.length === 1 ? v.variantCountOne : v.variantCountMany, { count: feed.rows.length })} ·{' '}
            {format(feed.variables.length === 1 ? v.columnCountOne : v.columnCountMany, {
              count: feed.variables.length,
            })}
            {notice ? (
              <span className="text-accent-text">· {notice}</span>
            ) : (
              feed.updatedAt && (
                <>
                  {' '}
                  ·{' '}
                  {format(v.updated, {
                    date: new Date(feed.updatedAt).toLocaleDateString(locale, {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                      timeZone: 'UTC',
                    }),
                  })}
                </>
              )
            )}
          </span>
        </div>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="md" disabled={pending || feed.variables.length >= MAX_FEED_VARIABLES} onClick={onAddVariable}>
              <PlusIcon size={15} aria-hidden />
              {v.newColumn}
            </Button>
            <Button
              size="md"
              disabled={pending || !feed.variables.length || feed.rows.length >= MAX_FEED_ROWS}
              onClick={onAddRow}
            >
              <PlusIcon size={15} aria-hidden />
              {v.addRow}
            </Button>
            {feed.id && (
              <>
                <span aria-hidden className="mx-0.5 h-4 w-px bg-line" />
                <Tooltip label={v.deleteAction}>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="hover:text-danger"
                    disabled={pending}
                    aria-label={v.deleteAction}
                    onClick={onDelete}
                  >
                    <TrashIcon size={16} aria-hidden />
                  </Button>
                </Tooltip>
              </>
            )}
            {dirty && (
              <Button variant="ghost" size="md" disabled={pending} onClick={onCancel}>
                {v.cancel}
              </Button>
            )}
            <Button
              size="md"
              variant="accent"
              disabled={pending || (!dirty && !colorDraft) || colorDraft === 'invalid' || invalidName}
              onClick={onSave}
            >
              {saving ? v.saving : v.save}
            </Button>
          </div>
        )}
      </div>
      {canEdit && (colorDraft === 'invalid' || invalidName) && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-2 text-tiny text-warning">
          {colorDraft === 'invalid' && <span role="alert">{v.invalidHex}</span>}
          {invalidName && <span role="alert">{v.invalidName}</span>}
        </div>
      )}
    </>
  )
}
