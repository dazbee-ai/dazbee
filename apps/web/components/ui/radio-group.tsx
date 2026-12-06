'use client'

// A group of choices of which one is on, over Radix's radio group, as WAI-ARIA's radio group pattern
// has it: Tab reaches the choice that is on, or the first while none is, and Tab again leaves the
// group; the arrows move to the next choice or the one before and turn it on, round from the ends,
// the side arrows following the app's reading direction; Space turns on the focused choice, and so
// does Enter, as it presses any button of the app.
import * as RadixRadio from '@radix-ui/react-radio-group'
import type { ComponentProps, KeyboardEvent, ReactNode } from 'react'

import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale } from '@/lib/i18n/client.tsx'
import { dirOf } from '@/lib/i18n/index.ts'

/**
 * A group of `Radio`s, one for each of `options`, of which the one whose value is `value` is on;
 * none is while it is 'mixed', as for layers that differ, or undefined. `onPick` hears the choice a
 * click, an arrow or Enter turns on. It is named by `label`, or by the visible label whose id is
 * `labelledBy`.
 */
export function RadioGroup<T extends string>({
  label,
  labelledBy,
  options,
  value,
  onPick,
  testId,
  className,
  children,
}: {
  label?: string | undefined
  labelledBy?: string | undefined
  options: readonly T[]
  value: T | 'mixed' | undefined
  onPick: (to: T) => void
  testId?: string | undefined
  className?: string
  children: ReactNode
}) {
  const dir = dirOf(useLocale())
  return (
    <RadixRadio.Root
      dir={dir}
      value={value === 'mixed' || value === undefined ? null : value}
      onValueChange={(to) => {
        const picked = options.find((option) => option === to)
        if (picked !== undefined) onPick(picked)
      }}
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      data-testid={testId}
      className={className}
    >
      {children}
    </RadixRadio.Root>
  )
}

/** One choice of a RadioGroup, by its `value`, one of the group's options: a button, `aria-checked` while it is the one on. */
export function Radio({ onKeyDown, ...props }: ComponentProps<typeof RadixRadio.Item>) {
  return (
    <RadixRadio.Item
      {...props}
      // Before Radix's own handler, which keeps Enter from pressing the button.
      onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
        onKeyDown?.(event)
        if (event.key === 'Enter' && !event.defaultPrevented) event.currentTarget.click()
      }}
    />
  )
}

/**
 * The mocks' segmented control: a RadioGroup of short choices side by side. `ink` (the prompt's
 * Fast and Precise) sits on one soft pill with the choice that is on filled in the text colour;
 * `track` (a setting's choices) is a small sunken well with the choice that is on raised on a chip.
 * `labels` gives each option its words, and `optionProps` anything else an option's radio needs.
 */
export function SegmentedControl<T extends string>({
  labels,
  options,
  look = 'ink',
  optionProps,
  className,
  ...group
}: Omit<Parameters<typeof RadioGroup<T>>[0], 'children'> & {
  labels: Record<T, ReactNode>
  look?: 'ink' | 'track'
  optionProps?: (option: T) => Omit<ComponentProps<typeof RadixRadio.Item>, 'value'>
}) {
  return (
    <RadioGroup
      options={options}
      className={cn(
        look === 'ink'
          ? 'inline-flex shrink-0 gap-0.5 rounded-full bg-surface p-0.75'
          : 'inline-flex shrink-0 gap-0.5 rounded-[0.625rem] bg-surface p-0.75',
        className,
      )}
      {...group}
    >
      {options.map((option) => (
        <Radio
          key={option}
          value={option}
          {...optionProps?.(option)}
          className={
            look === 'ink'
              ? cn(
                  'h-9.5 cursor-pointer rounded-full px-3.25 text-body font-medium whitespace-nowrap text-muted',
                  'transition-[background-color,color] duration-[var(--chrome-fast)] ease-[var(--ease-out)]',
                  `hovered:text-text aria-checked:bg-text aria-checked:text-bg ${FOCUS_RING}`,
                )
              : cn(
                  'h-7 cursor-pointer rounded-[0.4375rem] px-2.5 text-ctl-sm font-medium whitespace-nowrap text-muted',
                  'transition-[background-color,color] duration-[var(--chrome-fast)] ease-[var(--ease-out)]',
                  `hovered:text-text aria-checked:bg-card aria-checked:text-text aria-checked:ring-1 aria-checked:ring-line ${FOCUS_RING}`,
                )
          }
        >
          {labels[option]}
        </Radio>
      ))}
    </RadioGroup>
  )
}
