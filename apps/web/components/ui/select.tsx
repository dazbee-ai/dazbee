'use client'

// A dropdown in the app's own look, in place of the browser's: a field that opens a list of options
// under it in the one popover look the menus share. The list is drawn over the page, so a card
// that clips its content never cuts it off. It works by keyboard as a listbox does: the arrows,
// Home and End move, Enter or Space picks, Esc closes, and typing jumps to an option. Greyed, it
// shows its value and opens nothing, saying why.
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { CaretDownIcon, CheckIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'

import { GreyedButton } from './greyed.tsx'
import { POPOVER, TOUCH_FIELD } from './looks.ts'
import { useOverlayScroll } from './overlay-scroll.ts'

export interface SelectOption {
  value: string
  label: ReactNode
  /** What the field shows while this option is picked, where it differs from the label. */
  short?: ReactNode
  /** A line under the label in the list, saying what the option does. */
  hint?: string
  /** The words a person types to jump to it, when the label is not plain text. */
  text?: string
  disabled?: boolean
}

/**
 * Whether options make a choice worth a dropdown: two or more. One option picks nothing, so a
 * caller leaves its dropdown, and the label or line that frames it, out.
 */
export const offersChoice = (options: readonly unknown[]) => options.length > 1

/** The field's own look, open or not, greyed or not. */
const FIELD =
  'flex min-w-0 cursor-pointer items-center gap-1 rounded-row border border-line text-start text-text outline-none transition-colors duration-[var(--chrome-fast)] hover:border-line-strong focus-visible:border-accent disabled:cursor-default disabled:opacity-60 aria-expanded:border-accent'

export function Select({
  name,
  label,
  value,
  options,
  onChange,
  placeholder,
  disabled = false,
  why = null,
  caretOnly = false,
  container,
  className,
  testId,
}: {
  name: string
  /** The field's accessible name. */
  label: string
  /** The picked option's value; one no option has shows the placeholder. */
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  /** Shown while no option is picked, such as "Mixed" or "Add effect". */
  placeholder?: string
  disabled?: boolean
  /** Greyed while it says why there is nothing to pick: it shows its value, opens nothing, and says why as every greyed control does. */
  why?: string | null
  /** The field shows its caret alone, the options named in the list only, as a number field's menu beside it. */
  caretOnly?: boolean
  /** Portal container when rendered inside a top-layer modal `<dialog>` or Radix Popover. */
  container?: HTMLElement | null
  /** The field's size and look; it comes with a border, the label and a caret, and is 44 px tall on a touch screen. */
  className?: string
  testId?: string | undefined
}) {
  const id = useId()
  const field = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const listRef = useOverlayScroll(list)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [place, setPlace] = useState<{ top: number; left: number; width: number; up: boolean } | null>(null)
  const typed = useRef({ text: '', at: 0 })
  const picked = options.findIndex((o) => o.value === value)
  const current = options[picked]

  const close = (focus = true) => {
    setOpen(false)
    if (focus) field.current?.focus()
  }
  const openList = () => {
    if (disabled) return
    setActive(picked >= 0 ? picked : options.findIndex((o) => !o.disabled))
    setOpen(true)
  }
  const pick = (i: number) => {
    const option = options[i]
    if (!option || option.disabled) return
    close()
    if (option.value !== value) onChange(option.value)
  }
  const step = (from: number, by: number) => {
    for (let i = from + by; i >= 0 && i < options.length; i += by) if (!options[i]?.disabled) return i
    return from
  }

  // Under the field, or over it when there is no room below; as wide as the field, at least 10rem.
  // It follows the field as what holds the field scrolls, and closes once the field leaves the window.
  useLayoutEffect(() => {
    if (!open || !field.current) return
    const place = () => {
      const box = field.current?.getBoundingClientRect()
      if (!box) return
      if (box.bottom < 0 || box.top > window.innerHeight) return close(false)
      const height = Math.min(list.current?.scrollHeight ?? 240, 288)
      const up = box.bottom + 6 + height > window.innerHeight && box.top - 6 - height > 0
      const width = Math.max(box.width, 160)
      const rtl = getComputedStyle(field.current as Element).direction === 'rtl'
      // Kept 8 px inside the window, so a list wider than its field near the edge still shows whole.
      const left = Math.min(Math.max(rtl ? box.right - width : box.left, 8), window.innerWidth - width - 8)
      setPlace({ top: up ? box.top - 6 - height : box.bottom + 6, left, width, up })
    }
    const onScroll = (event: Event) => !list.current?.contains(event.target as Node) && place()
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  // A press outside closes the list.
  useEffect(() => {
    if (!open) return
    const onPress = (event: PointerEvent) => {
      const target = event.target as Node
      if (!field.current?.contains(target) && !list.current?.contains(target)) close(false)
    }
    window.addEventListener('pointerdown', onPress)
    return () => window.removeEventListener('pointerdown', onPress)
  }, [open])

  // The active option stays in view, scrolling the list alone: scrollIntoView would scroll the page too.
  useEffect(() => {
    const box = list.current
    const option = open && active >= 0 ? box?.querySelectorAll<HTMLElement>('[role="option"]')[active] : undefined
    if (!box || !option) return
    if (option.offsetTop < box.scrollTop) box.scrollTop = option.offsetTop
    else if (option.offsetTop + option.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = option.offsetTop + option.offsetHeight - box.clientHeight
  }, [open, active])

  // Acts on a key, saying whether the field used it.
  const act = (event: React.KeyboardEvent) => {
    if (!open) {
      if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) return false
      event.preventDefault()
      openList()
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault()
      close(event.key === 'Escape')
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((i) => step(i, event.key === 'ArrowDown' ? 1 : -1))
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      setActive(event.key === 'Home' ? step(-1, 1) : step(options.length, -1))
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      pick(active)
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now()
      typed.current = {
        text: (now - typed.current.at < 700 ? typed.current.text : '') + event.key.toLowerCase(),
        at: now,
      }
      const found = options.findIndex(
        (o) => !o.disabled && (o.text ?? String(o.label)).toLowerCase().startsWith(typed.current.text),
      )
      if (found >= 0) setActive(found)
    } else return false
    return true
  }
  // The keys the field uses are its own, not the stage's; the rest, such as undo and redo, go on to
  // what holds it.
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (act(event)) event.stopPropagation()
  }

  const face = (
    <>
      {!caretOnly && (
        <span className={cn('min-w-0 flex-1 truncate', !current && 'text-muted')}>
          {current ? (current.short ?? current.label) : placeholder}
        </span>
      )}
      <CaretDownIcon
        size={11}
        weight="bold"
        aria-hidden
        className={cn('shrink-0 text-subtle transition-transform duration-[var(--chrome-fast)]', open && 'rotate-180')}
      />
    </>
  )
  if (why)
    return (
      <GreyedButton
        why={why}
        name={name}
        role="combobox"
        aria-label={label}
        aria-expanded={false}
        data-value={value}
        data-testid={testId}
        className={cn(FIELD, className, TOUCH_FIELD)}
      >
        {face}
      </GreyedButton>
    )

  return (
    <>
      <button
        ref={field}
        type="button"
        name={name}
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        data-value={value}
        data-testid={testId}
        disabled={disabled}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onKeyDown}
        className={cn(FIELD, className, TOUCH_FIELD)}
      >
        {face}
      </button>
      {open &&
        createPortal(
          <ul
            ref={listRef}
            id={`${id}-list`}
            role="listbox"
            aria-label={label}
            style={{ top: place?.top ?? -9999, left: place?.left ?? -9999, width: place?.width }}
            // The list sits outside the menu or dialog that holds its field; a press on it is not one
            // outside them, so it doesn't reach their close-on-outside-press listeners.
            onPointerDown={(event) => event.stopPropagation()}
            className={cn(
              POPOVER,
              'fixed z-[60] max-h-72 overflow-y-auto overscroll-contain p-1.5',
              place?.up && 'origin-bottom',
            )}
          >
            {options.map((option, i) => (
              <li
                key={option.value}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === picked}
                aria-disabled={option.disabled || undefined}
                data-value={option.value}
                onPointerEnter={() => !option.disabled && setActive(i)}
                // The field keeps the focus, so the keys go on working there.
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => pick(i)}
                className={cn(
                  'flex cursor-pointer items-center gap-2.5 rounded-[0.5625rem] px-2.5 text-body text-text',
                  option.hint ? 'py-1.5' : 'h-8.5',
                  i === picked && 'bg-surface font-medium',
                  i === active && 'bg-hover lit',
                  option.disabled && 'cursor-default opacity-40',
                )}
              >
                {option.hint ? (
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate">{option.label}</span>
                    <span className="text-caption leading-[1.35] font-normal text-muted">{option.hint}</span>
                  </span>
                ) : (
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                )}
                {i === picked && <CheckIcon size={14} aria-hidden className="shrink-0 text-muted" />}
              </li>
            ))}
          </ul>,
          container ?? document.body,
        )}
    </>
  )
}
