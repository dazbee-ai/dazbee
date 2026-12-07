'use client'

// Typography alignment & paragraph controls: primary horizontal + vertical align row, everyday
// List + Case row, and Direction inside the secondary text options drawer.
import { Segments } from '@/components/editor/edit-panel/fields.tsx'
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
import { Select } from '@/components/ui/select.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

import { NotForCurved } from './curve-bounce.tsx'
import { anyCurved } from './curves.ts'
import { VerticalPlaceIcon } from './paragraph-icons.tsx'

const ALIGN_MARKS = {
  start: <TextAlignLeftIcon size={15} className="rtl:-scale-x-100" />,
  center: <TextAlignCenterIcon size={15} />,
  end: <TextAlignRightIcon size={15} className="rtl:-scale-x-100" />,
  justify: <TextAlignJustifyIcon size={15} />,
}

const VERTICAL_MARKS = {
  top: <VerticalPlaceIcon place="top" />,
  middle: <VerticalPlaceIcon place="middle" />,
  bottom: <VerticalPlaceIcon place="bottom" />,
}

const LIST_MARKS = {
  none: <TextLinesIcon size={15} />,
  bullet: <ListBulletsIcon size={15} className="rtl:-scale-x-100" />,
  number: <ListNumbersIcon size={15} className="rtl:-scale-x-100" />,
}

/** Primary alignment row: 4-way horizontal + 3-way vertical alignment. */
export function TextAlignRow({ target }: { target: Target }) {
  const t = useMessages()
  const p = t.editor.props
  const rows = t.editor.bar.alignRows
  const value = <T extends string>(key: string, unset: T) => shared(target.props.map((pr) => (pr[key] ?? unset) as T))
  const curved = anyCurved(target.props)
  return (
    <div className="grid grid-cols-[minmax(0,4fr)_minmax(0,3fr)] gap-2 [&>*]:min-w-0 max-sm:[&_[role=radio]]:h-[44px] max-sm:[&_[role=radio]]:min-w-[44px]">
      <Segments
        name={rows.align}
        testId="text-align"
        value={value<'start' | 'center' | 'end' | 'justify'>('align', 'start')}
        options={['start', 'center', 'end', 'justify'] as const}
        labels={p.textAligns}
        marks={ALIGN_MARKS}
        offChoices={curved ? ['justify'] : undefined}
        onSet={(align) => set(target, () => ({ align }))}
      />
      <Segments
        name={rows.vertical}
        testId="text-vertical"
        value={value<'top' | 'middle' | 'bottom'>('verticalAlign', 'top')}
        options={['top', 'middle', 'bottom'] as const}
        labels={p.verticalAligns}
        marks={VERTICAL_MARKS}
        onSet={(verticalAlign) => set(target, () => ({ verticalAlign }))}
      />
    </div>
  )
}

/** Everyday List + Case row, directly accessible in Typography. */
export function ListAndCaseRow({ target }: { target: Target }) {
  const t = useMessages()
  const p = t.editor.props
  const { style, setStyle } = textStyle(target)
  const curved = anyCurved(target.props)
  const textCase = (style('textCase') ?? 'none') as 'none' | 'upper' | 'lower' | 'title' | 'mixed'
  return (
    <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,4fr)] items-center gap-2">
      <NotForCurved curved={curved}>
        <Segments
          name={p.list}
          testId="text-list"
          value={shared(target.props.map((pr) => (pr.list ?? 'none') as 'none' | 'bullet' | 'number'))}
          options={['none', 'bullet', 'number'] as const}
          labels={p.lists}
          marks={LIST_MARKS}
          onSet={(list) => set(target, () => ({ list: list === 'none' ? undefined : list }))}
        />
      </NotForCurved>
      <LabelledSelect
        name="text-case"
        label={p.textCase}
        testId="text-case"
        value={textCase === 'mixed' ? '' : textCase}
        placeholder={p.mixed}
        options={(['none', 'upper', 'lower', 'title'] as const).map((id) => ({ value: id, label: p.textCases[id] }))}
        onChange={(v) => setStyle('textCase', v as 'none' | 'upper' | 'lower' | 'title')}
      />
    </div>
  )
}

/** Secondary text direction row inside the options drawer. */
export function DirectionRow({ target }: { target: Target }) {
  const t = useMessages()
  const p = t.editor.props
  const bar = t.editor.bar
  const rows = bar.alignRows
  const curved = anyCurved(target.props)
  const direction = shared(target.props.map((pr) => (pr.direction ?? 'auto') as 'auto' | 'ltr' | 'rtl'))
  return (
    <div className="flex flex-col gap-2">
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
    <div className="flex h-9 min-w-0 items-center justify-between gap-2 rounded-lg border border-line bg-bg ps-2.5 pe-1">
      <span className="shrink-0 text-micro text-muted">{label}</span>
      <Select
        name={name}
        label={label}
        value={value}
        placeholder={placeholder}
        options={options}
        onChange={onChange}
        testId={testId}
        className="h-7 min-w-0 border-0 bg-transparent px-1.5 text-caption font-medium text-text shadow-none"
      />
    </div>
  )
}
