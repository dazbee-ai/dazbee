// A row of filter pills: each a link, so the filter lives in the address and works before any script
// loads. A pill may show its count in the mono face; on a page with nothing to filter yet, the pills
// stay where they are, greyed, so the page doesn't jump when the first thing arrives.
import Link from 'next/link'

import { pillStyles } from '@/components/ui/pill.tsx'
import { cn } from '@/lib/cn.ts'

export interface FilterChip {
  label: string
  href: string
  on: boolean
  count?: number
}

export function FilterChips({
  label,
  chips,
  greyed = false,
}: {
  label: string
  chips: readonly FilterChip[]
  greyed?: boolean
}) {
  return (
    <nav aria-label={label} className="inline-flex flex-wrap items-center gap-1">
      {chips.map((chip) => {
        const words = (
          <>
            {chip.label}
            {chip.count !== undefined && (
              <span className="font-mono text-tiny text-muted tabular-nums">{chip.count}</span>
            )}
          </>
        )
        return greyed && !chip.on ? (
          <span
            key={chip.href}
            aria-disabled="true"
            className={cn(pillStyles({ on: false }), 'pointer-events-none opacity-50')}
          >
            {words}
          </span>
        ) : (
          <Link
            key={chip.href}
            href={chip.href}
            scroll={false}
            aria-current={chip.on ? 'page' : undefined}
            className={pillStyles({ on: chip.on })}
          >
            {words}
          </Link>
        )
      })}
    </nav>
  )
}
