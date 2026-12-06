'use client'

// The Outline section (in Style) and the < Outline sub-panel (in the edit panel's own place):
// supports both text outlines (`style.outline` with Over/Under) and shape/box/photo strokes
// (`strokes` with None/Solid/Dashed, colour, width slider, align, dashes, and Add another).
import * as Popover from '@radix-ui/react-popover'
import { useState } from 'react'

import { alphaOf, type Paint, type TextStyle } from '@dazbee/schema'

import { useBesidePanel } from '@/components/editor/beside-panel.ts'
import { OUTLINE_PANEL, setOpen } from '@/components/editor/edit-store.ts'
import { PaintEditor, PaintRow, PaintSwatch } from '@/components/editor/paint/paint-stack.tsx'
import { usePopoverFocus } from '@/components/editor/popover-focus.tsx'
import { ListBody } from '@/components/editor/reorder-list.tsx'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { PlusIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { hexOf } from '@/lib/colour.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { Choice, Segments } from './fields.tsx'
import { clamp } from './number-field.tsx'
import { SliderField } from './slider-field.tsx'
import { kindOf, type PanelProps, set, shared, type Style, type Target } from './target.ts'

type Stroke = {
  paint: Paint
  width: number
  align: 'inside' | 'center' | 'outside'
  dashes?: number[]
  dashOffset?: number
  cap?: 'butt' | 'round' | 'square'
  join?: 'miter' | 'round' | 'bevel'
}

type TextOutline = NonNullable<TextStyle['outline']>
type StrokeLook = 'none' | 'solid' | 'dashed'

const NEW_STROKE: Stroke = { paint: { type: 'solid', color: '#1B1E1CFF' }, width: 2, align: 'center' }
const NEW_TEXT_OUTLINE: TextOutline = { width: 2, color: '#1B1E1CFF' }
const DASHES = [8, 4]
const STROKE_LOOKS: readonly StrokeLook[] = ['none', 'solid', 'dashed']

const dashed = (stroke: Stroke) => (stroke.dashes?.length ?? 0) > 0

function solidOf(stroke: Stroke): Stroke {
  const next = { ...stroke }
  delete next.dashes
  delete next.dashOffset
  return next
}

/** Adds a default outline if none is set yet, then opens the `< Outline` sub-panel. */
export function openOutlinePanel(target: Target) {
  if (kindOf(target) === 'text') {
    const hasOutline = target.props.some(
      (pr) => (((pr.style as Style).outline as TextOutline | undefined)?.width ?? 0) > 0,
    )
    if (!hasOutline) {
      set(target, (now) => ({ style: { ...(now.style as Style), outline: NEW_TEXT_OUTLINE } }))
    }
  } else {
    const hasStroke = target.props.some((pr) => ((pr.strokes ?? []) as Stroke[]).length > 0)
    if (!hasStroke) {
      set(target, () => ({ strokes: [NEW_STROKE] }))
    }
  }
  setOpen(OUTLINE_PANEL)
}

/** Compact summary row inside Style's Outline section; clicking opens `< Outline`. */
export function OutlineSummary({ target, workspaceId, brandId }: PanelProps) {
  const t = useMessages().editor
  const isText = kindOf(target) === 'text'
  if (isText) {
    const first = (target.props[0].style as Style).outline as TextOutline | undefined
    if (!first || first.width <= 0) return null
    const paint: Paint = { type: 'solid', color: first.color }
    const hex = hexOf(first.color).replace(/^#/, '').toUpperCase()
    return (
      <button
        type="button"
        data-opens={OUTLINE_PANEL}
        data-testid="outline-row"
        onClick={() => setOpen(OUTLINE_PANEL)}
        className={cn(
          'flex h-9 w-full cursor-pointer items-center gap-2 rounded-[0.625rem] border border-line bg-bg px-3 text-small font-medium text-text hover:border-line-strong',
          FOCUS_RING,
        )}
      >
        <PaintSwatch paint={paint} workspaceId={workspaceId} brandId={brandId} className="size-5 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-start font-mono">{hex}</span>
        <span className="shrink-0 font-mono text-caption text-muted tabular-nums">{tidy(first.width)}</span>
      </button>
    )
  }

  const strokes = (target.props[0].strokes ?? []) as Stroke[]
  const first = strokes[0]
  if (!first) return null
  const label =
    first.paint.type === 'solid'
      ? hexOf(first.paint.color).replace(/^#/, '').toUpperCase()
      : t.props.paintShort[first.paint.type]
  return (
    <button
      type="button"
      data-opens={OUTLINE_PANEL}
      data-testid="outline-row"
      onClick={() => setOpen(OUTLINE_PANEL)}
      className={cn(
        'flex h-9 w-full cursor-pointer items-center gap-2 rounded-[0.625rem] border border-line bg-bg px-3 text-small font-medium text-text hover:border-line-strong',
        FOCUS_RING,
      )}
    >
      <PaintSwatch paint={first.paint} workspaceId={workspaceId} brandId={brandId} className="size-5 shrink-0" />
      <span className={cn('min-w-0 flex-1 truncate text-start', first.paint.type === 'solid' && 'font-mono')}>
        {label}
      </span>
      <span className="shrink-0 font-mono text-caption text-muted tabular-nums">{tidy(first.width)}</span>
    </button>
  )
}

/** The `< Outline` sub-panel rendered in the edit panel's own place. */
export function StrokePanel({ target, workspaceId, brandId }: PanelProps) {
  if (kindOf(target) === 'text') {
    return <TextOutlineSubPanel target={target} workspaceId={workspaceId} brandId={brandId} />
  }
  return <ShapeOutlineSubPanel target={target} workspaceId={workspaceId} brandId={brandId} />
}

function TextOutlineSubPanel({
  target,
  workspaceId,
  brandId,
}: {
  target: Target
  workspaceId: string
  brandId: string
}) {
  const t = useMessages().editor
  const b = t.bar.strokeLook
  const p = t.props
  const [open, setPickerOpen] = useState(false)
  const beside = useBesidePanel()
  const focus = usePopoverFocus()

  const outlines = target.props.map((pr) => (pr.style as Style).outline as TextOutline | undefined)
  const first = outlines[0]
  const look: StrokeLook | 'mixed' = outlines.every((o) => !o || o.width <= 0)
    ? 'none'
    : outlines.every((o) => o && o.width > 0)
      ? 'solid'
      : 'mixed'

  const writeOutline = (to: (now: TextOutline | undefined) => TextOutline | undefined) =>
    set(target, (now) => ({
      style: { ...(now.style as Style), outline: to((now.style as Style).outline as TextOutline | undefined) },
    }))

  const activePaint: Paint = { type: 'solid', color: first?.color ?? NEW_TEXT_OUTLINE.color }
  const hex = hexOf(activePaint.color).replace(/^#/, '').toUpperCase()
  const opacityPct = `${Math.round(alphaOf(activePaint.color) * 100)}%`
  const drawn = shared(outlines.map((o) => (o?.under ? 'under' : 'over'))) as 'over' | 'under' | 'mixed'
  const width = shared(outlines.map((o) => o?.width ?? 0))

  return (
    <div className="flex flex-col gap-3.5" data-testid="outline-panel">
      <Segments
        name={b.title}
        value={look}
        options={STROKE_LOOKS}
        labels={{ none: b.none, solid: b.solid, dashed: b.dashed }}
        offChoices={['dashed']}
        onSet={(next) => {
          if (next === 'none') writeOutline(() => undefined)
          else writeOutline((now) => (now && now.width > 0 ? now : NEW_TEXT_OUTLINE))
        }}
      />

      {look !== 'none' && (
        <>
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
                aria-label={format(p.strokeColour, { n: 1 })}
                data-testid="outline-colour"
                className={cn(
                  'flex h-9 w-full cursor-pointer items-center gap-2 rounded-[0.625rem] border bg-bg px-3 text-small font-medium text-text hover:border-line-strong',
                  FOCUS_RING,
                  open ? 'border-transparent outline-[1.5px] outline-accent' : 'border-line',
                )}
              >
                <PaintSwatch
                  paint={activePaint}
                  workspaceId={workspaceId}
                  brandId={brandId}
                  className="size-5 shrink-0"
                />
                <span className="min-w-0 flex-1 truncate text-start font-mono">{hex}</span>
                <span className="shrink-0 font-mono text-caption text-muted tabular-nums">{opacityPct}</span>
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                side={beside.side}
                align="start"
                sideOffset={beside.sideOffset}
                collisionPadding={12}
                aria-label={format(p.strokeColour, { n: 1 })}
                {...focus.content}
                className={cn(POPOVER, 'w-80 rounded-2xl border-line-strong bg-bg shadow-panel')}
              >
                {focus.back}
                <ViewOnlyFieldset>
                  <PaintEditor
                    paint={activePaint}
                    workspaceId={workspaceId}
                    brandId={brandId}
                    editor={target.editor}
                    p={p}
                    onSet={(to) =>
                      writeOutline((now) => {
                        const cur = now ?? NEW_TEXT_OUTLINE
                        const next = to({ type: 'solid', color: cur.color })
                        return next.type === 'solid' ? { ...cur, color: next.color } : cur
                      })
                    }
                  />
                </ViewOnlyFieldset>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>

          <SliderField
            label={b.width}
            name={b.widthName}
            value={width}
            min={0.5}
            max={24}
            step={0.5}
            editor={target.editor}
            onSet={(v) => writeOutline((now) => ({ ...(now ?? NEW_TEXT_OUTLINE), width: tidy(clamp(v, 0.5, 24)) }))}
            onEach={(change) =>
              writeOutline((now) => {
                const cur = now ?? NEW_TEXT_OUTLINE
                return { ...cur, width: tidy(clamp(change(cur.width), 0.5, 24)) }
              })
            }
          />

          <div className="flex items-center gap-2">
            <span className="w-[4.25rem] shrink-0 text-caption text-muted">{b.drawn}</span>
            <div className="min-w-0 flex-1">
              <Segments
                name={b.drawn}
                value={drawn}
                options={['over', 'under'] as const}
                labels={{ over: b.over, under: b.under }}
                onSet={(place) =>
                  writeOutline((now) => {
                    const cur = now ?? NEW_TEXT_OUTLINE
                    return place === 'under' ? { ...cur, under: true } : { width: cur.width, color: cur.color }
                  })
                }
              />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function ShapeOutlineSubPanel({
  target,
  workspaceId,
  brandId,
}: {
  target: Target
  workspaceId: string
  brandId: string
}) {
  const t = useMessages().editor
  const b = t.bar.strokeLook
  const p = t.props
  const [open, setPickerOpen] = useState(false)
  const beside = useBesidePanel()
  const focus = usePopoverFocus()

  const lists = target.props.map((pr) => (pr.strokes ?? []) as Stroke[])
  const look: StrokeLook | 'mixed' = lists.every((l) => l.length === 0)
    ? 'none'
    : lists.every((l) => l.length > 0 && l.every(dashed))
      ? 'dashed'
      : lists.every((l) => l.length > 0 && !l.some(dashed))
        ? 'solid'
        : 'mixed'

  const pickLook = (to: StrokeLook) =>
    set(target, (now) => {
      const strokes = (now.strokes ?? []) as Stroke[]
      if (to === 'none') return { strokes: [] }
      const kept = strokes.length > 0 ? strokes : [NEW_STROKE]
      return {
        strokes: kept.map((stroke) =>
          to === 'solid' ? solidOf(stroke) : dashed(stroke) ? stroke : { ...stroke, dashes: DASHES },
        ),
      }
    })

  const first = lists[0]?.[0] ?? NEW_STROKE
  const widths = shared(lists.flatMap((l) => l.map((stroke) => stroke.width)))
  const aligns = shared(lists.flatMap((l) => l.map((stroke) => stroke.align)))
  const setWidths = (to: (now: number) => number) =>
    set(target, (now) => ({
      strokes: ((now.strokes ?? []) as Stroke[]).map((stroke) => ({
        ...stroke,
        width: tidy(clamp(to(stroke.width), 0.5)),
      })),
    }))
  const setFirstPaint = (to: (now: Paint) => Paint) =>
    set(target, (now) => {
      const strokes = (now.strokes ?? []) as Stroke[]
      if (strokes.length === 0) return { strokes: [{ ...NEW_STROKE, paint: to(NEW_STROKE.paint) }] }
      return { strokes: strokes.map((s, i) => (i === 0 ? { ...s, paint: to(s.paint) } : s)) }
    })

  const paintLabel =
    first.paint.type === 'solid'
      ? hexOf(first.paint.color).replace(/^#/, '').toUpperCase()
      : p.paintShort[first.paint.type]
  const opacityPct = `${Math.round((first.paint.type === 'solid' ? alphaOf(first.paint.color) : (first.paint.opacity ?? 1)) * 100)}%`

  return (
    <div className="flex flex-col gap-3.5" data-testid="outline-panel">
      <Segments
        name={b.title}
        value={look}
        options={STROKE_LOOKS}
        labels={{ none: b.none, solid: b.solid, dashed: b.dashed }}
        onSet={pickLook}
      />

      {look !== 'none' && (
        <>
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
                aria-label={format(p.strokeColour, { n: 1 })}
                data-testid="outline-colour"
                className={cn(
                  'flex h-9 w-full cursor-pointer items-center gap-2 rounded-[0.625rem] border bg-bg px-3 text-small font-medium text-text hover:border-line-strong',
                  FOCUS_RING,
                  open ? 'border-transparent outline-[1.5px] outline-accent' : 'border-line',
                )}
              >
                <PaintSwatch
                  paint={first.paint}
                  workspaceId={workspaceId}
                  brandId={brandId}
                  className="size-5 shrink-0"
                />
                <span className={cn('min-w-0 flex-1 truncate text-start', first.paint.type === 'solid' && 'font-mono')}>
                  {paintLabel}
                </span>
                <span className="shrink-0 font-mono text-caption text-muted tabular-nums">{opacityPct}</span>
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                side={beside.side}
                align="start"
                sideOffset={beside.sideOffset}
                collisionPadding={12}
                aria-label={format(p.strokeColour, { n: 1 })}
                {...focus.content}
                className={cn(POPOVER, 'w-80 rounded-2xl border-line-strong bg-bg shadow-panel')}
              >
                {focus.back}
                <ViewOnlyFieldset>
                  <PaintEditor
                    paint={first.paint}
                    workspaceId={workspaceId}
                    brandId={brandId}
                    editor={target.editor}
                    p={p}
                    onSet={setFirstPaint}
                  />
                </ViewOnlyFieldset>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>

          <SliderField
            label={b.width}
            name={b.widthName}
            value={widths}
            min={0.5}
            max={24}
            step={0.5}
            editor={target.editor}
            onSet={(v) => setWidths(() => v)}
            onEach={(change) => setWidths(change)}
          />

          <div className="flex items-center gap-2">
            <span className="w-[4.25rem] shrink-0 text-caption text-muted">{b.position}</span>
            <div className="min-w-0 flex-1">
              <Choice
                name={format(p.strokeAlign, { n: 1 })}
                value={aligns}
                options={['inside', 'center', 'outside'] as const}
                labels={p.aligns}
                onSet={(align) =>
                  set(target, (now) => ({
                    strokes: ((now.strokes ?? []) as Stroke[]).map((s) => ({ ...s, align })),
                  }))
                }
              />
            </div>
          </div>

          <div className="border-t border-line pt-3">
            {lists[0] && lists[0].length > 1 ? (
              <ListBody<Stroke>
                title={b.outlines}
                p={p}
                target={target}
                field="strokes"
                fresh={NEW_STROKE}
                topFirst
                item={p.stroke}
                testId="stroke-list"
                render={(stroke, n, change) => (
                  <PaintRow
                    paint={stroke.paint}
                    name={format(p.strokeColour, { n })}
                    workspaceId={workspaceId}
                    brandId={brandId}
                    editor={target.editor}
                    p={p}
                    onSet={(to) => change((now) => ({ ...now, paint: to(now.paint) }))}
                  />
                )}
              />
            ) : (
              <button
                type="button"
                data-testid="add-outline"
                onClick={() => set(target, (now) => ({ strokes: [...((now.strokes ?? []) as Stroke[]), NEW_STROKE] }))}
                className="inline-flex cursor-pointer items-center gap-1.5 text-caption font-medium text-muted hover:text-text"
              >
                <PlusIcon size={14} aria-hidden />
                {t.bar.addAnother}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
