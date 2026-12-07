'use client'

// The one popover every pop-up that holds more than menu rows is built on, over Radix's popover: a
// card under (or beside) its button holding fields, lists or links, such as the sidebar's brand
// switcher with its New brand field, or its quick search. It has the menus' look (looks.ts POPOVER),
// pops in and fades out with the motion tokens, closes on Esc and a press outside, gives the focus
// back to its button, and follows the app's direction. A pop-up of plain rows is a `Menu`.
import * as RadixPopover from '@radix-ui/react-popover'
import type { ReactElement, ReactNode } from 'react'

import { cn } from '@/lib/cn.ts'
import { useLocale } from '@/lib/i18n/client.tsx'
import { dirOf } from '@/lib/i18n/index.ts'

import { POPOVER } from './looks.ts'
import { MENU_EDGE } from './menu.tsx'

/** Where a popover opens by its button, as Radix places it. */
export interface PopoverPlace {
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
  sideOffset?: number
  alignOffset?: number
}

/**
 * A popover by its button (`trigger`, a button element), opened and closed by its owner, named
 * `label` for a screen reader. `className` sets its width and padding.
 */
export function Popover({
  trigger,
  open,
  onOpenChange,
  label,
  place,
  testId,
  className,
  children,
}: {
  trigger: ReactElement
  open: boolean
  onOpenChange: (open: boolean) => void
  label: string
  place?: PopoverPlace
  testId?: string
  className?: string
  children: ReactNode
}) {
  const dir = dirOf(useLocale())
  return (
    <RadixPopover.Root open={open} onOpenChange={onOpenChange}>
      <RadixPopover.Trigger asChild>{trigger}</RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          side={place?.side ?? 'bottom'}
          align={place?.align ?? 'start'}
          sideOffset={place?.sideOffset ?? 6}
          alignOffset={place?.alignOffset ?? 0}
          collisionPadding={MENU_EDGE}
          dir={dir}
          aria-label={label}
          data-testid={testId}
          className={cn(POPOVER, 'max-h-[var(--radix-popover-content-available-height)] overflow-y-auto', className)}
        >
          {children}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}
