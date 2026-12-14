'use client'

// Beginner-friendly Font features: everyday visual toggles (Small caps Aa, Superscript x²,
// Subscript x₂) inline, with rare pro OpenType switches (ligatures, tabular figures, stylistic
// sets, etc.) and Baseline shift (Raise) tucked cleanly inside a flat beside-panel popover so
// beginners never face a 14-switch wall.
import * as Popover from '@radix-ui/react-popover'
import { type ReactNode, useState } from 'react'

import type { TextProps } from '@dazbee/schema'

import { useBesidePanel } from '@/components/editor/beside-panel.ts'
import { SwitchRow } from '@/components/editor/edit-panel/fields.tsx'
import { clamp } from '@/components/editor/edit-panel/number-field.tsx'
import { SliderField } from '@/components/editor/edit-panel/slider-field.tsx'
import { type P, set, shared, type Target, textStyle } from '@/components/editor/edit-panel/target.ts'
import { useFontArrivals } from '@/components/editor/editor-hooks.ts'
import { usePopoverFocus } from '@/components/editor/popover-focus.tsx'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { CaretRightIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { featureOn, shownFeatures, textWithFeature, turnedFeatures } from '@/lib/editor/font-features.ts'
import { LIMITS } from '@/lib/editor/limits.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { sharedRaise, textWithRaise } from './raise.ts'

/** Everyday visual features shown directly as compact intuitive toggles instead of jargon switches. */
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

/**
 * Compact row inside Typography options: intuitive Aa / x² / x₂ toggles on the start, and an
 * OpenType popover button on the end for pro font features + baseline shift (Raise).
 */
export function TypeFeaturesRow({ target }: { target: Target }) {
  const t = useMessages()
  const p = t.editor.props
  const [open, setOpen] = useState(false)
  const beside = useBesidePanel()
  const focus = usePopoverFocus()
  useFontArrivals(target.editor)
  const { styles } = textStyle(target)
  const allFeatures = shownFeatures(styles, (family) => target.editor.fontFeatures(family))
  const proFeatures = allFeatures.filter((f) => !QUICK_TAGS.has(f.tag))
  const raiseValue = target.range ? shared(target.range.map((style) => style.raise ?? 0)) : sharedRaise(target.props)
  const activeProCount =
    proFeatures.filter((f) => featureOn(styles, f) === true).length +
    (raiseValue !== 0 && raiseValue !== undefined ? 1 : 0)

  return (
    <div className="flex items-center gap-1.5">
      <div
        role="group"
        aria-label={t.editor.editPanel.sections.features}
        className="grid h-8 flex-1 grid-cols-3 gap-0.5 rounded-md bg-field p-0.5"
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
                  'grid h-full cursor-pointer place-items-center rounded-[0.3125rem] text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text aria-pressed:bg-raised aria-pressed:text-text aria-pressed:shadow-[0_1px_2px_rgb(0_0_0/0.14)]',
                  FOCUS_RING,
                )}
              >
                {mark}
              </button>
            </Tooltip>
          )
        })}
      </div>

      <Popover.Root
        open={open}
        onOpenChange={(next) => {
          if (next) beside.measure(focus.button.current)
          setOpen(next)
        }}
      >
        <Popover.Trigger asChild>
          <button
            ref={focus.button}
            type="button"
            data-testid="opentype-open"
            className={cn(
              'flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border bg-field px-2.5 text-caption font-medium text-text transition-colors duration-[var(--chrome-fast)] hover:border-line-strong hover:bg-hover',
              FOCUS_RING,
              open ? 'border-accent' : 'border-transparent',
            )}
          >
            <span>{t.editor.editPanel.openType}</span>
            {activeProCount > 0 && (
              <span className="inline-grid h-4 min-w-4 place-items-center rounded-full bg-accent-soft px-1 font-mono text-micro font-medium text-accent-text tabular-nums">
                {activeProCount}
              </span>
            )}
            <CaretRightIcon size={12} aria-hidden className="text-muted rtl:-scale-x-100" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side={beside.side}
            align="end"
            sideOffset={beside.sideOffset}
            collisionPadding={12}
            aria-label={t.editor.editPanel.sections.features}
            {...focus.content}
            className={cn(
              POPOVER,
              'flex max-h-[26rem] w-68 flex-col gap-3 overflow-y-auto rounded-2xl border border-line-strong bg-bg p-3.5 shadow-none',
            )}
          >
            {focus.back}
            <ViewOnlyFieldset>
              <div className="flex flex-col gap-3">
                <span className="text-caption font-semibold text-text">{t.editor.editPanel.sections.features}</span>
                <RaiseField target={target} value={raiseValue} />
                {proFeatures.length > 0 && (
                  <div className="flex flex-col gap-0.5 border-t border-line pt-2.5">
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
            </ViewOnlyFieldset>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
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
