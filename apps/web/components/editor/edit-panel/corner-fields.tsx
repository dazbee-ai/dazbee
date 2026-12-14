'use client'

// The corners of a rectangle or a box: one radius for all four, or each corner's own; and the one
// radius of a polygon or a star. The editor reads and sets them where each type keeps its radius.
import { type ReactNode, useState } from 'react'

import { radiiAsDrawn } from '@dazbee/editor'

import { FIELD_LABEL, INSPECTOR_GRID, KNOBS } from '@/components/editor/styles.ts'
import { CornersOutIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { NumberField } from './number-field.tsx'
import { SliderField } from './slider-field.tsx'
import { type P, shared, type Target } from './target.ts'

/** The corners as they are drawn, from the top left clockwise; the editor maps a flipped layer's to the ones it stores. */
const CORNERS = ['tl', 'tr', 'br', 'bl'] as const

/**
 * The order the fields sit in, two by two as the corners do: top left, top right, bottom left,
 * bottom right. They keep left to right in either direction, as the ad does.
 */
const CORNER_FIELDS = [0, 1, 3, 2] as const

/** FigCraft 26 px toggle in Col 3 for expanding a single radius into four individual corners. */
const EACH_BUTTON = cn(
  'grid size-7 shrink-0 cursor-pointer place-items-center rounded-[0.375rem] text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text aria-pressed:bg-accent-soft aria-pressed:text-accent-text [@media(hover:none)]:size-[44px]',
  FOCUS_RING,
)

/** Each selected layer's radii: one for all its corners, or each corner's own where it is drawn, a flipped layer's mirrored. */
function radiiIn(target: Target) {
  return target.props.map((props, i) => radiiAsDrawn(target.types[i] ?? '', props) ?? 0)
}

/**
 * The corners of a rectangle or a box: one radius for all, or with the button at the end a
 * radius for each, laid out where each corner is; the four show by themselves while the radii
 * differ. When `leading` is supplied (such as Opacity in Appearance), collapsed mode lays it out
 * beside Radius in one compact 2-column row, and expanded mode places `leadingExpanded ?? leading`
 * above the 2×2 corner grid.
 */
export function CornerFields({
  target,
  p,
  label = p.cornerRadius,
  leadingLabel,
  leading,
  leadingExpanded,
}: {
  target: Target
  p: P
  label?: string
  leadingLabel?: string
  leading?: ReactNode
  leadingExpanded?: ReactNode
}) {
  const radiusLabel = useMessages().editor.editPanel.radius
  const all = radiiIn(target)
  const differ = all.some((r) => typeof r !== 'number' && shared([...r]) === 'mixed')
  const [chosen, setChosen] = useState<boolean | null>(null)
  if (chosen === null && differ) setChosen(true)
  const each = chosen ?? differ

  const toggle = (
    <Tooltip label={p.eachCorner}>
      <button
        type="button"
        aria-label={p.eachCorner}
        aria-pressed={each}
        onClick={() => setChosen(!each)}
        className={EACH_BUTTON}
      >
        <CornersOutIcon size={13} aria-hidden />
      </button>
    </Tooltip>
  )

  if (!each) {
    if (leading) {
      return (
        <div className="flex min-w-0 flex-col gap-1.5" data-testid="corner-fields">
          <div className={INSPECTOR_GRID}>
            <span className={FIELD_LABEL}>{leadingLabel}</span>
            <span className={FIELD_LABEL}>{label}</span>
            <span aria-hidden />
          </div>
          <div className={INSPECTOR_GRID}>
            {leading}
            <RadiusField target={target} p={p} label={<CornersOutIcon size={12} aria-hidden />} />
            {toggle}
          </div>
        </div>
      )
    }
    return (
      <div className="flex min-w-0 items-center gap-1.5" data-testid="corner-fields">
        <div className="min-w-0 flex-1">
          <RadiusField target={target} p={p} label={radiusLabel} slider />
        </div>
        {toggle}
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {leadingExpanded ?? leading}
      <div className="flex min-w-0 flex-col gap-1.5" data-testid="corner-fields">
        <div className="flex items-center justify-between gap-2">
          <span className={FIELD_LABEL}>{label}</span>
          {toggle}
        </div>
        <div dir="ltr" className={KNOBS}>
          {CORNER_FIELDS.map((i) => (
            <NumberField
              key={CORNERS[i]}
              label={p.cornersShort[CORNERS[i]]}
              name={p.corners[CORNERS[i]]}
              value={shared(all.map((r) => (typeof r === 'number' ? r : r[i])))}
              min={0}
              line={false}
              showFill={false}
              editor={target.editor}
              onSet={(v) => target.editor.setRadius(target.ids, () => v, i)}
              onEach={(change) => target.editor.setRadius(target.ids, change, i)}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

/**
 * The one radius of every selected layer's corners, mixed while they differ, with no top. `label`
 * stands before the number; `fillRange` is the range its fill shows the radius in.
 */
export function RadiusField({
  target,
  p,
  label,
  fillRange,
  slider = false,
}: {
  target: Target
  p: P
  label: ReactNode
  fillRange?: readonly [number, number]
  slider?: boolean
}) {
  const ones = radiiIn(target).map((r) => (typeof r === 'number' ? r : shared([...r])))
  const value = ones.includes('mixed') ? 'mixed' : shared(ones)
  if (slider) {
    return (
      <SliderField
        label={typeof label === 'string' ? label : p.cornerRadius}
        name={p.cornerRadius}
        value={value}
        min={0}
        max={120}
        editor={target.editor}
        onSet={(n) => target.editor.setRadius(target.ids, () => n)}
        onEach={(change) => target.editor.setRadius(target.ids, change)}
      />
    )
  }
  return (
    <NumberField
      label={label}
      name={p.cornerRadius}
      value={value}
      min={0}
      line={false}
      showFill={false}
      {...(fillRange ? { fillRange } : {})}
      editor={target.editor}
      onSet={(n) => target.editor.setRadius(target.ids, () => n)}
      onEach={(change) => target.editor.setRadius(target.ids, change)}
    />
  )
}
