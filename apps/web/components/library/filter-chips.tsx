// A row of filter chips, as on the earlier mock's pages: each a link, so the filter lives in the
// address and works before any script loads.
import Link from 'next/link'

import { cn } from '@/lib/cn.ts'

export function FilterChips({
  label,
  chips,
}: {
  label: string
  chips: { label: string; href: string; on: boolean }[]
}) {
  return (
    <nav aria-label={label} className="inline-flex flex-wrap items-center gap-[4px]">
      {chips.map((chip) => (
        <Link
          key={chip.href}
          href={chip.href}
          scroll={false}
          aria-current={chip.on ? 'page' : undefined}
          className={cn(
            'studio-ghost inline-flex h-[32px] items-center rounded-full px-[13px] text-[12.5px] font-medium transition-colors duration-[var(--chrome-fast)]',
            chip.on ? 'bg-text text-bg hover:bg-text hover:text-bg' : 'bg-surface/75 text-muted hover:text-text',
          )}
        >
          {chip.label}
        </Link>
      ))}
    </nav>
  )
}
