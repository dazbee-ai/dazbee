import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { DANGER_SOLID, FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'

/** Primary actions have a solid face and a short press. Small tools stay flat. */
export const buttonStyles = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-row whitespace-nowrap select-none ' +
    'transition-[background-color,border-color,color,transform] duration-[var(--chrome-fast)] ease-[var(--ease-out)] ' +
    `disabled:pointer-events-none disabled:opacity-50 ${FOCUS_RING}`,
  {
    variants: {
      variant: {
        primary: 'studio-primary bg-text font-semibold text-bg',
        outline: 'border border-line-strong bg-card font-semibold text-text hovered:border-text active:bg-pressed',
        secondary: 'border border-line-strong font-medium text-text hovered:bg-hover active:bg-pressed',
        ghost: 'font-medium text-muted hovered:bg-hover hovered:text-text active:bg-pressed active:text-text',
        accent: 'studio-primary studio-tonal font-semibold',
        danger: `${DANGER_SOLID} font-semibold`,
      },
      size: {
        xl: 'h-13 px-5.5 text-ctl-lg',
        lg: 'h-11 px-4.5 text-ctl',
        md: 'h-9 px-3.5 text-ctl-sm',
        sm: 'h-8 px-3 text-ctl-xs',
        icon: 'size-9 text-ctl-sm',
        rail: 'size-10',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
)

type ButtonLook = VariantProps<typeof buttonStyles>

export function Button({ className, variant, size, ...props }: ComponentProps<'button'> & ButtonLook) {
  return <button type="button" className={cn(buttonStyles({ variant, size }), className)} {...props} />
}
