'use client'

// Bespoke Studio error graphic and recovery states when a connected Brand Feed is removed or unreachable.
import { Button } from '@/components/ui/button.tsx'
import { ArrowsClockwiseIcon, RowsIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import type { FeedIssue } from '@/lib/feeds-client.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { palette } from '@/lib/studio-stamps.ts'

/** Hand-drawn Studio illustration of a disconnected feed table with an alert badge. */
export function FeedMissingArt({
  issue = 'missing',
  scene = false,
  className,
}: {
  issue?: FeedIssue
  scene?: boolean
  className?: string
}) {
  const spot = issue === 'missing' ? palette.coral : palette.gold
  const badgeTint = issue === 'missing' ? palette.red : palette.gold
  return (
    <svg
      aria-hidden
      data-art="feed-missing"
      viewBox={scene ? '-32 -8 164 90' : '0 0 100 68'}
      fill="none"
      stroke="var(--text)"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('block shrink-0 overflow-visible', className)}
    >
      {scene && (
        <g strokeWidth="1.25" opacity="0.72">
          <path d="M-26 56C-18 38 -3 56 -12 60C-21 63 -18 44 2 48M94 28C114 32 124 6 109 10C100 13 111 31 121 15" />
          <path d="M-12 20q7 0 8-9 0 8 8 9-8 0-8 8-1-8-8-8M100 58l5-9 6 8Z" fill={spot} stroke="none" />
        </g>
      )}
      <g strokeWidth={scene ? 2 : 2.25}>
        {/* Offset warm colour spot behind the feed table header */}
        <path d="M13 14L75 10L77 23L14 27Z" fill={spot} fillOpacity="0.82" stroke="none" />
        {/* Soft table body fill so it reads cleanly on dark and light surfaces */}
        <path d="M12 52L10 13L76 9L78 36L56 50Z" fill="var(--card)" fillOpacity="0.65" stroke="none" />
        {/* Outer table contour (open cleanly near the alert badge) */}
        <path d="M56 50L12 52L10 13L76 9L78 31" />
        {/* Header rule & column divider */}
        <path d="M11 24L76 20" />
        <path d="M35 23L36 51" strokeOpacity="0.55" />
        {/* Header & row skeleton strokes */}
        <path d="M18 18H29M42 17H56M64 16H69" strokeWidth={scene ? 1.75 : 2} />
        <path d="M18 33H29M43 32H61" strokeOpacity="0.65" />
        <path d="M18 43H28M43 42H54" strokeOpacity="0.45" />
        {/* Small snap-away spark lines by the top-right corner */}
        <path d="M84 15L91 12M86 22L94 22" strokeWidth="1.75" strokeOpacity="0.7" />
        {/* Overlapping alert badge with clean card knockout */}
        <circle cx="76" cy="46" r="15.5" fill="var(--card)" stroke="none" />
        <circle cx="76" cy="46" r="13" fill={badgeTint} fillOpacity="0.2" stroke="none" />
        <circle cx="76" cy="46" r="13.5" stroke={badgeTint} strokeWidth="2.1" />
        <path d="M76 39.5V47" stroke={badgeTint} strokeWidth="2.5" />
        <circle cx="76" cy="52" r="1.4" fill={badgeTint} stroke="none" />
      </g>
    </svg>
  )
}

