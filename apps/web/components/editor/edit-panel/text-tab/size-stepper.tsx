'use client'

import { type ComponentProps, useState } from 'react'

import { type Target, textStyle } from '@/components/editor/edit-panel/target.ts'
import { NumberInput, numberKeyDown, useNumberInput } from '@/components/editor/number-input.tsx'
import { MinusIcon, PlusIcon } from '@/components/ui/icons.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { fontSizeChange, parseTyped, type Typed } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

/**
 * Comfortable font size stepper (h-9): sits cleanly beside the B I U S style well on one row.
 */
export function SizeStepper({ target }: { target: Target }) {
  const t = useMessages()
  const { style, changeStyle } = textStyle(target)
  const size = style('fontSize') as number | 'mixed'
  const shown = size === 'mixed' ? '' : String(Math.round(size * 10) / 10)
  const [draft, setDraft] = useState<string | null>(null)
  const entry = useNumberInput()
  const write = (typed: Typed) => changeStyle('fontSize', fontSizeChange(typed))
  const commit = (text: string) => {
    const asked = parseTyped(text)
    if (asked) write(asked)
    setDraft(null)
  }
  return (
    <div
      role="group"
      aria-label={t.editor.props.fontSize}
      data-testid="bar-size"
      data-typing={entry.typing ? '' : undefined}
      className="flex h-9 w-[7rem] shrink-0 items-center rounded-lg border border-line bg-bg transition-colors duration-[var(--chrome-fast)] hover:border-line-strong data-typing:border-accent max-sm:h-[44px] max-sm:w-auto max-sm:flex-1 max-sm:gap-[8px] max-sm:border-0"
    >
      <StepButton
        label={t.editor.bar.smaller}
        onClick={() => write({ shift: -1 })}
        className="grid h-full w-7 shrink-0 cursor-pointer place-items-center rounded-s-lg text-muted hover:bg-hover hover:text-text max-sm:w-9"
      >
        <MinusIcon size={12} aria-hidden />
      </StepButton>
      <div
        {...entry.knob}
        className="flex h-full min-w-8 flex-1 cursor-text items-center justify-center overflow-hidden px-0.5 max-sm:min-w-[44px] max-sm:rounded-lg max-sm:border max-sm:border-line max-sm:in-data-typing:border-accent"
      >
        <NumberInput
          entry={entry}
          text={draft ?? shown}
          hint={t.editor.props.mixed}
          strong
          name="font-size"
          aria-label={t.editor.props.fontSize}
          data-testid="bar-size-field"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) =>
            numberKeyDown(event, entry, {
              editor: target.editor,
              typed: draft !== null,
              commit,
              discard: () => setDraft(null),
              step: (sign, keys) => write({ shift: sign * (keys.shiftKey ? 10 : 1) }),
            })
          }
          onBlur={(event) => draft !== null && commit(event.currentTarget.value)}
        />
      </div>
      <StepButton
        label={t.editor.bar.bigger}
        onClick={() => write({ shift: 1 })}
        className="grid h-full w-7 shrink-0 cursor-pointer place-items-center rounded-e-lg text-muted hover:bg-hover hover:text-text max-sm:w-9"
      >
        <PlusIcon size={12} aria-hidden />
      </StepButton>
    </div>
  )
}

function StepButton({
  label,
  children,
  ...button
}: Omit<ComponentProps<'button'>, 'type' | 'aria-label' | 'title'> & {
  label: string
}) {
  return (
    <Tooltip label={label} side="bottom" plain>
      <button {...button} type="button" aria-label={label}>
        {children}
      </button>
    </Tooltip>
  )
}
