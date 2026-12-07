'use client'

// One value for all four sides or corners, or each its own: collapsed, the single field sits on
// one clean row beside the expand toggle (zero repeated label text); expanded, a label header sits
// over the 2×2 grid of individual fields. Opening and closing changes nothing in the design.
import { type ReactNode, useState } from 'react'

import { FIELD_LABEL, KNOBS } from '@/components/editor/styles.ts'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'

/** Toggle button matching Lock Ratio: flat border at rest, calm tonal tint when expanded. */
const EACH_BUTTON = cn(
  'grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-line bg-bg text-muted transition-colors duration-[var(--chrome-fast)] hover:border-line-strong hover:text-text aria-pressed:border-transparent aria-pressed:bg-accent-soft aria-pressed:text-accent-text [@media(hover:none)]:size-[44px]',
  FOCUS_RING,
)

export function OneOrFour({
  id,
  label,
  eachName,
  icon,
  differ,
  one,
  four,
}: {
  id: string
  label: string
  eachName: string
  icon: ReactNode
  differ: boolean
  one: ReactNode
  four: ReactNode
}) {
  const [chosen, setChosen] = useState<boolean | null>(null)
  if (chosen === null && differ) setChosen(true)
  const each = chosen ?? differ

  const toggle = (
    <Tooltip label={eachName}>
      <button
        type="button"
        aria-label={eachName}
        aria-pressed={each}
        onClick={() => setChosen(!each)}
        className={EACH_BUTTON}
      >
        {icon}
      </button>
    </Tooltip>
  )

  if (!each) {
    return (
      <div className="flex min-w-0 items-center gap-2" data-testid={id}>
        <div className="min-w-0 flex-1">{one}</div>
        {toggle}
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid={id}>
      <div className="flex items-center justify-between gap-2">
        <span className={FIELD_LABEL}>{label}</span>
        {toggle}
      </div>
      <div dir="ltr" className={KNOBS}>
        {four}
      </div>
    </div>
  )
}
