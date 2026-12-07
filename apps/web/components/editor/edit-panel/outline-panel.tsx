'use client'

// Inline Outline section for both text outlines (`style.outline` with Over/Under) and
// shape/box/photo strokes (`strokes` with Solid/Dashed, align, and optional multi-stroke stack).
// Renders directly inside the inspector with zero full-panel takeover.
import * as Popover from '@radix-ui/react-popover'
import { useState } from 'react'

import { type Paint, type TextStyle } from '@dazbee/schema'

import { useBesidePanel } from '@/components/editor/beside-panel.ts'
import { PaintEditor, PaintRow, PaintSwatch } from '@/components/editor/paint/paint-stack.tsx'
import { usePopoverFocus } from '@/components/editor/popover-focus.tsx'
import { ListBody } from '@/components/editor/reorder-list.tsx'
import { ViewOnlyFieldset } from '@/components/editor/view-only.tsx'
import { TrashIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { hexOf } from '@/lib/colour.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { Choice, Segments } from './fields.tsx'
import { clamp, NumberField } from './number-field.tsx'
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
type StrokeStyle = 'solid' | 'dashed'

const NEW_STROKE: Stroke = { paint: { type: 'solid', color: '#1B1E1CFF' }, width: 2, align: 'center' }
const NEW_TEXT_OUTLINE: TextOutline = { width: 2, color: '#1B1E1CFF' }
const DASHES = [8, 4]
const STROKE_STYLES: readonly StrokeStyle[] = ['solid', 'dashed']

const dashed = (stroke: Stroke) => (stroke.dashes?.length ?? 0) > 0

function solidOf(stroke: Stroke): Stroke {
  const next = { ...stroke }
  delete next.dashes
  delete next.dashOffset
  return next
}

/** Whether the selected layers currently have an active outline or stroke. */
export function hasOutline(target: Target): boolean {
  if (kindOf(target) === 'text') {
    return target.props.some((pr) => (((pr.style as Style).outline as TextOutline | undefined)?.width ?? 0) > 0)
  }
  return target.props.some((pr) => ((pr.strokes ?? []) as Stroke[]).length > 0)
}

/** Adds a default text outline (if unset) or appends a stroke on shapes/boxes/photos. */
export function addOutline(target: Target) {
  if (kindOf(target) === 'text') {
    set(target, (now) => {
      const cur = (now.style as Style).outline as TextOutline | undefined
      return { style: { ...(now.style as Style), outline: cur && cur.width > 0 ? cur : NEW_TEXT_OUTLINE } }
    })
    return
  }
  set(target, (now) => ({ strokes: [...((now.strokes ?? []) as Stroke[]), NEW_STROKE] }))
}

/** Inline Outline controls inside the inspector's Outline section; renders nothing when empty. */
export function InlineOutline(props: PanelProps) {
  if (!hasOutline(props.target)) return null
  if (kindOf(props.target) === 'text') {
    return <InlineTextOutline {...props} />
  }
  return <InlineShapeOutline {...props} />
}

function InlineTextOutline({ target, workspaceId, brandId }: PanelProps) {
  const t = useMessages().editor
  const b = t.bar.strokeLook
  const p = t.props
  const [open, setPickerOpen] = useState(false)
  const beside = useBesidePanel()
  const focus = usePopoverFocus()

  const outlines = target.props.map((pr) => (pr.style as Style).outline as TextOutline | undefined)
  const first = outlines[0]
  const writeOutline = (to: (now: TextOutline | undefined) => TextOutline | undefined) =>
    set(target, (now) => ({
      style: { ...(now.style as Style), outline: to((now.style as Style).outline as TextOutline | undefined) },
    }))

  const activePaint: Paint = { type: 'solid', color: first?.color ?? NEW_TEXT_OUTLINE.color }
  const hex = hexOf(activePaint.color).replace(/^#/, '').toUpperCase()
  const drawn = shared(outlines.map((o) => (o?.under ? 'under' : 'over'))) as 'over' | 'under' | 'mixed'
  const width = shared(outlines.map((o) => o?.width ?? 0))

  return (
    <div className="flex flex-col gap-2.5" data-testid="outline-panel">
      <div className="flex items-center gap-2">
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
                'flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg border bg-bg px-2.5 text-small font-medium text-text hover:border-line-strong',
                FOCUS_RING,
                open ? 'border-accent' : 'border-line',
              )}
            >
              <PaintSwatch
                paint={activePaint}
                workspaceId={workspaceId}
                brandId={brandId}
                className="size-4.5 shrink-0 rounded"
              />
              <span className="min-w-0 flex-1 truncate text-start font-mono">{hex}</span>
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
              className={cn(POPOVER, 'w-80 rounded-2xl border border-line-strong bg-bg shadow-none')}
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

        <div className="w-[4.75rem] shrink-0">
          <NumberField
            label="W"
            name={b.widthName}
            value={width}
            min={0.5}
            max={24}
            step={0.5}
            line={false}
            showFill={false}
            className="h-9 bg-bg"
            editor={target.editor}
            onSet={(v) => writeOutline((now) => ({ ...(now ?? NEW_TEXT_OUTLINE), width: tidy(clamp(v, 0.5, 24)) }))}
            onEach={(change) =>
              writeOutline((now) => {
                const cur = now ?? NEW_TEXT_OUTLINE
                return { ...cur, width: tidy(clamp(change(cur.width), 0.5, 24)) }
              })
            }
          />
        </div>

        <button
          type="button"
          aria-label={format(p.remove, { name: p.stroke, n: 1 })}
          title={format(p.remove, { name: p.stroke, n: 1 })}
          data-testid="outline-remove"
          onClick={() => writeOutline(() => undefined)}
          className={cn(
            'grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-text',
            FOCUS_RING,
          )}
        >
          <TrashIcon size={14} aria-hidden />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <span className="w-12 shrink-0 text-micro text-muted">{b.drawn}</span>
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
    </div>
  )
}

