'use client'

// The Text switcher tab's Curve and bounce section: five Studio tiles for curve shape, an Amount
// slider when curved, an inline Bounce segmented row (with Amount slider and Shuffle), and an
// inline Letter turn field. Each change is one undo step.
import { type ReactNode, useId } from 'react'

import { Segments } from '@/components/editor/edit-panel/fields.tsx'
import { NumberField } from '@/components/editor/edit-panel/number-field.tsx'
import { SliderField } from '@/components/editor/edit-panel/slider-field.tsx'
import { set, type Target, textStyle } from '@/components/editor/edit-panel/target.ts'
import { PANEL_BUTTON } from '@/components/editor/styles.ts'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { ShuffleIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { cn } from '@/lib/cn.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import {
  amountMost,
  BOUNCE_CHOICES,
  bounceAmountPatch,
  CURVE_CHOICES,
  curveAmountPatch,
  type CurveChoice,
  pickBounce,
  pickCurve,
  sharedBounce,
  sharedCurve,
  sharedTurn,
  shufflePatch,
  TURN_MOST,
  turnAllPatch,
  turnEachPatch,
} from './curves.ts'

const CURVE_PATHS: Record<CurveChoice, string> = {
  none: 'M5 19L19 5',
  arcUp: 'M3 17c3-8 15-8 18 0',
  arcDown: 'M3 7c3 8 15 8 18 0',
  circle: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
  wave: 'M2 12c2.5-5 5-5 7.5 0s5 5 7.5 0 5-5 5 0',
}

export function CurveRows({ target }: { target: Target }) {
  const p = useMessages().editor.props
  const { choice, amount } = sharedCurve(target.props)
  return (
    <div className="flex flex-col gap-3">
      <RadioGroup
        label={p.curve}
        testId="text-curve"
        options={CURVE_CHOICES}
        value={choice}
        onPick={(to) => set(target, (now) => pickCurve(now, to))}
        className="grid grid-cols-5 gap-1.5"
      >
        {CURVE_CHOICES.map((shape) => {
          const active = choice === shape
          return (
            <Radio
              key={shape}
              value={shape}
              aria-label={p.curveShapes[shape]}
              title={p.curveShapes[shape]}
              data-value={shape}
              className={cn(
                'grid h-13 cursor-pointer place-items-center rounded-xl border bg-bg transition-colors duration-[var(--chrome-fast)]',
                FOCUS_RING,
                active
                  ? 'border-accent text-text shadow-[inset_0_0_0_1px_var(--accent)]'
                  : 'border-line text-muted hover:border-line-strong hover:text-text',
              )}
            >
              <CurvePicture choice={shape} />
            </Radio>
          )
        })}
      </RadioGroup>
      {amount !== null && (
        <SliderField
          label={p.amount}
          name={p.curveAmount}
          testId="curve-amount"
          value={amount}
          min={0}
          max={amountMost(target.props)}
          editor={target.editor}
          onSet={(v) => set(target, (now) => curveAmountPatch(now, () => v))}
          onEach={(change) => set(target, (now) => curveAmountPatch(now, change))}
        />
      )}
    </div>
  )
}

export function BounceRows({ target }: { target: Target }) {
  const p = useMessages().editor.props
  const labelId = useId()
  const { choice, amount } = sharedBounce(target.props)
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <span id={labelId} className="w-[4.25rem] shrink-0 text-caption text-muted">
          {p.bounce}
        </span>
        <div className="min-w-0 flex-1">
          <Segments
            labelledBy={labelId}
            testId="text-bounce"
            value={choice}
            options={BOUNCE_CHOICES}
            labels={p.bounceStyles}
            onSet={(to) => set(target, (now) => pickBounce(now, to))}
          />
        </div>
      </div>
      {amount !== null && (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <SliderField
              label={p.amount}
              name={p.bounceAmount}
              testId="bounce-amount"
              value={amount}
              min={0}
              max={100}
              editor={target.editor}
              onSet={(v) => set(target, (now) => bounceAmountPatch(now, () => v))}
              onEach={(change) => set(target, (now) => bounceAmountPatch(now, change))}
            />
          </div>
          {choice === 'random' && (
            <button
              type="button"
              data-testid="bounce-shuffle"
              onClick={() => set(target, shufflePatch)}
              className={cn(PANEL_BUTTON, 'h-8 shrink-0 px-2.5')}
            >
              <ShuffleIcon size={14} aria-hidden className="shrink-0 rtl:-scale-x-100" />
              <span>{p.shuffle}</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function LetterTurnField({ target }: { target: Target }) {
  const p = useMessages().editor.props
  const { range } = target
  const { setStyle, changeStyle } = textStyle(target)
  const value = sharedTurn(target.props, range)
  return (
    <div className="flex items-center gap-2">
      <span className="w-[4.25rem] shrink-0 text-caption text-muted">{p.letterTurn}</span>
      <div className="min-w-0 flex-1">
        <NumberField
          label=""
          name={p.letterTurnName}
          testId="letter-turn"
          unit="°"
          value={value}
          min={-TURN_MOST}
          max={TURN_MOST}
          line={false}
          showFill={false}
          className="h-9 bg-bg"
          editor={target.editor}
          onSet={(v) => (range ? setStyle('turn', tidy(v)) : set(target, (now) => turnAllPatch(now, v)))}
          onEach={(change) =>
            range
              ? changeStyle('turn', change, -TURN_MOST, 0, TURN_MOST)
              : set(target, (now) => turnEachPatch(now, change))
          }
        />
      </div>
    </div>
  )
}

export function NotForCurved({ curved, children }: { curved: boolean; children: ReactNode }) {
  return (
    <div className={cn('min-w-0', curved && 'opacity-55')}>
      <ViewOnlyFieldset off={curved}>{children}</ViewOnlyFieldset>
    </div>
  )
}

function CurvePicture({ choice }: { choice: CurveChoice }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={CURVE_PATHS[choice]} />
    </svg>
  )
}
