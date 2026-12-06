// A person's or a brand's mark, as the mocks draw them: a person is a cobalt circle with an ink
// hairline and their initials; a brand or a workspace is a rounded square with its first letter, in
// the brand's own tile colours (lib/brand-badge.ts) or, for a workspace, in ink. Sizes are the
// mocks' 24, 28, 32, 36 and 44 px. It is decoration beside the name, so it is hidden from screen
// readers unless given a label.
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/cn.ts'
import { initialsOf } from '@/lib/initials.ts'

export const avatarStyles = cva('grid shrink-0 place-items-center leading-none select-none', {
  variants: {
    shape: {
      person: 'rounded-full border border-text bg-accent-solid font-semibold text-on-accent',
      square: 'font-bold',
    },
    size: {
      xs: 'size-6 text-[0.6875rem]',
      sm: 'size-7 text-[0.6875rem]',
      md: 'size-8 text-[0.75rem]',
      lg: 'size-9 text-[0.75rem]',
      xl: 'size-11 text-[0.9375rem]',
    },
  },
  compoundVariants: [
    { shape: 'square', size: 'xs', className: 'rounded-md' },
    { shape: 'square', size: 'sm', className: 'rounded-[0.4375rem]' },
    { shape: 'square', size: 'md', className: 'rounded-lg text-[0.8125rem]' },
    { shape: 'square', size: 'lg', className: 'rounded-[0.625rem]' },
    { shape: 'square', size: 'xl', className: 'rounded-xl' },
  ],
  defaultVariants: { shape: 'person', size: 'md' },
})

/** The letters a mark shows: a person's initials, a brand's or workspace's first letter. */
export const avatarLetters = (name: string, shape: 'person' | 'square' = 'person') =>
  shape === 'person' ? initialsOf(name) : name.trim().charAt(0).toUpperCase() || initialsOf(name)

export function Avatar({
  name,
  shape = 'person',
  size,
  colours,
  label,
  className,
}: VariantProps<typeof avatarStyles> & {
  name: string
  /** A square's fill and letter colours; left out, a square is drawn in ink. */
  colours?: { bg: string; fg: string } | undefined
  /** Its accessible name, where it stands alone with no name beside it. */
  label?: string
  className?: string
}) {
  const square = shape === 'square'
  return (
    <span
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      className={cn(avatarStyles({ shape, size }), square && !colours && 'bg-text text-bg', className)}
      style={square && colours ? { backgroundColor: colours.bg, color: colours.fg } : undefined}
    >
      {avatarLetters(name, shape ?? 'person')}
    </span>
  )
}
