import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { cn } from '@/lib/cn.ts'

/**
 * A small label that says something about what it sits on, such as a size, a state or a count; it
 * is not a control. `quiet` sits on a soft fill, `ink` stands out in the text colour, `accent` is the
 * cobalt of something new or picked, and `mono` sets numbers in the mono face.
 */
export const chipStyles = cva(
  'inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-ctl-xs font-medium whitespace-nowrap',
  {
    variants: {
      tone: {
        quiet: 'bg-surface text-muted',
        ink: 'bg-text text-bg',
        accent: 'bg-accent-soft text-accent-text',
      },
      mono: { true: 'font-mono tabular-nums', false: '' },
    },
    defaultVariants: { tone: 'quiet', mono: false },
  },
)

export function Chip({ tone, mono, className, ...props }: ComponentProps<'span'> & VariantProps<typeof chipStyles>) {
  return <span className={cn(chipStyles({ tone, mono }), className)} {...props} />
}
