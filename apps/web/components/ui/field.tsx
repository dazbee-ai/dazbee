import { cva } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { cn } from '@/lib/cn.ts'

/**
 * A place to type, in the mocks' look: a rounded box with a thin line that turns cobalt while
 * focused. `lg` is a form's field, `sm` a panel's small number field in the mono face; `area` is for
 * a textarea of several lines.
 */
export const fieldStyles = cva(
  'w-full min-w-0 border border-field-line text-text outline-none placeholder:text-muted ' +
    'transition-[border-color] duration-[var(--chrome-fast)] ease-[var(--ease-out)] ' +
    'focus-visible:border-accent aria-invalid:border-danger disabled:opacity-50',
  {
    variants: {
      size: {
        lg: 'h-11 rounded-row bg-prompt-bg px-3.5 text-[0.9375rem]',
        sm: 'h-8 rounded-row bg-bg px-2.5 font-mono text-ctl-xs',
        area: 'resize-none rounded-row bg-prompt-bg px-3.5 py-3 text-body leading-normal',
      },
    },
    defaultVariants: { size: 'lg' },
  },
)

export function Field({ size, className, ...props }: Omit<ComponentProps<'input'>, 'size'> & { size?: 'lg' | 'sm' }) {
  return <input className={cn(fieldStyles({ size }), className)} {...props} />
}

export function FieldArea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={cn(fieldStyles({ size: 'area' }), className)} {...props} />
}
