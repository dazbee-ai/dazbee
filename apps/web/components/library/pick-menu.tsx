'use client'

// The menus a Library page picks how it lists with: Sort, an icon button, and the project filter, a
// pill naming the picked project. Each choice is an address, so the page lists from the server and a
// reload keeps it.
import { useRouter } from 'next/navigation'
import { type ReactElement, useState } from 'react'

import { buttonStyles } from '@/components/ui/button.tsx'
import { CaretDownIcon, CheckIcon, FolderIcon, SortListIcon } from '@/components/ui/icons.tsx'
import { MENU_ITEM } from '@/components/ui/looks.ts'
import { Menu, MenuRadio, MenuRadios } from '@/components/ui/menu.tsx'
import { cn } from '@/lib/cn.ts'

/** A choice of a pick menu: its value, its words and the address that lists by it. */
export interface PickChoice {
  value: string
  label: string
  href: string
}

/** The page's Sort button: the orders it lists in, the picked one ticked. */
export function SortMenu({ label, picked, orders }: { label: string; picked: string; orders: readonly PickChoice[] }) {
  return (
    <PickMenu label={label} tooltip={label} picked={picked} choices={orders} width="w-52">
      <button
        type="button"
        aria-label={label}
        className={cn(buttonStyles({ variant: 'ghost', size: 'icon' }), 'size-11')}
      >
        <SortListIcon size={18} aria-hidden />
      </button>
    </PickMenu>
  )
}

/** The project filter: a pill naming the picked project, or every project, opening the projects to pick. */
export function ProjectMenu({
  label,
  picked,
  choices,
}: {
  label: string
  picked: string
  choices: readonly PickChoice[]
}) {
  const name = choices.find((c) => c.value === picked)?.label ?? ''
  return (
    <PickMenu label={label} picked={picked} choices={choices} width="w-60">
      <button
        type="button"
        aria-label={`${label}: ${name}`}
        className={cn(
          buttonStyles({ variant: 'secondary', size: 'lg' }),
          'max-w-60 gap-2 ps-3.5 pe-3 text-ctl-sm font-medium',
        )}
      >
        <FolderIcon size={16} aria-hidden className="shrink-0" />
        <span className="truncate">{name}</span>
        <CaretDownIcon aria-hidden className="size-3.5 shrink-0 text-muted" />
      </button>
    </PickMenu>
  )
}

function PickMenu({
  label,
  tooltip,
  picked,
  choices,
  width,
  children,
}: {
  label: string
  tooltip?: string
  picked: string
  choices: readonly PickChoice[]
  width: string
  children: ReactElement
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  return (
    <Menu
      open={open}
      onOpenChange={setOpen}
      label={label}
      {...(tooltip && { tooltip })}
      place={{ side: 'bottom', align: 'end', sideOffset: 6 }}
      className={width}
      trigger={children}
    >
      <MenuRadios
        value={picked}
        label={label}
        onValueChange={(value) => {
          const choice = choices.find((c) => c.value === value)
          if (choice) router.push(choice.href, { scroll: false })
        }}
      >
        {choices.map((choice) => (
          <MenuRadio key={choice.value} value={choice.value} label={choice.label} className={MENU_ITEM}>
            <span className="truncate">{choice.label}</span>
            {choice.value === picked && <CheckIcon aria-hidden className="size-3.5 shrink-0 text-muted" />}
          </MenuRadio>
        ))}
      </MenuRadios>
    </Menu>
  )
}
