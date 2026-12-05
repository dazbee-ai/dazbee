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
        className="studio-ghost flex h-[48px] w-[54px] flex-col items-center justify-center gap-[3px] rounded-[11px] text-muted"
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
        <span className="font-mono text-[9.5px] leading-none tabular-nums">{shortPct}</span>
      </Link>
    )
  }

  return (
    <Link
      href={href}
      data-testid="usage-meter"
      className="studio-ghost mx-[2px] mb-[8px] flex flex-col gap-[6px] rounded-[10px] bg-cur p-[10px] text-text"
    >
      <div className="flex items-center justify-between text-[12px]">
        <span>{t.library.sidebar.usage}</span>
        <span className="font-mono text-[11px] text-text tabular-nums">
          {format(t.library.sidebar.percentUsed, { n: clamped })}
        </span>
      </div>
      <div
        role="img"
        aria-label={format(t.library.sidebar.usageAria, { n: clamped })}
        className="relative mt-[2px] h-[26px]"
      >
        <span
          aria-hidden
          className="absolute inset-x-0 top-[4px] h-[6px]"
          style={{
            backgroundImage: 'repeating-linear-gradient(90deg, var(--line-strong) 0 1px, transparent 1px 10%)',
            backgroundSize: '100% 6px',
          }}
        />
        <span aria-hidden className="absolute inset-x-0 top-[10px] border-t border-line-strong" />
        <span
          aria-hidden
          className="absolute start-0 top-[9px] h-[3px] bg-accent transition-[width] duration-[var(--chrome)] ease-[var(--ease-out)]"
          style={{ width: `${clamped}%` }}
        />
        <span
          aria-hidden
          className="absolute top-[6px] -ms-[4px] size-[9px] border-[1.5px] border-accent bg-bg transition-[inset-inline-start] duration-[var(--chrome)] ease-[var(--ease-out)]"
          style={{ insetInlineStart: `clamp(4px, ${clamped}%, calc(100% - 5px))` }}
        />
        <span aria-hidden className="absolute start-0 top-[17px] font-mono text-[9px] leading-none text-muted">
          {t.library.sidebar.minPercent}
        </span>
        <span aria-hidden className="absolute end-0 top-[17px] font-mono text-[9px] leading-none text-muted">
          {t.library.sidebar.maxPercent}
        </span>
      </div>
    </Link>
  )
}
