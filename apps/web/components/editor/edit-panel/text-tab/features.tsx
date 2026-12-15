'use client'

// OpenType tab content inside Type settings: everyday visual toggles (Small caps Aa, Superscript x²,
// Subscript x₂), Baseline shift (Raise), and supported OpenType font feature switches — flat in one
// popover instead of double-nested disclosure.
import { type ReactNode } from 'react'

import type { TextProps } from '@dazbee/schema'

import { SwitchRow } from '@/components/editor/edit-panel/fields.tsx'
import { clamp } from '@/components/editor/edit-panel/number-field.tsx'
import { SliderField } from '@/components/editor/edit-panel/slider-field.tsx'
import { type P, set, shared, type Target, textStyle } from '@/components/editor/edit-panel/target.ts'
import { useFontArrivals } from '@/components/editor/editor-hooks.ts'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { featureOn, shownFeatures, textWithFeature, turnedFeatures } from '@/lib/editor/font-features.ts'
import { LIMITS } from '@/lib/editor/limits.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { sharedRaise, textWithRaise } from './raise.ts'

/** Everyday visual features shown directly as compact intuitive toggles. */
const QUICK_MARKS = { smcp: 'Aa', base: 'x', power: '2' } as const
const QUICK_FEATURES: readonly { tag: 'smcp' | 'sups' | 'subs'; mark: ReactNode }[] = [
  { tag: 'smcp', mark: <span className="text-caption font-semibold tracking-tight">{QUICK_MARKS.smcp}</span> },
  {
    tag: 'sups',
    mark: (
      <span className="text-caption font-medium">
        {QUICK_MARKS.base}
        <sup className="text-[0.65em]">{QUICK_MARKS.power}</sup>
      </span>
    ),
  },
  {
    tag: 'subs',
    mark: (
      <span className="text-caption font-medium">
        {QUICK_MARKS.base}
        <sub className="text-[0.65em]">{QUICK_MARKS.power}</sub>
      </span>
    ),
  },
]
const QUICK_TAGS = new Set<string>(QUICK_FEATURES.map((f) => f.tag))

function setFeature(target: Target, tag: string, on: boolean) {
  if (target.range) return target.editor.styleTextSelection({ features: turnedFeatures(tag, on) })
  return set(target, (now) => textWithFeature(now as Pick<TextProps, 'style' | 'runs'>, tag, on))
}

function changeRaise(target: Target, change: (now: number) => number) {
  const to = (now: number) => tidy(clamp(change(now), -LIMITS.raise, LIMITS.raise))
  if (target.range) return target.editor.styleTextSelection({ raise: to(target.range[0]?.raise ?? 0) })
  return set(target, (now) => {
    const text = now as Pick<TextProps, 'style' | 'runs'>
    return textWithRaise(text, to(text.style.raise ?? 0))
  })
}

/** Flat OpenType panel rendered inside the Type settings popover's OpenType tab. */
export function OpenTypePanel({ target }: { target: Target }) {
  const t = useMessages()
  const p = t.editor.props
  useFontArrivals(target.editor)
  const { styles } = textStyle(target)
  const allFeatures = shownFeatures(styles, (family) => target.editor.fontFeatures(family))
  const proFeatures = allFeatures.filter((f) => !QUICK_TAGS.has(f.tag))
  const raiseValue = target.range ? shared(target.range.map((style) => style.raise ?? 0)) : sharedRaise(target.props)

  return (
    <div className="flex flex-col gap-3" data-testid="opentype-panel">
      <div
        role="group"
        aria-label={t.editor.editPanel.sections.features}
        className="grid h-8 grid-cols-3 gap-0.5 rounded-md bg-field p-0.5"
      >
        {QUICK_FEATURES.map(({ tag, mark }) => {
          const feature = allFeatures.find((f) => f.tag === tag)
          const pressed = feature ? featureOn(styles, feature) : false
          const label = p.features[tag]
          return (
            <Tooltip key={tag} label={label}>
              <button
                type="button"
                aria-label={label}
                aria-pressed={pressed}
                onClick={() => setFeature(target, tag, pressed !== true)}
                className={cn(
                  'grid h-full cursor-pointer place-items-center rounded-[0.3125rem] text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text active:scale-[0.97] aria-pressed:bg-raised aria-pressed:text-text aria-pressed:shadow-[0_1px_2px_rgb(0_0_0/0.14)]',
                  FOCUS_RING,
                )}
              >
                {mark}
              </button>
            </Tooltip>
          )
        })}
      </div>

      <RaiseField target={target} value={raiseValue} />

      {proFeatures.length > 0 && (
        <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto border-t border-line pt-2.5">
          {proFeatures.map((feature) => (
            <SwitchRow
              key={feature.tag}
              name={p.features[feature.tag as keyof P['features']]}
              on={featureOn(styles, feature)}
              onSet={(on) => setFeature(target, feature.tag, on)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function RaiseField({ target, value }: { target: Target; value: number | 'mixed' | undefined }) {
  const p = useMessages().editor.props
  return (
    <SliderField
      label={p.raise}
      name={p.raise}
      value={value}
      unit="%"
      min={-LIMITS.raise}
      max={LIMITS.raise}
      centered
      editor={target.editor}
      onSet={(v) => changeRaise(target, () => v)}
      onEach={(change) => changeRaise(target, change)}
    />
  )
}
