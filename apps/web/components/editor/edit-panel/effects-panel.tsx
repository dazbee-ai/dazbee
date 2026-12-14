'use client'

// Inline Effects section: single row of tonal quick toggles (Shadow, Glow, Blur, Lift — or 3D for
// text; zero duplicate Outline tile!), inline expandable active effect cards with direct Trash
// removal, and a subtle "+ Add another" selector for Inner shadow, Background blur, or stacking.
import * as Popover from '@radix-ui/react-popover'
import { useState } from 'react'

import { alphaOf, type DropShadow, type Effect, type Paint } from '@dazbee/schema'

import { useBesidePanel } from '@/components/editor/beside-panel.ts'
import { PaintEditor, PaintSwatch } from '@/components/editor/paint/paint-stack.tsx'
import { usePopoverFocus } from '@/components/editor/popover-focus.tsx'
import { KNOBS } from '@/components/editor/styles.ts'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { CaretDownIcon, CaretRightIcon, PlusIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER, TOUCH_FIELD } from '@/components/ui/looks.ts'
import { Select } from '@/components/ui/select.tsx'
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

const EFFECT_FIELDS = {
  dropShadow: ['x', 'y', 'blur', 'spread'],
  innerShadow: ['x', 'y', 'blur', 'spread'],
  glow: ['blur', 'spread'],
  layerBlur: ['radius'],
  backgroundBlur: ['radius'],
} as const

const NEW_EFFECT: Record<Effect['type'], Effect> = {
  dropShadow: { type: 'dropShadow', x: 0, y: 8, blur: 24, spread: 0, color: '#0000004D' },
  innerShadow: { type: 'innerShadow', x: 0, y: 4, blur: 12, spread: 0, color: '#00000040' },
  glow: { type: 'glow', blur: 24, spread: 0, color: '#FF48B080' },
  layerBlur: { type: 'layerBlur', radius: 8 },
  backgroundBlur: { type: 'backgroundBlur', radius: 16 },
}

const LIFT_EFFECT: DropShadow = { type: 'dropShadow', x: 0, y: 4, blur: 32, spread: 0, color: '#00000059' }

const isLift = (effects: readonly Effect[]) =>
  effects.some((e) => e.type === 'dropShadow' && e.x === 0 && e.y === 4 && e.blur === 32)

/** Whether the selected layers currently have any active effect or text extrusion. */
export function hasEffects(target: Target): boolean {
  if (kindOf(target) === 'text' && sharedExtrusion(target.props) !== null) return true
  return target.props.some((pr) => ((pr.effects ?? []) as Effect[]).length > 0)
}

/** Adds a default drop shadow to the selection. */
export function addDefaultEffect(target: Target) {
  set(target, (now) => ({ effects: [...((now.effects ?? []) as Effect[]), NEW_EFFECT.dropShadow] }))
}