export function FeedUnavailable({
  issue,
  layout,
  canEdit = true,
  busy = false,
  hint,
  onChooseFeed,
  onDisconnect,
  onRetry,
  className,
}: {
  issue: FeedIssue
  layout: 'compact' | 'stage' | 'banner'
  canEdit?: boolean
  busy?: boolean
  hint?: string
  onChooseFeed?: () => void
  onDisconnect?: () => void
  onRetry?: () => void
  className?: string
}) {
  const v = useMessages().editor.variantsUi
  const title = issue === 'missing' ? v.feedRemovedTitle : v.feedErrorTitle
  const body = hint ?? (issue === 'missing' ? v.feedRemovedBody : v.feedErrorBody)

  if (layout === 'banner') {
    return (
      <div
        role="status"
        data-testid="feed-unavailable-banner"
        className={cn(
          'flex flex-wrap items-center gap-3 rounded-xl border border-danger/30 bg-danger/6 px-4 py-3 text-start',
          className,
        )}
      >
        <FeedMissingArt issue={issue} className="h-10 w-14 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="text-label font-semibold text-text">{title}</p>
          <p className="text-tiny text-muted">{body}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {issue === 'error' && onRetry && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={onRetry} className="active:scale-[0.97]">
              <ArrowsClockwiseIcon size={13} className={busy ? 'animate-spin' : undefined} aria-hidden />
              {v.tryAgain}
            </Button>
          )}
          {canEdit && onChooseFeed && (
            <Button size="sm" variant="accent" disabled={busy} onClick={onChooseFeed} className="active:scale-[0.97]">
              <RowsIcon size={13} aria-hidden />
              {v.chooseAnotherFeed}
            </Button>
          )}
          {canEdit && onDisconnect && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={onDisconnect} className="active:scale-[0.97]">
              {v.detach}
            </Button>
          )}
        </div>
      </div>
    )
  }

  if (layout === 'compact') {
    return (
      <div
        role="status"
        data-testid="feed-unavailable-card"
        className={cn(
          'flex flex-col items-center gap-2.5 rounded-xl border border-line bg-field/65 px-4 py-5 text-center',
          className,
        )}
      >
        <FeedMissingArt issue={issue} className="h-18 w-27" />
        <div className="flex flex-col gap-1">
          <p className="text-label font-semibold text-text">{title}</p>
          <p className="text-tiny leading-relaxed text-balance text-muted">{body}</p>
        </div>
        {(onChooseFeed || onDisconnect || onRetry) && (
          <div className="mt-1 flex w-full flex-col gap-1.5">
            {issue === 'error' && onRetry ? (
              <Button
                size="sm"
                variant="accent"
                disabled={busy}
                onClick={onRetry}
                className="w-full active:scale-[0.97]"
              >
                <ArrowsClockwiseIcon size={13} className={busy ? 'animate-spin' : undefined} aria-hidden />
                {v.tryAgain}
              </Button>
            ) : (
              canEdit &&
              onChooseFeed && (
                <Button
                  size="sm"
                  variant="accent"
                  disabled={busy}
                  onClick={onChooseFeed}
                  className="w-full active:scale-[0.97]"
                >
                  <RowsIcon size={13} aria-hidden />
                  {v.chooseAnotherFeed}
                </Button>
              )
            )}
            {issue === 'error' && canEdit && onChooseFeed && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={onChooseFeed}
                className="w-full active:scale-[0.97]"
              >
                {v.chooseAnotherFeed}
              </Button>
            )}
            {canEdit && onDisconnect && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={onDisconnect}
                className="w-full active:scale-[0.97]"
              >
                {v.detach}
              </Button>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      role="status"
      data-testid="feed-unavailable-stage"
      className={cn(
        'flex h-full min-h-72 flex-col items-center justify-center gap-3 px-6 py-10 text-center text-balance',
        className,
      )}
    >
      <FeedMissingArt issue={issue} scene className="h-40 w-68 max-w-full" />
      <div className="flex max-w-96 flex-col gap-1.5">
        <h2 className="font-display text-heading font-semibold tracking-[-0.02em] text-text">{title}</h2>
        <p className="text-small leading-relaxed text-muted">{body}</p>
      </div>
      {(onChooseFeed || onDisconnect || onRetry) && (
        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2">
          {issue === 'error' && onRetry && (
            <Button size="md" variant="accent" disabled={busy} onClick={onRetry} className="active:scale-[0.97]">
              <ArrowsClockwiseIcon size={14} className={busy ? 'animate-spin' : undefined} aria-hidden />
              {v.tryAgain}
            </Button>
          )}
          {canEdit && onChooseFeed && (
            <Button
              size="md"
              variant={issue === 'error' ? 'secondary' : 'accent'}
              disabled={busy}
              onClick={onChooseFeed}
              className="active:scale-[0.97]"
            >
              <RowsIcon size={14} aria-hidden />
              {v.chooseAnotherFeed}
            </Button>
          )}
          {canEdit && onDisconnect && (
            <Button
              size="md"
              variant="secondary"
              disabled={busy}
              onClick={onDisconnect}
              className="active:scale-[0.97]"
            >
              {v.detach}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
