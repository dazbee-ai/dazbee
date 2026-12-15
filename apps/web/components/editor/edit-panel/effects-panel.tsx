'use client'

// Active Studio Effects stack: clean surface cards for visual effects (Drop shadow, Inner shadow,
// Glow, Layer blur, Background blur) and text effects (3D, Curve, Bounce) with clear field contrast,
// mono summary readouts, and direct Trash removal.
import * as Popover from '@radix-ui/react-popover'
import { type ReactNode, useState } from 'react'

import { alphaOf, type DropShadow, type Effect, type Paint } from '@dazbee/schema'

import { useBesidePanel } from '@/components/editor/beside-panel.ts'
import { BounceRows, CurveRows, LetterTurnField } from '@/components/editor/edit-panel/text-tab/curve-bounce.tsx'
import {
  anyCurved,
  pickBounce,
  pickCurve,
  sharedBounce,
  sharedCurve,
  sharedTurn,
  turnAllPatch,
} from '@/components/editor/edit-panel/text-tab/curves.ts'
import { PaintEditor, PaintSwatch } from '@/components/editor/paint/paint-stack.tsx'
import { usePopoverFocus } from '@/components/editor/popover-focus.tsx'
import { KNOBS } from '@/components/editor/styles.ts'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { CaretDownIcon, CaretRightIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER, TOUCH_FIELD } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { hexOf } from '@/lib/colour.ts'
import { LIMITS } from '@/lib/editor/limits.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { pickExtrusion, sharedExtrusion } from './extrusion.ts'
import { ExtrusionFields } from './extrusion-fields.tsx'
import { SwitchRow } from './fields.tsx'
import { clamp, NumberField } from './number-field.tsx'
import { kindOf, type P, type PanelProps, set, shared, type Target } from './target.ts'

export { AddEffectMenu } from './add-effect-menu.tsx'

const EFFECT_FIELDS = {
  dropShadow: ['x', 'y', 'blur', 'spread'],
  innerShadow: ['x', 'y', 'blur', 'spread'],
  glow: ['blur', 'spread'],
  layerBlur: ['radius'],
  backgroundBlur: ['radius'],
} as const

/** Whether the selected layers currently have any active effect or text effect (3D, Curve, Bounce, Turn). */
export function hasEffects(target: Target): boolean {
  if (kindOf(target) === 'text') {
    if (sharedExtrusion(target.props) !== null) return true
    if (anyCurved(target.props)) return true
    if (sharedBounce(target.props).choice !== 'none') return true
    const turn = sharedTurn(target.props, target.range)
    if (turn === 'mixed' || turn !== 0) return true
  }
  return target.props.some((pr) => ((pr.effects ?? []) as Effect[]).length > 0)
}

