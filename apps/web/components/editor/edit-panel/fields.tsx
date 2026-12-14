'use client'

// The edit panels' fields and parts: a choice from a list, a part of a panel under its heading and
// how that heading looks, a switch, and a row of segments.
import { createContext, type ReactNode, useContext, useState } from 'react'

import {
  INSPECTOR_SECTION,
  PANEL_HEADING,
  PANEL_PART,
  SECTION_TITLE,
  SELECT,
  SWITCH,
  SWITCH_ROW,
} from '@/components/editor/styles.ts'
import { CaretRightIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, SEGMENT, SEGMENTS } from '@/components/ui/looks.ts'
import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { Select } from '@/components/ui/select.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

/** Whether what is inside stands under a title, so a heading in it heads a part. */
const UnderTitle = createContext(false)
/** Whether top-level sections live directly inside the unified inspector scroll container (full-bleed hairlines). */
export const InInspector = createContext(false)

/**
 * How a heading in a switcher tab looks: at the top, a section's title, 13 px bold, in every
 * switcher tab alike; under a title, a part's heading, as small as the field labels.
 */
export const useTitleLook = () => (useContext(UnderTitle) ? PANEL_HEADING : SECTION_TITLE)

/** A heading in a switcher tab, looking as `useTitleLook` says. */
export function PanelTitle({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  return (
    <h3 id={id} className={cn(useTitleLook(), className)}>
      {children}
    </h3>
  )
}

/**
 * A choice from a list, named `name`, reading Mixed while the layers differ; greyed while `why`
 * says why there is nothing to pick.
 */
export function Choice<T extends string>({
  name,
  value,
  options,
  labels,
  onSet,
  why = null,
  testId,
}: {
  name: string
  value: T | 'mixed' | undefined
  options: readonly T[]
  labels: Record<T, string>
  onSet: (value: T) => void
  why?: string | null
  testId?: string | undefined
}) {
  const t = useMessages()
  return (
    <Select
      name="choice"
      label={name}
      value={value === 'mixed' || value === undefined ? '' : value}
      placeholder={t.editor.props.mixed}
      options={options.map((option) => ({ value: option, label: labels[option] }))}
      onChange={(next) => onSet(next as T)}
      why={why}
      testId={testId}
      className={SELECT}
    />
  )
}

/**
 * A titled part of a switcher tab: its heading (`PanelTitle`), a note and an action at the end, its
 * controls, whose own headings head parts of it.
 */
export function PanelPart({
  id,
  title,
  note,
  action,
  muted,
  onHeaderClick,
  className,
  children,
}: {
  id: string
  title: string
  note?: string | null | undefined
  action?: ReactNode
  /** Dims the section heading when the section is empty and collapsed (FigCraft empty-section style). */
  muted?: boolean
  /** Optional click handler on the heading itself when collapsed/empty so clicking the title adds an item. */
  onHeaderClick?: (() => void) | undefined
  /** Laid over the part's own look. */
  className?: string
  children?: ReactNode
}) {
  const nested = useContext(UnderTitle)
  const inInspector = useContext(InInspector)
  const shell = inInspector && !nested ? INSPECTOR_SECTION : PANEL_PART
  const collapsed = muted && !children
  return (
    <section
      aria-labelledby={`${id}-title`}
      className={cn(shell, collapsed && inInspector && !nested && 'py-3', className)}
      data-testid={id}
    >
      {/* As tall as its heading, or as its action where that is taller. */}
      <div className="flex min-h-6 items-center gap-2">
        {onHeaderClick ? (
          <button
            type="button"
            onClick={onHeaderClick}
            className={cn(
              'min-w-0 flex-1 cursor-pointer truncate rounded-sm text-start transition-colors hover:text-text',
              FOCUS_RING,
            )}
          >
            <PanelTitle id={`${id}-title`} className={cn('truncate', muted && 'font-medium text-muted')}>
              {title}
            </PanelTitle>
          </button>
        ) : (
          <PanelTitle id={`${id}-title`} className={cn('min-w-0 flex-1 truncate', muted && 'font-medium text-muted')}>
            {title}
          </PanelTitle>
        )}
        {note && <span className="min-w-0 max-w-[60%] truncate text-caption font-medium text-muted">{note}</span>}
        {action}
      </div>
      {children && <UnderTitle.Provider value>{children}</UnderTitle.Provider>}
    </section>
  )
}

/**
 * Progressive-disclosure row inside an inspector section: quiet toggle button showing an optional
 * tonal active badge, expanding nested options in a clean flat surface well when opened.
 */
export function CollapsibleGroup({
  label,
  activeCount = 0,
  defaultOpen = false,
  testId,
  children,
}: {
  label: string
  /** Number of non-default settings inside; shown as a subtle tonal badge when collapsed. */
  activeCount?: number
  defaultOpen?: boolean
  testId?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
        className={cn(
          '-mx-2 flex h-8 cursor-pointer items-center justify-between gap-2 rounded-lg px-2 text-caption font-medium text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text',
          FOCUS_RING,
        )}
      >
        <span className="truncate">{label}</span>
        <span className="flex shrink-0 items-center gap-1.5">
          {!open && activeCount > 0 && (
            <span className="inline-grid h-4 min-w-4 place-items-center rounded-full bg-accent-soft px-1 font-mono text-micro font-medium text-accent-text tabular-nums">
              {activeCount}
            </span>
          )}
          <CaretRightIcon
            size={12}
            aria-hidden
            className={cn(
              'text-subtle transition-transform duration-150 rtl:-scale-x-100',
              open && 'rotate-90 rtl:rotate-90',
            )}
          />
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 pt-1">
          <UnderTitle.Provider value>{children}</UnderTitle.Provider>
        </div>
      )}
    </div>
  )
}

