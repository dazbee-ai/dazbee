import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'

/**
 * One choice of a row of tabs or filters, in the mocks' look: a borderless pill in muted words, on a
 * soft fill while it is the one on (`aria-current` or `aria-pressed`, or `on`). Links that filter by
 * the address take `pillStyles`; a choice that only changes the page is a `Pill`.
 */
export const pillStyles = cva(
  'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-body font-medium whitespace-nowrap ' +
    `transition-[background-color,color] duration-[var(--chrome-fast)] ease-[var(--ease-out)] ${FOCUS_RING}`,
  {
    variants: {
      on: {
        true: 'bg-accent-soft text-accent-text',
        false: 'text-muted hovered:bg-hover hovered:text-text',
      },
    },
    defaultVariants: { on: false },
  },
)

export function Pill({ on, className, ...props }: ComponentProps<'button'> & VariantProps<typeof pillStyles>) {
  return <button type="button" aria-pressed={on ?? false} className={cn(pillStyles({ on }), className)} {...props} />
}
