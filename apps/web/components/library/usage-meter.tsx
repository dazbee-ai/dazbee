'use client'

// The Studio usage meter in the sidebar footer (`mocks/01-home` & `mocks/04-board`):
// Expanded: ruler ticks at 10% intervals + cobalt fill bar + square handle (`0%`..`100%`).
// Compact (84px rail): 68×60px tile with 22×22px circular SVG progress ring + DM Mono percentage.
import Link from 'next/link'

import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

const RING_CIRCUMFERENCE = 2 * Math.PI * 8.5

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
  const clamped = Math.min(100, Math.max(0, Math.round(percentUsed)))
  const shortPct = `${clamped}%`

  if (compact) {
    const filled = Math.round((clamped / 100) * RING_CIRCUMFERENCE)
    const rest = Math.ceil(RING_CIRCUMFERENCE)
    return (
      <Link
        href={href}
        data-testid="usage-meter"
        aria-label={format(t.library.sidebar.usageAria, { n: clamped })}
        title={format(t.library.sidebar.percentUsed, { n: clamped })}
        className="studio-ghost flex h-12 w-13.5 flex-col items-center justify-center gap-0.75 rounded-[0.6875rem] text-muted"
      >
        <svg width="19" height="19" viewBox="0 0 22 22" aria-hidden>
          <circle cx="11" cy="11" r="8.5" fill="none" stroke="var(--line)" strokeWidth="3" />
          <circle
            cx="11"
            cy="11"
            r="8.5"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="3"
            strokeDasharray={`${filled} ${rest}`}
            transform="rotate(-90 11 11)"
            strokeLinecap="round"
          />
        </svg>
        <span className="font-mono text-[0.59375rem] leading-none tabular-nums">{shortPct}</span>
      </Link>
    )
  }

  return (
    <Link
      href={href}
      data-testid="usage-meter"
      className="studio-ghost mx-0.5 mb-2 flex flex-col gap-1.5 rounded-[0.625rem] bg-cur p-2.5 text-text"
    >
      <div className="flex items-center justify-between text-[0.75rem]">
        <span>{t.library.sidebar.usage}</span>
        <span className="font-mono text-[0.6875rem] text-text tabular-nums">
          {format(t.library.sidebar.percentUsed, { n: clamped })}
        </span>
      </div>
      <div
        role="img"
        aria-label={format(t.library.sidebar.usageAria, { n: clamped })}
        className="relative mt-0.5 h-6.5"
      >
        <span
          aria-hidden
          className="absolute inset-x-0 top-1 h-1.5"
          style={{
            backgroundImage: 'repeating-linear-gradient(90deg, var(--line-strong) 0 1px, transparent 1px 10%)',
            backgroundSize: '100% 6px',
          }}
        />
        <span aria-hidden className="absolute inset-x-0 top-2.5 border-t border-line-strong" />
        <span
          aria-hidden
          className="absolute start-0 top-2.25 h-0.75 bg-accent transition-[width] duration-[var(--chrome)] ease-[var(--ease-out)]"
          style={{ width: `${clamped}%` }}
        />
        <span
          aria-hidden
          className="absolute top-1.5 -ms-1 size-2.25 border-[1.5px] border-accent bg-bg transition-[inset-inline-start] duration-[var(--chrome)] ease-[var(--ease-out)]"
          style={{ insetInlineStart: `clamp(4px, ${clamped}%, calc(100% - 5px))` }}
        />
        <span aria-hidden className="absolute start-0 top-4.25 font-mono text-[0.5625rem] leading-none text-muted">
          {t.library.sidebar.minPercent}
        </span>
        <span aria-hidden className="absolute end-0 top-4.25 font-mono text-[0.5625rem] leading-none text-muted">
          {t.library.sidebar.maxPercent}
        </span>
      </div>
    </Link>
  )
}