/** Inline Effects controls: quick toggle chips + inline expandable effect cards + Add another. */
export function InlineEffects({ target, brandId, workspaceId }: PanelProps) {
  const t = useMessages().editor
  const p = t.props
  const b = t.bar
  const [expanded, setExpanded] = useState<string | null>(null)
  const lists = target.props.map((pr) => (pr.effects ?? []) as Effect[])
  const list = shared(lists)
  const text = kindOf(target) === 'text'
  const extrusion = text ? sharedExtrusion(target.props) : null

  const write = (to: (now: Effect[]) => Effect[]) =>
    set(target, (now) => ({ effects: to((now.effects ?? []) as Effect[]) }))

  type QuickId = 'dropShadow' | 'glow' | 'layerBlur' | 'lift' | 'extrusion'

  const toggleQuick = (which: QuickId) => {
    if (which === 'extrusion') {
      const off = extrusion !== null
      set(target, (now) => pickExtrusion(now, !off))
      setExpanded(off ? null : 'extrusion')
      return
    }
    if (which === 'lift') {
      const on = lists.every(isLift)
      write((now) =>
        on
          ? now.filter((e) => !(e.type === 'dropShadow' && e.x === 0 && e.y === 4 && e.blur === 32))
          : [...now, LIFT_EFFECT],
      )
      setExpanded(on ? null : `effect-${lists[0]?.length ?? 0}`)
      return
    }
    const on = lists.every((l) => l.some((e) => e.type === which))
    write((now) => (on ? now.filter((e) => e.type !== which) : [...now, NEW_EFFECT[which]]))
    setExpanded(on ? null : `effect-${lists[0]?.length ?? 0}`)
  }

  const quickChips: { id: QuickId; label: string; on: boolean }[] = [
    {
      id: 'dropShadow',
      label: p.effectShort.dropShadow,
      on: lists.every((l) => l.some((e) => e.type === 'dropShadow' && !(e.x === 0 && e.y === 4 && e.blur === 32))),
    },
    { id: 'glow', label: p.effectShort.glow, on: lists.every((l) => l.some((e) => e.type === 'glow')) },
    { id: 'layerBlur', label: p.effectShort.layerBlur, on: lists.every((l) => l.some((e) => e.type === 'layerBlur')) },
    text
      ? { id: 'extrusion', label: p.tiles.extrusion, on: extrusion !== null }
      : { id: 'lift', label: b.effectPresets.lift, on: lists.every(isLift) },
  ]

  const hasAny = list === 'mixed' || list.length > 0 || extrusion !== null

  return (
    <div className="flex flex-col gap-2" data-testid="effects-panel">
      <div className="grid grid-cols-4 gap-1.5" data-testid="effect-tiles">
        {quickChips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            aria-pressed={chip.on}
            data-effect-preset={chip.id}
            onClick={() => toggleQuick(chip.id)}
            className={cn(
              'grid h-8 cursor-pointer place-items-center rounded-md border px-1.5 text-caption font-medium transition-colors duration-[var(--chrome-fast)]',
              TOUCH_FIELD,
              FOCUS_RING,
              chip.on
                ? 'border-transparent bg-accent-soft text-accent-text'
                : 'border-transparent bg-field text-muted hover:border-line-strong hover:text-text',
            )}
          >
            <span className="truncate">{chip.label}</span>
          </button>
        ))}
      </div>

      {hasAny && (
        <div className="flex flex-col gap-1.5" data-testid="effects-card">
          {extrusion && (
            <div
              className={cn(
                'overflow-hidden rounded-md border bg-field transition-colors duration-[var(--chrome-fast)]',
                expanded === 'extrusion' ? 'border-line' : 'border-transparent hover:border-line-strong',
              )}
            >
              <div className={cn('flex h-8 items-center gap-1.5 px-2', TOUCH_FIELD)}>
                <button
                  type="button"
                  aria-expanded={expanded === 'extrusion'}
                  onClick={() => setExpanded((cur) => (cur === 'extrusion' ? null : 'extrusion'))}
                  className={cn(
                    'flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-sm text-start text-caption font-medium text-text',
                    FOCUS_RING,
                  )}
                >
                  {expanded === 'extrusion' ? (
                    <CaretDownIcon size={12} aria-hidden className="shrink-0 text-muted" />
                  ) : (
                    <CaretRightIcon size={12} aria-hidden className="shrink-0 text-muted rtl:-scale-x-100" />
                  )}
                  <span className="truncate">{p.tiles.extrusion}</span>
                  <span className="ms-auto shrink-0 font-mono text-micro text-muted tabular-nums">
                    {extrusion.depth === 'mixed' ? p.mixed : `${tidy(extrusion.depth)}%`}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={format(p.remove, { name: p.tiles.extrusion, n: 1 })}
                  onClick={() => toggleQuick('extrusion')}
                  className={cn(
                    'grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-subtle transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text',
                    FOCUS_RING,
                  )}
                >
                  <TrashIcon size={13} aria-hidden />
                </button>
              </div>
              {expanded === 'extrusion' && (
                <div className="border-t border-line pt-2.5 pb-1">
                  <ExtrusionFields
                    extrusion={extrusion}
                    target={target}
                    brandId={brandId}
                    workspaceId={workspaceId}
                    p={p}
                  />
                </div>
              )}
            </div>
          )}

          {list === 'mixed' ? (
            <div className="flex items-center justify-between gap-2 rounded-md border border-transparent bg-field px-2.5 py-1.5 text-caption text-muted">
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
                  onToggle={() => setExpanded((cur) => (cur === rowId ? null : rowId))}
                  target={target}
                  workspaceId={workspaceId}
                  brandId={brandId}
                  p={p}
                  write={write}
                />
              )
            })
          )}

          <div className="flex items-center gap-1 pt-0.5 text-caption font-medium text-muted">
            <PlusIcon size={13} aria-hidden className="shrink-0" />
            <div className="min-w-0 flex-1">
              <Select
                name="add-effect"
                label={b.addAnother}
                value=""
                placeholder={b.addAnother}
                options={(Object.keys(NEW_EFFECT) as Effect['type'][]).map((type) => ({
                  value: type,
                  label: p.effect[type],
                }))}
                onChange={(type) => {
                  const fresh = NEW_EFFECT[type as Effect['type']]
                  const nextIndex = list === 'mixed' ? 0 : list.length
                  write((now) => [...(list === 'mixed' ? [] : now), fresh])
                  setExpanded(`effect-${nextIndex}`)
                }}
                className="h-8 w-full border-0 bg-transparent px-1 text-caption font-medium text-muted shadow-none hover:text-text"
              />
            </div>
          </div>
        </div>
      )}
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
  const effectName = p.effectShort[effect.type]
  const colorOpacity = 'color' in effect ? `${Math.round(alphaOf(effect.color) * 100)}%` : ''

  return (
    <div
      className={cn(
        'overflow-hidden rounded-md border bg-field transition-colors duration-[var(--chrome-fast)]',
        expanded ? 'border-line' : 'border-transparent hover:border-line-strong',
      )}
      data-item={`effects-${i}`}
    >
      <div className={cn('flex h-8 items-center gap-1.5 px-2', TOUCH_FIELD)}>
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
          <span className="truncate">{effectName}</span>
          <span className="ms-auto shrink-0 font-mono text-micro text-muted tabular-nums">{effectBrief(effect)}</span>
        </button>
        <button
          type="button"
          aria-label={format(p.remove, { name: effectName.toLowerCase(), n: i + 1 })}
          title={format(p.remove, { name: effectName.toLowerCase(), n: i + 1 })}
          onClick={() => write((now) => now.filter((_, j) => j !== i))}
          className={cn(
            'grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-subtle transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text',
            FOCUS_RING,
          )}
        >
          <TrashIcon size={13} aria-hidden />
        </button>
      </div>

      {expanded && (
        <div className="flex flex-col gap-2.5 border-t border-line pt-2.5 pb-1">
          <div className={KNOBS}>
            {EFFECT_FIELDS[effect.type].map((field) => {
              const value = (effect as unknown as Record<string, number>)[field] ?? 0
              const far =
                field === 'x' || field === 'y'
                  ? LIMITS.effectOffset
                  : field === 'spread'
                    ? LIMITS.effectSpread
                    : LIMITS.effectBlur
              const min =
                field === 'x' || field === 'y' || (field === 'spread' && effect.type === 'dropShadow') ? -far : 0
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
        </div>
      )}
    </div>
  )
}

function showBehind(shadow: DropShadow, on: boolean): DropShadow {
  const hidden = { ...shadow }
  delete hidden.showBehind
  return on ? { ...hidden, showBehind: true } : hidden
}
