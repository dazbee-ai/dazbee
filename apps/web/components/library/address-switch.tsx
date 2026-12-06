'use client'

// A segmented control whose choices are addresses, as Templates' This brand / Every brand: picking
// one opens its address, so the page lists from the server and a reload keeps it.
import { useRouter } from 'next/navigation'
import type { ReactNode } from 'react'

import { SegmentedControl } from '@/components/ui/radio-group.tsx'

export function AddressSwitch<T extends string>({
  label,
  picked,
  choices,
}: {
  label: string
  picked: T
  choices: readonly { value: T; label: ReactNode; href: string }[]
}) {
  const router = useRouter()
  return (
    <SegmentedControl
      label={label}
      look="ink"
      options={choices.map((c) => c.value)}
      labels={Object.fromEntries(choices.map((c) => [c.value, c.label])) as Record<T, ReactNode>}
      value={picked}
      onPick={(to) => {
        const choice = choices.find((c) => c.value === to)
        if (choice) router.push(choice.href, { scroll: false })
      }}
    />
  )
}
