// A row of filter pills: each a link, so the filter lives in the
// address and works before any script loads.
import Link from 'next/link'

import { pillStyles } from '@/components/ui/pill.tsx'

export function FilterChips({
  label,
  chips,
}: {
  label: string
  chips: { label: string; href: string; on: boolean }[]
}) {
  return (
    <nav aria-label={label} className="inline-flex flex-wrap items-center gap-1">
      {chips.map((chip) => (
        <Link
          key={chip.href}
          href={chip.href}
          scroll={false}
          aria-current={chip.on ? 'page' : undefined}
          className={pillStyles({ on: chip.on })}
        >
          {chip.label}
        </Link>
      ))}
    </nav>
  )
}
