'use client'

// The Studio ruler usage meter in the sidebar footer: tick marks at 10% intervals, a cobalt fill
// line and square slider handle showing whole-percent monthly AI allowance usage (never dollar cost).
import Link from 'next/link'

import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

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

  if (compact) {
    return (
      <Link
        href={href}
        aria-label={format(t.library.sidebar.usageAria, { n: clamped })}
        title={format(t.library.sidebar.percentUsed, { n: clamped })}
        className="mx-auto grid size-11 place-items-center rounded-card bg-cur text-micro font-medium text-text transition-colors duration-[var(--chrome-fast)] hover:bg-hover"
      >
        <span className="font-mono">{format(t.library.sidebar.percentUsed, { n: clamped }).split(' ')[0]}</span>
      </Link>
    )
  }

  return (
    <Link
      href={href}
      data-testid="usage-meter"
      className={cn(
        'mx-1 mb-2.5 flex flex-col gap-2 rounded-card bg-cur p-3 text-text transition-colors duration-[var(--chrome-fast)] hover:bg-hover',
      )}
    >
      <div className="flex items-center justify-between text-small">
        <span>{t.library.sidebar.usage}</span>
        <span className="font-mono text-caption text-text">
          {format(t.library.sidebar.percentUsed, { n: clamped })}
        </span>
      </div>
      <div
        role="img"
        aria-label={format(t.library.sidebar.usageAria, { n: clamped })}
        className="relative mt-0.5 h-[22px]"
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
          className="absolute start-0 top-[9px] h-[3px] bg-accent transition-[width] duration-[var(--chrome)] ease-[var(--ease-out)]"
          style={{ width: `${clamped}%` }}
        />
        <span
          aria-hidden
          className="absolute top-1.5 -ms-1 size-[9px] border-[1.5px] border-accent bg-bg transition-[inset-inline-start] duration-[var(--chrome)] ease-[var(--ease-out)]"
          style={{ insetInlineStart: `${clamped}%` }}
        />
        <span aria-hidden className="absolute start-0 top-[13px] font-mono text-[9px] leading-none text-muted">
          {t.library.sidebar.minPercent}
        </span>
        <span aria-hidden className="absolute end-0 top-[13px] font-mono text-[9px] leading-none text-muted">
          {t.library.sidebar.maxPercent}
        </span>
      </div>
    </Link>
  )
}