function InlineShapeOutline({ target, workspaceId, brandId }: PanelProps) {
  const t = useMessages().editor
  const b = t.bar.strokeLook
  const p = t.props
  const [open, setPickerOpen] = useState(false)
  const beside = useBesidePanel()
  const focus = usePopoverFocus()

  const lists = target.props.map((pr) => (pr.strokes ?? []) as Stroke[])
  const look: StrokeStyle | 'mixed' = lists.every((l) => l.length > 0 && l.every(dashed))
    ? 'dashed'
    : lists.every((l) => l.length > 0 && !l.some(dashed))
      ? 'solid'
      : 'mixed'

  const pickLook = (to: StrokeStyle) =>
    set(target, (now) => {
      const strokes = (now.strokes ?? []) as Stroke[]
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

  return (
    <div className="flex flex-col gap-2.5" data-testid="outline-panel">
      <div className="flex items-center gap-2">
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
                'flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg border bg-bg px-2.5 text-small font-medium text-text hover:border-line-strong',
                FOCUS_RING,
                open ? 'border-accent' : 'border-line',
              )}
            >
              <PaintSwatch
                paint={first.paint}
                workspaceId={workspaceId}
                brandId={brandId}
                className="size-4.5 shrink-0 rounded"
              />
              <span className={cn('min-w-0 flex-1 truncate text-start', first.paint.type === 'solid' && 'font-mono')}>
                {paintLabel}
              </span>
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
              className={cn(POPOVER, 'w-80 rounded-2xl border border-line-strong bg-bg shadow-none')}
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

        <div className="w-[4.75rem] shrink-0">
          <NumberField
            label="W"
            name={b.widthName}
            value={widths}
            min={0.5}
            max={100}
            step={0.5}
            line={false}
            showFill={false}
            className="h-9 bg-bg"
            editor={target.editor}
            onSet={(v) => setWidths(() => v)}
            onEach={(change) => setWidths(change)}
          />
        </div>

        <button
          type="button"
          aria-label={format(p.remove, { name: p.stroke, n: 1 })}
          title={format(p.remove, { name: p.stroke, n: 1 })}
          data-testid="outline-remove"
          onClick={() => set(target, () => ({ strokes: [] }))}
          className={cn(
            'grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-text',
            FOCUS_RING,
          )}
        >
          <TrashIcon size={14} aria-hidden />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Segments
          name={b.title}
          value={look}
          options={STROKE_STYLES}
          labels={{ solid: b.solid, dashed: b.dashed }}
          onSet={pickLook}
        />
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

      {lists[0] && lists[0].length > 1 && (
        <div className="border-t border-line pt-2.5">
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
        </div>
      )}
    </div>
  )
}
