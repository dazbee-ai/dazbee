'use client'

// This month's usage in the sidebar, as the mocks draw it, opening Usage and billing: in the full
// sidebar a card with the percentage and a ruler meter (ticks every 10%, a cobalt fill and a square
// handle, 0% and 100% under it); in the rail a 68 × 60 tile with a ring and the percentage. Percentages
// only, never money.
import Link from 'next/link'

import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

/** The ring's radius in its 22 × 22 box, and the length round it. */
const RING_R = 8.5
const RING_LENGTH = 2 * Math.PI * RING_R

/** A percentage of usage as the meter shows it: whole, from 0 to 100. */
export const shownPercent = (percent: number) =>
  Number.isFinite(percent) ? Math.min(100, Math.max(0, Math.round(percent))) : 0

export function UsageMeter({
  percentUsed,
  href,
  compact = false,
}: {
  percentUsed: number
  href: string
  compact?: boolean
}) {
  const t = useMessages()
  const n = shownPercent(percentUsed)
  const short = `${n}%`
  const aria = format(t.library.sidebar.usageAria, { n })

  if (compact)
    return (
      <Link
        href={href}
        data-testid="usage-meter"
        aria-label={aria}
        title={format(t.library.sidebar.percentUsed, { n })}
        className="studio-ghost flex h-15 w-17 flex-col items-center justify-center gap-1 rounded-[0.875rem] text-muted"
      >
        <svg viewBox="0 0 22 22" aria-hidden className="size-5.5">
          <circle cx="11" cy="11" r={RING_R} fill="none" strokeWidth="3" className="stroke-line" />
          <circle
            cx="11"
            cy="11"
            r={RING_R}
            fill="none"
            strokeWidth="3"
            strokeDasharray={`${(n / 100) * RING_LENGTH} ${RING_LENGTH}`}
            strokeLinecap="round"
            transform="rotate(-90 11 11)"
            className="stroke-accent transition-[stroke-dasharray] duration-[var(--chrome)] ease-[var(--ease-out)]"
          />
        </svg>
        <span className="font-mono text-[0.625rem] leading-none tabular-nums">{short}</span>
      </Link>
    )

  return (
    <Link
      href={href}
      data-testid="usage-meter"
      className="mx-1 mb-2.5 flex shrink-0 flex-col gap-2 rounded-xl bg-cur p-3 text-text transition-colors duration-[var(--chrome-fast)] ease-[var(--ease-out)] hover:bg-hover"
    >
      <span className="flex items-center justify-between text-ctl-sm">
        <span>{t.library.sidebar.usage}</span>
        <span className="font-mono text-label tabular-nums">{format(t.library.sidebar.percentUsed, { n })}</span>
      </span>
      <span role="img" aria-label={aria} className="relative mt-0.5 block h-5.5">
        <span
          aria-hidden
          className="absolute inset-x-0 top-1 h-1.5 bg-[repeating-linear-gradient(to_right,var(--line-strong)_0_1px,transparent_1px_10%)] rtl:-scale-x-100"
        />
        <span aria-hidden className="absolute inset-x-0 top-2.5 border-t border-line-strong" />
        <span
          aria-hidden
          className="absolute start-0 top-2.25 h-0.75 bg-accent transition-[width] duration-[var(--chrome)] ease-[var(--ease-out)]"
          style={{ width: `${n}%` }}
        />
        <span
          aria-hidden
          className="absolute top-1.5 -ms-1 size-2.25 border-[1.5px] border-accent bg-bg transition-[inset-inline-start] duration-[var(--chrome)] ease-[var(--ease-out)]"
          style={{ insetInlineStart: `${n}%` }}
        />
        <span aria-hidden className="absolute start-0 top-3.25 font-mono text-[0.5625rem] text-muted">
          {t.library.sidebar.minPercent}
        </span>
        <span aria-hidden className="absolute end-0 top-3.25 font-mono text-[0.5625rem] text-muted">
          {t.library.sidebar.maxPercent}
        </span>
      </span>
    </Link>
  )
}
