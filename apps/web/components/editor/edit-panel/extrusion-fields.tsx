'use client'

// Text's 3D extrusion inside the < Effects sub-panel: Depth and Angle sliders, 3D sides radio
// choice (darker shade vs chosen colour), and a Studio colour row opening the floating picker.
import * as Popover from '@radix-ui/react-popover'
import { useState } from 'react'

import { alphaOf, type Paint } from '@dazbee/schema'

import { useBesidePanel } from '@/components/editor/beside-panel.ts'
import { PaintEditor, PaintSwatch } from '@/components/editor/paint/paint-stack.tsx'
import { usePopoverFocus } from '@/components/editor/popover-focus.tsx'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { TrashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { hexOf } from '@/lib/colour.ts'
import { format } from '@/lib/i18n/index.ts'

import { anglePatch, depthPatch, type SharedExtrusion, SIDE_COLOURS, sideColourPatch, sidesPatch } from './extrusion.ts'
import { SliderField } from './slider-field.tsx'
import { type P, set, type Target } from './target.ts'

export function ExtrusionFields({
  extrusion,
  target,
  brandId,
  workspaceId,
  p,
  onRemove,
}: {
  extrusion: SharedExtrusion
  target: Target
  brandId: string
  workspaceId: string
  p: P
  onRemove: () => void
}) {
  const [open, setOpen] = useState(false)
  const beside = useBesidePanel()
  const focus = usePopoverFocus()
  const name = p.tiles.extrusion
  const color = extrusion.color && extrusion.color !== 'mixed' ? extrusion.color : '#1B1E1CFF'
  const paint: Paint = { type: 'solid', color }
  const hex = hexOf(color).replace(/^#/, '').toUpperCase()
  const opacityPct = `${Math.round(alphaOf(color) * 100)}%`

  return (
    <div className="flex flex-col gap-3" data-item="text-extrusion">
      <div className="flex items-center justify-between gap-2">
        <span className="text-small font-semibold text-text">{name}</span>
        <button
          type="button"
          aria-label={format(p.remove, { name, n: 1 })}
          title={format(p.remove, { name, n: 1 })}
          onClick={onRemove}
          className={cn(
            'grid size-7 cursor-pointer place-items-center rounded-lg text-muted hover:bg-hover hover:text-text',
            FOCUS_RING,
          )}
        >
          <TrashIcon size={15} aria-hidden />
        </button>
      </div>

      <SliderField
        label={p.extrusionDepth}
        name={format(p.effectFieldName, { effect: name, n: 1, field: p.extrusionDepth })}
        value={extrusion.depth}
        min={0}
        max={100}
        unit="%"
        editor={target.editor}
        onSet={(depth) => set(target, (now) => depthPatch(now, () => depth))}
        onEach={(change) => set(target, (now) => depthPatch(now, change))}
      />

      <SliderField
        label={p.extrusionAngle}
        name={format(p.effectFieldName, { effect: name, n: 1, field: p.extrusionAngle })}
        value={extrusion.angle}
        min={0}
        max={360}
        unit="°"
        editor={target.editor}
        onSet={(angle) => set(target, (now) => anglePatch(now, () => angle))}
        onEach={(change) => set(target, (now) => anglePatch(now, change))}
      />

      <div
        className="flex flex-col gap-2"
        role="radiogroup"
        aria-label={p.extrusionSidesBy}
        data-testid="extrusion-sides"
      >
        <span className="text-caption text-muted">{p.extrusionSides}</span>
        {SIDE_COLOURS.map((choice) => {
          const active = extrusion.sides === choice
          return (
            <button
              key={choice}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => set(target, (now) => sidesPatch(now, choice))}
              className={cn(
                'flex cursor-pointer items-center gap-2.5 rounded-lg py-0.5 text-start text-small text-text',
                FOCUS_RING,
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'grid size-4 shrink-0 place-items-center rounded-full border transition-colors',
                  active ? 'border-accent bg-accent' : 'border-line-strong bg-bg',
                )}
              >
                {active && <span className="size-1.5 rounded-full bg-on-accent" />}
              </span>
              <span>{p.extrusionSideColours[choice]}</span>
            </button>
          )
        })}
      </div>

      {extrusion.sides === 'colour' && (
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
              aria-label={p.extrusionSides}
              data-testid="extrusion-colour"
              className={cn(
                'flex h-9 w-full cursor-pointer items-center gap-2 rounded-[0.625rem] border bg-bg px-3 text-small font-medium text-text hover:border-line-strong',
                FOCUS_RING,
                open ? 'border-transparent outline-[1.5px] outline-accent' : 'border-line',
              )}
            >
              <PaintSwatch paint={paint} workspaceId={workspaceId} brandId={brandId} className="size-5 shrink-0" />
              <span className="min-w-0 flex-1 truncate text-start font-mono">
                {extrusion.color === 'mixed' ? p.mixed : hex}
              </span>
              {extrusion.color !== 'mixed' && (
                <span className="shrink-0 font-mono text-caption text-muted tabular-nums">{opacityPct}</span>
              )}
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side={beside.side}
              align="start"
              sideOffset={beside.sideOffset}
              collisionPadding={12}
              aria-label={p.extrusionSides}
              {...focus.content}
              className={cn(POPOVER, 'w-80 rounded-2xl border-line-strong bg-bg shadow-panel')}
            >
              {focus.back}
              <ViewOnlyFieldset>
                <PaintEditor
                  paint={paint}
                  workspaceId={workspaceId}
                  brandId={brandId}
                  editor={target.editor}
                  p={p}
                  onSet={(to) =>
                    set(target, (now) =>
                      sideColourPatch(now, (was) => {
                        const next = to({ type: 'solid', color: was ?? '#1B1E1CFF' })
                        return next.type === 'solid' ? next.color : (was ?? '#1B1E1CFF')
                      }),
                    )
                  }
                />
              </ViewOnlyFieldset>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </div>
  )
}
