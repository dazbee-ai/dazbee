'use client'

// Typography alignment & paragraph controls: compact borderless surface bars for horizontal align,
// vertical align, and list, compact Case select, and Direction inside the secondary options drawer.
import type { ReactNode } from 'react'

import { set, shared, type Target, textStyle } from '@/components/editor/edit-panel/target.ts'
import {
  ListBulletsIcon,
  ListNumbersIcon,
  TextAlignCenterIcon,
  TextAlignJustifyIcon,
  TextAlignLeftIcon,
  TextAlignRightIcon,
  TextLinesIcon,
} from '@/components/ui/icons.tsx'
import { FOCUS_RING, TOUCH_FIELD } from '@/components/ui/looks.ts'
import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { Select } from '@/components/ui/select.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { NotForCurved } from './curve-bounce.tsx'
import { anyCurved } from './curves.ts'
import { VerticalPlaceIcon } from './paragraph-icons.tsx'

const ALIGN_MARKS = {
  start: <TextAlignLeftIcon size={14} className="rtl:-scale-x-100" />,
  center: <TextAlignCenterIcon size={14} />,
  end: <TextAlignRightIcon size={14} className="rtl:-scale-x-100" />,
  justify: <TextAlignJustifyIcon size={14} />,
}

const VERTICAL_MARKS = {
  top: <VerticalPlaceIcon place="top" />,
  middle: <VerticalPlaceIcon place="middle" />,
  bottom: <VerticalPlaceIcon place="bottom" />,
}

const CASE_GLYPHS = { none: '—', upper: 'AA', lower: 'aa', title: 'Aa' } as const

const CASE_MARKS = {
  none: <span className="text-caption font-medium">{CASE_GLYPHS.none}</span>,
  upper: <span className="text-caption font-medium">{CASE_GLYPHS.upper}</span>,
  lower: <span className="text-caption font-medium">{CASE_GLYPHS.lower}</span>,
  title: <span className="text-caption font-medium">{CASE_GLYPHS.title}</span>,
}

const LIST_MARKS = {
  none: <TextLinesIcon size={14} />,
  bullet: <ListBulletsIcon size={14} className="rtl:-scale-x-100" />,
  number: <ListNumbersIcon size={14} className="rtl:-scale-x-100" />,
}

/** Compact borderless icon segmented track on bg-field with raised active pill. */
function IconSegments<T extends string>({
  name,
  testId,
  value,
  options,
  labels,
  marks,
  offChoices,
  onSet,
}: {
  name: string
  testId?: string
  value: T | 'mixed'
  options: readonly T[]
  labels: Record<T, string>
  marks: Record<T, ReactNode>
  offChoices?: readonly T[] | undefined
  onSet: (to: T) => void
}) {
  return (
    <RadioGroup
      label={name}
      testId={testId}
      options={options}
      value={value}
      onPick={onSet}
      className="grid h-8 min-w-0 auto-cols-fr grid-flow-col gap-0.5 rounded-md bg-field p-0.5"
    >
      {options.map((option) => (
        <Radio
          key={option}
          value={option}
          aria-label={labels[option]}
          title={labels[option]}
          data-value={option}
          disabled={offChoices?.includes(option)}
          className={cn(
            'grid h-full min-w-0 cursor-pointer place-items-center rounded-[0.3125rem] text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text aria-checked:bg-raised aria-checked:text-text aria-checked:shadow-[0_1px_2px_rgb(0_0_0/0.14)]',
            TOUCH_FIELD,
            FOCUS_RING,
            offChoices?.includes(option) && 'opacity-45',
          )}
        >
          {marks[option]}
        </Radio>
      ))}
    </RadioGroup>
  )
}

/** Compact 4-way horizontal text alignment bar on bg-field. */
export function HorizontalAlignBar({ target }: { target: Target }) {
  const t = useMessages()
  const p = t.editor.props
  const rows = t.editor.bar.alignRows
  const align = shared(target.props.map((pr) => (pr.align ?? 'start') as 'start' | 'center' | 'end' | 'justify'))
  const curved = anyCurved(target.props)
  return (
    <IconSegments
      name={rows.align}
      testId="text-align"
      value={align}
      options={['start', 'center', 'end', 'justify'] as const}
      labels={p.textAligns}
      marks={ALIGN_MARKS}
      offChoices={curved ? ['justify'] : undefined}
      onSet={(next) => set(target, () => ({ align: next }))}
    />
  )
}