/** A switch on its own, named by `label`, or with its name beside it as `children`. */
export function Switch({
  on,
  onSet,
  label,
  testId,
  className,
  children,
}: {
  on: boolean | 'mixed'
  onSet: (on: boolean) => void
  label?: string | undefined
  testId?: string
  className: string
  children?: ReactNode
}) {
  return (
    // A switch has no mixed state: while the layers differ it is a checkbox that says so.
    <button
      type="button"
      role={on === 'mixed' ? 'checkbox' : 'switch'}
      aria-checked={on}
      aria-label={label}
      data-testid={testId}
      onClick={() => onSet(on !== true)}
      className={className}
    >
      {children}
      <span aria-hidden className={SWITCH} />
    </button>
  )
}

/**
 * A row that turns something on or off: its name, then a switch. `label` names the switch in full
 * where rows alike would share a name, the visible name in it.
 */
export function SwitchRow({
  name,
  label,
  on,
  onSet,
}: {
  name: string
  label?: string
  on: boolean | 'mixed'
  onSet: (on: boolean) => void
}) {
  return (
    <Switch on={on} onSet={onSet} label={label} className={SWITCH_ROW}>
      {name}
    </Switch>
  )
}

/**
 * A row of choices of which one is on; `marks` shows a short mark in place of a choice's name, and
 * `icons` an icon over it, on a taller choice. The choices in `offChoices` are turned off and dimmed. It is named by
 * `name`, or by the visible label whose id is `labelledBy`.
 */
export function Segments<T extends string>({
  name,
  labelledBy,
  testId,
  value,
  options,
  labels,
  marks,
  icons,
  offChoices,
  onSet,
}: {
  name?: string
  labelledBy?: string
  testId?: string
  value: T | 'mixed'
  options: readonly T[]
  labels: Record<T, string>
  /** What each choice shows in place of its label, which then names it to screen readers and as its tooltip. */
  marks?: Record<T, ReactNode>
  icons?: Record<T, ReactNode>
  offChoices?: readonly T[] | undefined
  onSet: (to: T) => void
}) {
  const inInspector = useContext(InInspector)
  const look = inInspector
    ? cn(
        'h-full min-w-0 cursor-pointer truncate rounded-[0.3125rem] px-2 text-caption font-medium text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text aria-checked:bg-raised aria-checked:text-text aria-checked:shadow-[0_1px_2px_rgb(0_0_0/0.14)]',
        FOCUS_RING,
        icons && 'flex h-auto flex-col items-center gap-1 py-2',
      )
    : cn(SEGMENT, icons && 'flex h-auto flex-col items-center gap-1 py-2')
  const face = (option: T) =>
    icons ? (
      <>
        {icons[option]}
        <span className="max-w-full truncate">{labels[option]}</span>
      </>
    ) : (
      (marks?.[option] ?? labels[option])
    )
  return (
    <RadioGroup
      label={name}
      labelledBy={labelledBy}
      testId={testId}
      options={options}
      value={value}
      onPick={onSet}
      className={
        inInspector
          ? cn('grid min-w-0 auto-cols-fr grid-flow-col gap-0.5 rounded-md bg-field p-0.5', !icons && 'h-8')
          : SEGMENTS
      }
    >
      {options.map((option) => (
        <Radio
          key={option}
          value={option}
          aria-label={marks ? labels[option] : undefined}
          title={marks ? labels[option] : undefined}
          data-value={option}
          disabled={offChoices?.includes(option)}
          className={cn(look, offChoices?.includes(option) && 'opacity-55')}
        >
          {face(option)}
        </Radio>
      ))}
    </RadioGroup>
  )
}
