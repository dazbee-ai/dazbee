'use client'

// Style's Effects summary (active rows + Glow/Blur/Echo/Lift quick presets) and the `< Effects`
// sub-panel rendered in the edit panel's own place (3×2 preview tile grid, per-effect settings,
// text 3D, and Add another).
import * as Popover from '@radix-ui/react-popover'
import { type CSSProperties, useState } from 'react'

import { alphaOf, type DropShadow, type Effect, type Paint } from '@dazbee/schema'

import { useBesidePanel } from '@/components/editor/beside-panel.ts'
import { EFFECTS_PANEL, OUTLINE_PANEL, setOpen } from '@/components/editor/edit-store.ts'
import { PaintEditor, PaintSwatch } from '@/components/editor/paint/paint-stack.tsx'
import { usePopoverFocus } from '@/components/editor/popover-focus.tsx'
import { KNOBS } from '@/components/editor/styles.ts'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { PlusIcon, SparkleIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER, TOUCH_GAP } from '@/components/ui/looks.ts'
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
import { kindOf, type P, type PanelProps, set, shared, type Style, type Target } from './target.ts'

type Tile = 'none' | 'dropShadow' | 'glow' | 'outline' | 'extrusion' | 'layerBlur' | 'innerShadow' | 'backgroundBlur'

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

const ECHO_EFFECTS: readonly DropShadow[] = [
  { type: 'dropShadow', x: 6, y: 6, blur: 0, spread: 0, color: '#00000055' },
  { type: 'dropShadow', x: 12, y: 12, blur: 0, spread: 0, color: '#00000028' },
]

const LIFT_EFFECT: DropShadow = { type: 'dropShadow', x: 0, y: 4, blur: 32, spread: 0, color: '#00000059' }

const TEXT_TILES: readonly Tile[] = ['none', 'dropShadow', 'glow', 'outline', 'extrusion', 'layerBlur']
const LAYER_TILES: readonly Tile[] = ['none', 'dropShadow', 'glow', 'layerBlur', 'innerShadow', 'backgroundBlur']

const isEcho = (effects: readonly Effect[]) =>
  effects.length >= 2 &&
  effects.some((e) => e.type === 'dropShadow' && e.blur === 0 && e.x === 6 && e.y === 6) &&
  effects.some((e) => e.type === 'dropShadow' && e.blur === 0 && e.x === 12 && e.y === 12)

const isLift = (effects: readonly Effect[]) =>
  effects.some((e) => e.type === 'dropShadow' && e.x === 0 && e.y === 4 && e.blur === 32)

/** Adds a default drop shadow when nothing is active, then opens the `< Effects` sub-panel. */
export function openEffectsPanel(target: Target) {
  const hasAny = target.props.some((pr) => ((pr.effects ?? []) as Effect[]).length > 0 || pr.extrusion !== undefined)
  if (!hasAny) {
    set(target, () => ({ effects: [NEW_EFFECT.dropShadow] }))
  }
  setOpen(EFFECTS_PANEL)
}