/** Active Effects stack: clean surface cards for visual effects and text effects (3D, Curve, Bounce). */
export function InlineEffects({
  target,
  brandId,
  workspaceId,
  expanded,
  onExpandedChange,
}: PanelProps & {
  expanded: string | null
  onExpandedChange: (next: string | null) => void
}) {
  const p = useMessages().editor.props
  const lists = target.props.map((pr) => (pr.effects ?? []) as Effect[])
  const list = shared(lists)
  const text = kindOf(target) === 'text'
  const extrusion = text ? sharedExtrusion(target.props) : null
  const curve = text ? sharedCurve(target.props) : null
  const bounce = text ? sharedBounce(target.props) : null
  const turn = text ? sharedTurn(target.props, target.range) : 0
  const hasCurveCard = text && (anyCurved(target.props) || turn === 'mixed' || turn !== 0)
  const hasBounceCard = text && bounce !== null && bounce.choice !== 'none'

  const write = (to: (now: Effect[]) => Effect[]) =>
    set(target, (now) => ({ effects: to((now.effects ?? []) as Effect[]) }))

  const toggle = (id: string) => onExpandedChange(expanded === id ? null : id)

  const curveSummary =
    curve && curve.choice !== 'none'
      ? curve.choice === 'mixed'
        ? p.mixed
        : curve.amount !== null && curve.amount !== 'mixed'
          ? `${p.curveShapes[curve.choice]} · ${tidy(curve.amount)}`
          : p.curveShapes[curve.choice]
      : turn === 'mixed'
        ? p.mixed
        : `${tidy(turn)}°`

  const bounceSummary =
    bounce && bounce.choice !== 'none'
      ? bounce.choice === 'mixed'
        ? p.mixed
        : bounce.amount !== null && bounce.amount !== 'mixed'
          ? `${p.bounceStyles[bounce.choice]} · ${tidy(bounce.amount)}`
          : p.bounceStyles[bounce.choice]
      : ''

  return (
    <div className="flex flex-col gap-1.5" data-testid="effects-panel">
      <div className="flex flex-col gap-1.5" data-testid="effects-card">
        {list === 'mixed' ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-2 text-caption text-muted">
            <span>{p.mixedList}</span>
            <button
              type="button"
              onClick={() => write(() => [])}
              className="cursor-pointer font-medium text-accent-text hover:underline"
            >
              {p.useOne}
            </button>
          </div>
        ) : (
          list.map((effect, i) => {
            const rowId = `effect-${i}`
            return (
              <EffectCard
                key={i}
                effect={effect}
                i={i}
                expanded={expanded === rowId}
                onToggle={() => toggle(rowId)}
                target={target}
                workspaceId={workspaceId}
                brandId={brandId}
                p={p}
                write={write}
              />
            )
          })
        )}

        {extrusion && (
          <EffectShell
            title={p.tiles.extrusion}
            summary={extrusion.depth === 'mixed' ? p.mixed : `${tidy(extrusion.depth)}%`}
            removeLabel={format(p.remove, { name: p.tiles.extrusion, n: 1 })}
            expanded={expanded === 'extrusion'}
            onToggle={() => toggle('extrusion')}
            onRemove={() => {
              set(target, (now) => pickExtrusion(now, false))
              if (expanded === 'extrusion') onExpandedChange(null)
            }}
          >
            <ExtrusionFields extrusion={extrusion} target={target} brandId={brandId} workspaceId={workspaceId} p={p} />
          </EffectShell>
        )}

        {hasCurveCard && (
          <EffectShell
            title={p.curve}
            summary={curveSummary}
            removeLabel={format(p.remove, { name: p.curve.toLowerCase(), n: 1 })}
            expanded={expanded === 'curve'}
            onToggle={() => toggle('curve')}
            onRemove={() => {
              set(target, (now) => ({ ...pickCurve(now, 'none'), ...turnAllPatch(now, 0) }))
              if (expanded === 'curve') onExpandedChange(null)
            }}
          >
            <CurveRows target={target} />
            <LetterTurnField target={target} />
          </EffectShell>
        )}

        {hasBounceCard && (
          <EffectShell
            title={p.bounce}
            summary={bounceSummary}
            removeLabel={format(p.remove, { name: p.bounce.toLowerCase(), n: 1 })}
            expanded={expanded === 'bounce'}
            onToggle={() => toggle('bounce')}
            onRemove={() => {
              set(target, (now) => pickBounce(now, 'none'))
              if (expanded === 'bounce') onExpandedChange(null)
            }}
          >
            <BounceRows target={target} inCard />
          </EffectShell>
        )}
      </div>
    </div>
  )
}

function EffectShell({
  title,
  summary,
  removeLabel,
  expanded,
  dataItem,
  onToggle,
  onRemove,
  children,
}: {
  title: string
  summary: string
  removeLabel: string
  expanded: boolean
  dataItem?: string | undefined
  onToggle: () => void
  onRemove: () => void
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border bg-surface transition-colors duration-[var(--chrome-fast)]',
        expanded ? 'border-line-strong' : 'border-line hover:border-line-strong',
      )}
      data-item={dataItem}
    >
      <div className={cn('flex h-8.5 items-center gap-1.5 px-2', TOUCH_FIELD)}>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className={cn(
            'flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-sm text-start text-caption font-medium text-text',
            FOCUS_RING,
          )}
        >
          {expanded ? (
            <CaretDownIcon size={12} aria-hidden className="shrink-0 text-muted" />
          ) : (
            <CaretRightIcon size={12} aria-hidden className="shrink-0 text-muted rtl:-scale-x-100" />
          )}
          <span className="truncate">{title}</span>
          <span className="ms-auto shrink-0 font-mono text-micro text-muted tabular-nums">{summary}</span>
        </button>
        <button
          type="button"
          aria-label={removeLabel}
          title={removeLabel}
          onClick={onRemove}
          className={cn(
            'grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-subtle transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text active:scale-[0.97]',
            FOCUS_RING,
          )}
        >
          <TrashIcon size={13} aria-hidden />
        </button>
      </div>
      {expanded && <div className="flex flex-col gap-2.5 border-t border-line p-2.5">{children}</div>}
    </div>
  )
}

function effectBrief(effect: Effect): string {
  if (effect.type === 'dropShadow' || effect.type === 'innerShadow') {
    const pct = Math.round(alphaOf(effect.color) * 100)
    return `${tidy(effect.x)}, ${tidy(effect.y)} · ${tidy(effect.blur)} · ${pct}%`
  }
  if (effect.type === 'glow') {
    const pct = Math.round(alphaOf(effect.color) * 100)
    return `${tidy(effect.blur)} · ${pct}%`
  }
  return `${tidy(effect.radius)}px`
}

