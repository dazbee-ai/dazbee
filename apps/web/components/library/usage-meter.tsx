'use client'

// Compact ring in the rail, a labelled progress bar in the expanded sidebar.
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
      className="mb-2 flex shrink-0 flex-col gap-3 rounded-row p-3 text-text transition-colors duration-[var(--chrome-fast)] ease-[var(--ease-out)] hover:bg-hover"
    >
      <span className="flex items-center justify-between text-ctl-sm leading-none">
        <span className="font-medium">{t.library.sidebar.usage}</span>
        <span className="font-mono text-label text-muted tabular-nums">
          {format(t.library.sidebar.percentUsed, { n })}
        </span>
      </span>
      <span role="img" aria-label={aria} className="block h-1.5 overflow-hidden rounded-full bg-line">
        <span className="block h-full rounded-full bg-accent" style={{ width: String(n) + '%' }} />
      </span>
    </Link>
  )
}