/** Compact 3-way vertical text alignment bar on bg-field. */
export function VerticalAlignBar({ target }: { target: Target }) {
  const t = useMessages()
  const p = t.editor.props
  const rows = t.editor.bar.alignRows
  const verticalAlign = shared(target.props.map((pr) => (pr.verticalAlign ?? 'top') as 'top' | 'middle' | 'bottom'))
  return (
    <IconSegments
      name={rows.vertical}
      testId="text-vertical"
      value={verticalAlign}
      options={['top', 'middle', 'bottom'] as const}
      labels={p.verticalAligns}
      marks={VERTICAL_MARKS}
      onSet={(next) => set(target, () => ({ verticalAlign: next }))}
    />
  )
}

/** Compact 3-way list toggle bar on bg-field. */
export function ListBar({ target }: { target: Target }) {
  const p = useMessages().editor.props
  const curved = anyCurved(target.props)
  return (
    <NotForCurved curved={curved}>
      <IconSegments
        name={p.list}
        testId="text-list"
        value={shared(target.props.map((pr) => (pr.list ?? 'none') as 'none' | 'bullet' | 'number'))}
        options={['none', 'bullet', 'number'] as const}
        labels={p.lists}
        marks={LIST_MARKS}
        onSet={(list) => set(target, () => ({ list: list === 'none' ? undefined : list }))}
      />
    </NotForCurved>
  )
}

/** Compact 4-way FigCraft-style text case bar on bg-field. */
export function TextCaseSegments({ target }: { target: Target }) {
  const p = useMessages().editor.props
  const { style, setStyle } = textStyle(target)
  const textCase = (style('textCase') ?? 'none') as 'none' | 'upper' | 'lower' | 'title' | 'mixed'
  return (
    <IconSegments
      name={p.textCase}
      testId="text-case"
      value={textCase}
      options={['none', 'upper', 'lower', 'title'] as const}
      labels={p.textCases}
      marks={CASE_MARKS}
      onSet={(v) => setStyle('textCase', v)}
    />
  )
}

/** Primary alignment row: 4-way horizontal + 3-way vertical alignment grouped together. */
export function TextAlignRow({ target }: { target: Target }) {
  return (
    <div className="grid grid-cols-[minmax(0,4fr)_minmax(0,3fr)] gap-2 [&>*]:min-w-0">
      <HorizontalAlignBar target={target} />
      <VerticalAlignBar target={target} />
    </div>
  )
}

/** Secondary text direction row inside Type settings. */
export function DirectionRow({ target }: { target: Target }) {
  const t = useMessages()
  const p = t.editor.props
  const bar = t.editor.bar
  const rows = bar.alignRows
  const curved = anyCurved(target.props)
  const direction = shared(target.props.map((pr) => (pr.direction ?? 'auto') as 'auto' | 'ltr' | 'rtl'))
  return (
    <div className="flex flex-col gap-1.5">
      <LabelledSelect
        name="text-direction"
        label={rows.direction}
        testId="text-direction"
        value={direction === 'mixed' ? '' : direction}
        placeholder={p.mixed}
        options={(['auto', 'ltr', 'rtl'] as const).map((id) => ({ value: id, label: bar.textDirections[id] }))}
        onChange={(v) => set(target, () => ({ direction: v as 'auto' | 'ltr' | 'rtl' }))}
      />
      {curved && <p className="text-caption font-medium text-muted">{p.notForCurved.paragraph}</p>}
    </div>
  )
}

function LabelledSelect({
  name,
  label,
  value,
  placeholder,
  options,
  testId,
  onChange,
}: {
  name: string
  label: string
  value: string
  placeholder: string
  options: { value: string; label: string }[]
  testId?: string
  onChange: (value: string) => void
}) {
  return (
    <div className="flex h-8 min-w-0 items-center justify-between gap-2 rounded-md border border-transparent bg-field ps-2 pe-1 transition-colors duration-[var(--chrome-fast)] hover:border-line-strong focus-within:border-accent">
      <span className="shrink-0 text-micro text-muted">{label}</span>
      <Select
        name={name}
        label={label}
        value={value}
        placeholder={placeholder}
        options={options}
        onChange={onChange}
        testId={testId}
        className="h-6.5 min-w-0 border-0 bg-transparent px-1.5 text-caption font-medium text-text shadow-none"
      />
    </div>
  )
}