/** Compact Style-tab summary: active effect rows (opening `< Effects`) + Glow/Blur/Echo/Lift quick chips. */
export function EffectsSummary({ target }: PanelProps) {
  const t = useMessages().editor
  const p = t.props
  const presets = t.bar.effectPresets
  const lists = target.props.map((pr) => (pr.effects ?? []) as Effect[])
  const first = lists[0] ?? []
  const text = kindOf(target) === 'text'
  const extrusion = text ? sharedExtrusion(target.props) : null

  const write = (to: (now: Effect[]) => Effect[]) =>
    set(target, (now) => ({ effects: to((now.effects ?? []) as Effect[]) }))

  const toggleQuick = (which: 'glow' | 'layerBlur' | 'echo' | 'lift') => {
    if (which === 'echo') {
      const on = lists.every(isEcho)
      write((now) =>
        on
          ? now.filter((e) => !(e.type === 'dropShadow' && e.blur === 0 && (e.x === 6 || e.x === 12)))
          : [...now, ...ECHO_EFFECTS],
      )
      return
    }
    if (which === 'lift') {
      const on = lists.every(isLift)
      write((now) =>
        on
          ? now.filter((e) => !(e.type === 'dropShadow' && e.x === 0 && e.y === 4 && e.blur === 32))
          : [...now, LIFT_EFFECT],
      )
      return
    }
    const on = lists.every((l) => l.some((e) => e.type === which))
    write((now) => (on ? now.filter((e) => e.type !== which) : [...now, NEW_EFFECT[which]]))
  }

  const quickChips = [
    { id: 'glow' as const, label: p.effectShort.glow, on: lists.every((l) => l.some((e) => e.type === 'glow')) },
    {
      id: 'layerBlur' as const,
      label: p.effectShort.layerBlur,
      on: lists.every((l) => l.some((e) => e.type === 'layerBlur')),
    },
    { id: 'echo' as const, label: presets.echo, on: lists.every(isEcho) },
    { id: 'lift' as const, label: presets.lift, on: lists.every(isLift) },
  ]

  return (
    <div className="flex flex-col gap-2" data-testid="effects-summary">
      {first.map((effect, i) => (
        <button
          key={i}
          type="button"
          data-opens={EFFECTS_PANEL}
          onClick={() => setOpen(EFFECTS_PANEL)}
          className={cn(
            'flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-[0.625rem] border border-line bg-bg px-3 text-small text-text hover:border-line-strong',
            FOCUS_RING,
          )}
        >
          <span className="flex min-w-0 items-center gap-2 font-medium">
            <SparkleIcon size={15} aria-hidden className="shrink-0 text-muted" />
            <span className="truncate">{p.effectShort[effect.type]}</span>
          </span>
          <span className="shrink-0 font-mono text-caption text-muted tabular-nums">{effectBrief(effect)}</span>
        </button>
      ))}
      {extrusion && (
        <button
          type="button"
          data-opens={EFFECTS_PANEL}
          onClick={() => setOpen(EFFECTS_PANEL)}
          className={cn(
            'flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-[0.625rem] border border-line bg-bg px-3 text-small text-text hover:border-line-strong',
            FOCUS_RING,
          )}
        >
          <span className="font-medium">{p.tiles.extrusion}</span>
          <span className="shrink-0 font-mono text-caption text-muted tabular-nums">
            {extrusion.depth === 'mixed' ? p.mixed : `${tidy(extrusion.depth)}%`} ·{' '}
            {extrusion.angle === 'mixed' ? p.mixed : `${tidy(extrusion.angle)}°`}
          </span>
        </button>
      )}
      <div className="grid grid-cols-4 gap-1.5">
        {quickChips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            aria-pressed={chip.on}
            data-effect-preset={chip.id}
            onClick={() => toggleQuick(chip.id)}
            className={cn(
              'grid h-8.5 cursor-pointer place-items-center rounded-[0.625rem] border text-caption font-medium transition-colors duration-[var(--chrome-fast)]',
              FOCUS_RING,
              chip.on
                ? 'border-accent bg-accent-soft text-accent-text'
                : 'border-line bg-bg text-muted hover:border-line-strong hover:text-text',
            )}
          >
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function effectBrief(effect: Effect): string {
  if (effect.type === 'dropShadow' || effect.type === 'innerShadow') {
    const pct = Math.round(alphaOf(effect.color) * 100)
    return `${tidy(effect.x)} · ${tidy(effect.y)} · ${tidy(effect.blur)} · ${pct}%`
  }
  if (effect.type === 'glow') {
    const pct = Math.round(alphaOf(effect.color) * 100)
    return `${tidy(effect.blur)} · ${pct}%`
  }
  return `${tidy(effect.radius)}`
}

/** Visual preview swatch style for each `< Effects` tile. */
function tilePreviewStyle(tile: Tile): CSSProperties {
  if (tile === 'dropShadow') return { boxShadow: '2px 3px 0 rgb(0 0 0 / 0.35)' }
  if (tile === 'innerShadow') return { boxShadow: 'inset 2px 2px 4px rgb(0 0 0 / 0.35)' }
  if (tile === 'glow') return { boxShadow: '0 0 8px var(--accent)' }
  if (tile === 'outline') return { boxShadow: '0 0 0 2px var(--text)' }
  if (tile === 'extrusion') return { boxShadow: '2px 2px 0 var(--line-strong), 4px 4px 0 var(--line-strong)' }
  if (tile === 'layerBlur' || tile === 'backgroundBlur') return { filter: 'blur(2px)' }
  return {}
}

/** The `< Effects` sub-panel rendered in the edit panel's own place. */
export function EffectsPanel({ target, brandId, workspaceId }: PanelProps) {
  const t = useMessages()
  const p = t.editor.props
  const b = t.editor.bar
  const lists = target.props.map((pr) => (pr.effects ?? []) as Effect[])
  const list = shared(lists)
  const write = (to: (now: Effect[]) => Effect[]) =>
    set(target, (now) => ({ effects: to((now.effects ?? []) as Effect[]) }))
  const text = kindOf(target) === 'text'
  const tiles = text ? TEXT_TILES : LAYER_TILES
  const extrusion = text ? sharedExtrusion(target.props) : null
  const outlined = (pr: Record<string, unknown>) =>
    ((pr.style as Style | undefined)?.outline as { width: number } | undefined)?.width ?? 0

  const isOn = (tile: Tile): boolean => {
    if (tile === 'outline') return target.props.every((pr) => outlined(pr) > 0)
    if (tile === 'extrusion') return extrusion !== null
    if (tile === 'none')
      return (
        lists.every((l) => l.length === 0) &&
        (!text || target.props.every((pr) => outlined(pr) === 0 && pr.extrusion === undefined))
      )
    return lists.every((l) => l.some((e) => e.type === tile))
  }

  const press = (tile: Tile) => {
    if (tile === 'none') {
      set(target, (now) => ({
        effects: [],
        ...(text ? { style: { ...(now.style as Style), outline: undefined }, ...pickExtrusion(now, false) } : {}),
      }))
      return
    }
    if (tile === 'extrusion') {
      const off = isOn('extrusion')
      set(target, (now) => pickExtrusion(now, !off))
      return
    }
    if (tile === 'outline') {
      setOpen(OUTLINE_PANEL)
      return
    }
    const off = isOn(tile)
    write((now) =>
      off ? now.filter((e) => e.type !== tile) : now.some((e) => e.type === tile) ? now : [...now, NEW_EFFECT[tile]],
    )
  }

  const labelOf = (tile: Tile) =>
    tile === 'none' || tile === 'outline' || tile === 'extrusion' ? p.tiles[tile] : p.effectShort[tile]

  const empty = list !== 'mixed' && list.length === 0 && extrusion === null

  return (
    <div className="flex flex-col gap-3.5" data-testid="effects-panel">
      <div role="group" aria-label={p.effects} data-testid="effect-tiles" className="grid grid-cols-3 gap-1.5">
        {tiles.map((tile) => {
          const active = isOn(tile)
          const label = labelOf(tile)
          return (
            <button
              key={tile}
              type="button"
              aria-pressed={active}
              data-tile={tile}
              onClick={() => press(tile)}
              className={cn(
                'flex h-16 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border bg-bg text-caption font-medium transition-colors duration-[var(--chrome-fast)]',
                FOCUS_RING,
                active
                  ? 'border-accent text-text shadow-[inset_0_0_0_1px_var(--accent)]'
                  : 'border-line text-muted hover:border-line-strong hover:text-text',
              )}
            >
              <span aria-hidden className="block h-4.5 w-6.5 rounded-[5px] bg-surface" style={tilePreviewStyle(tile)} />
              <span className="truncate">{label}</span>
            </button>
          )
        })}
      </div>

      {!empty && (
        <div className="flex flex-col gap-3.5 border-t border-line pt-3.5" data-testid="effects-card">
          {extrusion && (
            <ExtrusionFields
              extrusion={extrusion}
              target={target}
              brandId={brandId}
              workspaceId={workspaceId}
              p={p}
              onRemove={() => press('extrusion')}
            />
          )}
          {list === 'mixed' ? (
            <div className="flex items-center justify-between gap-2 text-caption text-muted">
              {p.mixedList}
              <button
                type="button"
                onClick={() => write(() => [])}
                className="cursor-pointer font-medium text-accent-text hover:underline"
              >
                {p.useOne}
              </button>
            </div>
          ) : (
            list.map((effect, i) => (
              <EffectRow
                key={i}
                effect={effect}
                i={i}
                target={target}
                workspaceId={workspaceId}
                brandId={brandId}
                p={p}
                write={write}
              />
            ))
          )}
          <div className="border-t border-line pt-3">
            <div className="relative flex items-center gap-1.5 text-caption font-medium text-muted">
              <PlusIcon size={14} aria-hidden className="shrink-0" />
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
                    write((now) => [...(list === 'mixed' ? [] : now), fresh])
                  }}
                  className="h-8 w-full border-0 bg-transparent px-1 text-caption font-medium text-muted shadow-none hover:text-text"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function EffectRow({
  effect,
  i,
  target,
  workspaceId,
  brandId,
  p,
  write,
}: {
  effect: Effect
  i: number
  target: Target
  workspaceId: string
  brandId: string
  p: P
  write: (to: (now: Effect[]) => Effect[]) => void
}) {
  const [open, setPickerOpen] = useState(false)
  const beside = useBesidePanel()
  const focus = usePopoverFocus()
  const change = (to: (now: Effect) => Effect) => write((now) => now.map((x, j) => (j === i ? to(x) : x)))
  const effectName = p.effectShort[effect.type]
  const colorOpacity = 'color' in effect ? `${Math.round(alphaOf(effect.color) * 100)}%` : ''

  return (
    <div className={cn('flex flex-col gap-2.5', TOUCH_GAP)} data-item={`effects-${i}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-small font-semibold text-text">{effectName}</span>
        <button
          type="button"
          aria-label={format(p.remove, { name: effectName.toLowerCase(), n: i + 1 })}
          title={format(p.remove, { name: effectName.toLowerCase(), n: i + 1 })}
          onClick={() => write((now) => now.filter((_, j) => j !== i))}
          className={cn(
            'grid size-7 cursor-pointer place-items-center rounded-lg text-muted hover:bg-hover hover:text-text',
            FOCUS_RING,
          )}
        >
          <TrashIcon size={15} aria-hidden />
        </button>
      </div>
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
              className="h-9 bg-bg"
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
          open={open}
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
                'flex h-9 w-full cursor-pointer items-center gap-2 rounded-[0.625rem] border bg-bg px-3 text-small font-medium text-text hover:border-line-strong',
                FOCUS_RING,
                open ? 'border-transparent outline-[1.5px] outline-accent' : 'border-line',
              )}
            >
              <PaintSwatch
                paint={{ type: 'solid', color: effect.color }}
                workspaceId={workspaceId}
                brandId={brandId}
                className="size-5 shrink-0"
              />
              <span className="min-w-0 flex-1 truncate text-start font-mono">
                {hexOf(effect.color).replace(/^#/, '').toUpperCase()}
              </span>
              <span className="shrink-0 font-mono text-caption text-muted tabular-nums">{colorOpacity}</span>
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
              className={cn(POPOVER, 'w-80 rounded-2xl border-line-strong bg-bg shadow-panel')}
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
  )
}

function showBehind(shadow: DropShadow, on: boolean): DropShadow {
  const hidden = { ...shadow }
  delete hidden.showBehind
  return on ? { ...hidden, showBehind: true } : hidden
}
