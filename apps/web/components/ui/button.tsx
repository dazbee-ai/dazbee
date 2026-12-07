import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { DANGER_SOLID, FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'

/** A button that lifts a pixel under the pointer and sinks while pressed, and keeps still under reduced motion. */
const LIFTS =
  'hovered:-translate-y-px active:translate-y-0 active:scale-[0.96] motion-reduce:hovered:translate-y-0 motion-reduce:active:scale-100'

/**
 * The app's one button, in the mocks' pill shape. `primary` is the ink-filled main action, `outline`
 * the tonal accent one beside it, `secondary` the quiet bordered one, `ghost` a borderless one in muted
 * words, `accent` the cobalt one that sends, and `danger` the one that confirms a delete. Sizes are
 * the mocks' 52, 44, 36 and 32 px; `icon` and `rail` are square.
 */
export const buttonStyles = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full whitespace-nowrap select-none ' +
    'transition-[background-color,border-color,color,transform] duration-[var(--chrome-fast)] ease-[var(--ease-out)] ' +
    `disabled:pointer-events-none disabled:opacity-50 ${FOCUS_RING}`,
  {
    variants: {
      variant: {
        primary: `bg-accent-solid font-semibold text-on-accent hovered:bg-accent-solid-hover ${LIFTS}`,
        outline: `bg-accent-soft font-semibold text-accent-text ${LIFTS}`,
        secondary: 'border border-line font-medium text-text hovered:bg-hover active:bg-pressed',
        ghost: 'font-medium text-muted hovered:bg-hover hovered:text-text active:bg-pressed active:text-text',
        accent: `bg-accent-solid font-semibold text-on-accent hovered:bg-accent-solid-hover ${LIFTS}`,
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
