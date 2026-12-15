'use client'

// Native modal confirmation before permanently deleting a Brand Feed.
import { useEffect, useId, useRef, useState } from 'react'

import { Button } from '@/components/ui/button.tsx'
import { RowsIcon, TrashIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, SECTION_TITLE } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export interface FeedDeleteTarget {
  id: string
  name: string
  rowCount: number
  variableCount: number
}

export function DeleteFeedDialog({
  feed,
  onClose,
  onConfirm,
}: {
  feed: FeedDeleteTarget | null
  onClose: () => void
  onConfirm: (feedId: string) => Promise<void>
}) {
  const v = useMessages().editor.variantsUi
  const titleId = useId()
  const descId = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const pressedOutside = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (feed) {
      setError(null)
      if (!dialog.open) dialog.showModal()
      cancelRef.current?.focus()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [feed])

  const handleConfirm = async () => {
    if (!feed || busy) return
    setBusy(true)
    setError(null)
    try {
      await onConfirm(feed.id)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : v.loadError)
    } finally {
      setBusy(false)
    }
  }

  const isOutside = (e: React.PointerEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (!dialog) return false
    const rect = dialog.getBoundingClientRect()
    return e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      data-testid="delete-feed-dialog"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      onPointerDown={(e) => {
        pressedOutside.current = isOutside(e)
      }}
      onPointerUp={(e) => {
        if (!busy && pressedOutside.current && isOutside(e)) onClose()
        pressedOutside.current = false
      }}
      className={cn(
        'm-auto w-[min(92vw,27rem)] overflow-hidden rounded-[1.25rem] border border-line-strong bg-card p-0 text-text shadow-2xl',
        '[&:modal]:overscroll-contain backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-black/55 backdrop:backdrop-blur-[2px]',
        feed && 'modal-in',
      )}
    >
      {feed && (
        <div className="flex flex-col gap-4 p-6">
          <div className="flex items-start justify-between gap-3">
            <span
              aria-hidden
              className="grid size-11 shrink-0 place-items-center rounded-xl border border-danger/25 bg-danger/10 text-danger"
            >
              <TrashIcon size={20} />
            </span>
            <button
              type="button"
              aria-label={v.cancel}
              disabled={busy}
              onClick={onClose}
              className={cn(
                'grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-text disabled:opacity-40',
                FOCUS_RING,
              )}
            >
              <XIcon size={15} aria-hidden />
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <h1 id={titleId} className={cn(SECTION_TITLE, 'text-balance [overflow-wrap:anywhere]')}>
              {format(v.deleteFeedTitle, { name: feed.name })}
            </h1>
            <div id={descId} className="flex flex-col gap-1.5 text-small leading-relaxed text-muted">
              <p>{v.deleteFeedBody}</p>
              <p>{v.deleteFeedSafeNote}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-line bg-side px-3 py-2 text-tiny text-muted">
            <RowsIcon size={14} className="shrink-0 text-subtle" aria-hidden />
            <span className="truncate font-medium text-text">{feed.name}</span>
            <span aria-hidden className="text-subtle">
              ·
            </span>
            <span className="shrink-0 tabular-nums">
              {format(feed.rowCount === 1 ? v.variantCountOne : v.variantCountMany, { count: feed.rowCount })} ·{' '}
              {format(feed.variableCount === 1 ? v.columnCountOne : v.columnCountMany, {
                count: feed.variableCount,
              })}
            </span>
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-tiny text-danger">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
            <Button
              ref={cancelRef}
              variant="secondary"
              size="md"
              disabled={busy}
              onClick={onClose}
              className="active:scale-[0.97]"
            >
              {v.cancel}
            </Button>
            <Button
              variant="danger"
              size="md"
              disabled={busy}
              data-testid="confirm-delete-feed"
              onClick={() => void handleConfirm()}
              className="active:scale-[0.97]"
            >
              {busy ? v.deletingFeed : v.deleteAction}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  )
}