function EffectCard({
  effect,
  i,
  expanded,
  onToggle,
  target,
  workspaceId,
  brandId,
  p,
  write,
}: {
  effect: Effect
  i: number
  expanded: boolean
  onToggle: () => void
  target: Target
  workspaceId: string
  brandId: string
  p: P
  write: (to: (now: Effect[]) => Effect[]) => void
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const beside = useBesidePanel()
  const focus = usePopoverFocus()
  const change = (to: (now: Effect) => Effect) => write((now) => now.map((x, j) => (j === i ? to(x) : x)))
  const effectName = p.effect[effect.type]
  const colorOpacity = 'color' in effect ? `${Math.round(alphaOf(effect.color) * 100)}%` : ''

  return (
    <EffectShell
      title={effectName}
      summary={effectBrief(effect)}
      removeLabel={format(p.remove, { name: effectName.toLowerCase(), n: i + 1 })}
      expanded={expanded}
      dataItem={`effects-${i}`}
      onToggle={onToggle}
      onRemove={() => write((now) => now.filter((_, j) => j !== i))}
    >
      <div className={KNOBS}>
        {EFFECT_FIELDS[effect.type].map((field) => {
          const value = (effect as unknown as Record<string, number>)[field] ?? 0
          const far =
            field === 'x' || field === 'y'
              ? LIMITS.effectOffset
              : field === 'spread'
                ? LIMITS.effectSpread
                : LIMITS.effectBlur
          const min = field === 'x' || field === 'y' || (field === 'spread' && effect.type === 'dropShadow') ? -far : 0
          return (
            <NumberField
              key={field}
              label={p.effectField[field]}
              name={format(p.effectFieldName, { effect: effectName, n: i + 1, field: p.effectField[field] })}
              value={value}
              min={min}
              max={far}
              line={false}
              showFill={false}
              editor={target.editor}
              onSet={(v) => change((now) => ({ ...now, [field]: v }) as Effect)}
              onEach={(next) =>
                change(
                  (now) =>
                    ({
                      ...now,
                      [field]: tidy(clamp(next((now as unknown as Record<string, number>)[field] ?? 0), min, far)),
                    }) as Effect,
                )
              }
            />
          )
        })}
      </div>

      {'color' in effect && (
        <Popover.Root
          open={pickerOpen}
          onOpenChange={(next) => {
            if (next) beside.measure(focus.button.current)
            setPickerOpen(next)
          }}
        >
          <Popover.Trigger asChild>
            <button
              ref={focus.button}
              type="button"
              aria-label={format(p.effectNamed, { effect: effectName, n: i + 1 })}
              className={cn(
                'flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-md border bg-field px-2 text-caption font-medium text-text transition-colors duration-[var(--chrome-fast)] hover:border-line-strong',
                TOUCH_FIELD,
                FOCUS_RING,
                pickerOpen ? 'border-accent' : 'border-transparent',
              )}
            >
              <PaintSwatch
                paint={{ type: 'solid', color: effect.color }}
                workspaceId={workspaceId}
                brandId={brandId}
                className="size-4 shrink-0 rounded-[3px]"
              />
              <span className="min-w-0 flex-1 truncate text-start font-mono">
                {hexOf(effect.color).replace(/^#/, '').toUpperCase()}
              </span>
              <span aria-hidden className="h-4 w-px shrink-0 bg-line" />
              <span className="w-[3rem] shrink-0 text-end font-mono text-caption text-muted tabular-nums">
                {colorOpacity}
              </span>
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side={beside.side}
              align="start"
              sideOffset={beside.sideOffset}
              collisionPadding={12}
              aria-label={format(p.effectNamed, { effect: effectName, n: i + 1 })}
              {...focus.content}
              className={cn(POPOVER, 'w-80 rounded-2xl border border-line-strong bg-bg shadow-none')}
            >
              {focus.back}
              <ViewOnlyFieldset>
                <PaintEditor
                  paint={{ type: 'solid', color: effect.color } as Paint}
                  workspaceId={workspaceId}
                  brandId={brandId}
                  editor={target.editor}
                  p={p}
                  onSet={(to) =>
                    change((now) => {
                      if (!('color' in now)) return now
                      const next = to({ type: 'solid', color: now.color })
                      return next.type === 'solid' ? ({ ...now, color: next.color } as Effect) : now
                    })
                  }
                />
              </ViewOnlyFieldset>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}

      {effect.type === 'dropShadow' && (
        <SwitchRow
          name={p.showBehind}
          label={format(p.effectFieldName, { effect: effectName, n: i + 1, field: p.showBehind })}
          on={effect.showBehind === true}
          onSet={(on) => change((now) => (now.type === 'dropShadow' ? showBehind(now, on) : now))}
        />
      )}
    </EffectShell>
  )
}

function showBehind(shadow: DropShadow, on: boolean): DropShadow {
  const hidden = { ...shadow }
  delete hidden.showBehind
  return on ? { ...hidden, showBehind: true } : hidden
}
