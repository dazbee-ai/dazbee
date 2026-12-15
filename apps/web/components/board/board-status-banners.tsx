'use client'

// Floating status, snapshot arrival, session-ended, and error banners on the Board canvas.
import { Button } from '@/components/ui/button.tsx'
import { CameraIcon, WarningCircleIcon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

export function BoardStatusBanners({
  arrivedSnapshot,
  onShowSnapshot,
  endReason,
  error,
  aiNotice,
}: {
  arrivedSnapshot: { takeId: string; pageId: string } | null
  onShowSnapshot: () => void
  endReason: 'deleted' | 'replaced' | 'tabTooOld' | 'denied' | null
  error: string | null
  aiNotice: string | null
}) {
  const b = useMessages().board
  return (
    <>
      {arrivedSnapshot && (
        <div
          role="status"
          data-testid="board-snapshot-arrived"
          className="toast-in absolute inset-x-0 top-17 z-30 mx-auto flex w-fit items-center gap-2.5 rounded-full border border-line-strong bg-bg py-1.5 ps-3 pe-1.5 text-small text-text"
        >
          <CameraIcon size={14} aria-hidden className="text-accent-text" />
          <span>{b.makeEditable.snapshotArrived}</span>
          <button
            type="button"
            onClick={onShowSnapshot}
            className="studio-btn inline-flex h-6.5 cursor-pointer items-center rounded-full bg-accent-solid px-2.5 text-caption font-semibold text-on-accent hover:bg-accent-solid-hover"
          >
            {b.makeEditable.showSnapshot}
          </button>
        </div>
      )}

      {endReason && (
        <div
          role="alert"
          className="absolute inset-x-0 top-16 z-30 mx-auto flex w-fit items-center gap-3 rounded-full border border-danger/40 bg-bg px-4 py-2 text-small text-text"
        >
          <WarningCircleIcon size={16} aria-hidden className="text-danger" />
          <span>{b.ended[endReason]}</span>
          <Button
            variant="secondary"
            size="md"
            className="h-7 rounded-full px-3 text-caption"
            onClick={() => window.location.reload()}
          >
            {b.ended.reload}
          </Button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="absolute inset-x-0 bottom-20 z-30 mx-auto w-fit rounded-full border border-danger/40 bg-bg px-4 py-1.5 text-small text-danger"
        >
          {error}
        </div>
      )}

      {aiNotice && (
        <div
          role="status"
          className="absolute inset-x-0 top-16 z-30 mx-auto w-fit rounded-full border border-line-strong bg-bg px-4 py-1.5 text-small text-text"
        >
          {aiNotice}
        </div>
      )}
    </>
  )
}
