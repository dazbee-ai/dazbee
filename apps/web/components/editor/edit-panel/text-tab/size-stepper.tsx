'use client'

import { type ComponentProps, useState } from 'react'

import { type Target, textStyle } from '@/components/editor/edit-panel/target.ts'
import { NumberInput, numberKeyDown, useNumberInput } from '@/components/editor/number-input.tsx'
import { MinusIcon, PlusIcon } from '@/components/ui/icons.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { fontSizeChange, parseTyped, type Typed } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

/**
 * Compact FigCraft font size stepper (h-8): borderless on surface, sitting beside Weight on one 2-col row.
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
      className="flex h-8 min-w-0 w-full items-center rounded-md border border-transparent bg-field transition-colors duration-[var(--chrome-fast)] hover:border-line-strong data-typing:border-accent"
    >
      <StepButton
        label={t.editor.bar.smaller}
        onClick={() => write({ shift: -1 })}
        className="grid h-full w-6.5 shrink-0 cursor-pointer place-items-center rounded-s-md text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text"
      >
        <MinusIcon size={12} aria-hidden />
      </StepButton>
      <div
        {...entry.knob}
        className="flex h-full min-w-7 flex-1 cursor-text items-center justify-center overflow-hidden px-0.5"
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
        className="grid h-full w-6.5 shrink-0 cursor-pointer place-items-center rounded-e-md text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text"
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
