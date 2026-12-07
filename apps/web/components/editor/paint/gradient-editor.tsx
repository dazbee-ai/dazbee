'use client'

// The Gradient tab of the floating colour picker: Line/Circle/Sweep type chips with reverse,
// interactive 2D handle preview, draggable stop bar, stop rows with hex & offset, angle/center and
// opacity fields, and quick brand kit swatches for the selected stop.
import { useEffect, useRef, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { alphaOf, inBrandRoleOrder, withAlpha } from '@dazbee/schema'

import { kitEntryName } from '@/components/brand-kit/kit-names.ts'
import { useBrandKit } from '@/components/brand-kit/use-brand-kit.ts'
import { clamp, NumberField, useDraft } from '@/components/editor/edit-panel/number-field.tsx'
import type { P } from '@/components/editor/edit-panel/target.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { ArrowsHorizontalIcon, MinusIcon, PlusIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { hexOf, typedHexChange } from '@/lib/colour.ts'
import { tidy } from '@/lib/editor/size.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { angleOf, type Gradient, GradientBar, linearAt, type Stop, stopsCss } from './gradient-bar.tsx'
import { rememberColour } from './recent-swatches.tsx'

const GRADIENT_TYPES = ['linear', 'radial', 'angular'] as const
type GradientType = (typeof GRADIENT_TYPES)[number]

/** Builds a CSS gradient matching the renderer for the 2D preview box. */
function previewCss(paint: Gradient): string {
  if (paint.type === 'linear') {
    return `linear-gradient(${angleOf(paint) + 90}deg, ${stopsCss(paint.stops, 'percent')})`
  }
  if (paint.type === 'radial') {
    return `radial-gradient(${tidy(paint.radius * 100)}% ${tidy(paint.radius * 100)}% at ${tidy(paint.center.x * 100)}% ${tidy(paint.center.y * 100)}%, ${stopsCss(paint.stops, 'percent')})`
  }
  return `conic-gradient(from ${paint.angle + 90}deg at ${tidy(paint.center.x * 100)}% ${tidy(paint.center.y * 100)}%, ${stopsCss(paint.stops, 'degrees')})`
}

/** Switches between Line, Circle, and Sweep while keeping stops, opacity, and visibility. */
function switchGradientType(now: Gradient, type: GradientType): Gradient {
  if (now.type === type) return now
  const keep = {
    stops: now.stops,
    ...(now.opacity === undefined ? {} : { opacity: now.opacity }),
    ...(now.visible === undefined ? {} : { visible: now.visible }),
  }
  if (type === 'linear') return { type, ...linearAt(135), ...keep }
  if (type === 'radial') return { type, center: { x: 0.5, y: 0.5 }, radius: 0.5, ...keep }
  return { type, center: { x: 0.5, y: 0.5 }, angle: 0, ...keep }
}

/** Reverses stop colours across their mirrored offsets. */
function reverseStops(stops: readonly Stop[]): Stop[] {
  return [...stops].map((s) => ({ offset: tidy(1 - s.offset), color: s.color })).sort((a, b) => a.offset - b.offset)
}

export function GradientEditor({
  paint,
  workspaceId,
  brandId,
  editor,
  p,
  onSet,
}: {
  paint: Gradient
  workspaceId: string
  brandId: string
  editor: Editor
  p: P
  onSet: (to: (now: Gradient) => Gradient) => void
}) {
  const t = useMessages().editor
  const c = t.bar.colourPanel
  const roles = t.brandKit.brandRoles
  const viewOnly = useViewOnly()
  const kitColors = inBrandRoleOrder('color', useBrandKit(workspaceId, brandId)?.colors ?? [])
  const [picked, setPicked] = useState(0)
  const activeIndex = Math.min(picked, paint.stops.length - 1)
  const gesture = useRef<(() => void) | null>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  useEffect(() => () => gesture.current?.(), [])
  const endGesture = () => {
    gesture.current?.()
    gesture.current = null
  }

  const setStop = (index: number, to: (stop: Stop) => Stop) =>
    onSet((now) => ({
      ...now,
      stops: now.stops.map((s, j) => (j === index ? to(s) : s)),
    }))

  const addStop = () => {
    const cur = paint.stops[activeIndex]
    const next = paint.stops[activeIndex + 1] ?? paint.stops[activeIndex - 1]
    const offset = cur && next ? tidy((cur.offset + next.offset) / 2) : 0.5
    const color = cur?.color ?? '#3355FFFF'
    onSet((now) => ({
      ...now,
      stops: [...now.stops, { offset, color }].sort((a, b) => a.offset - b.offset),
    }))
  }

  const dragPoint = (clientX: number, clientY: number) => {
    const box = previewRef.current?.getBoundingClientRect()
    if (!box || box.width <= 0 || box.height <= 0) return { x: 0.5, y: 0.5 }
    return {
      x: tidy(clamp((clientX - box.left) / box.width, 0, 1)),
      y: tidy(clamp((clientY - box.top) / box.height, 0, 1)),
    }
  }

  const pct = (n: number) => tidy(n * 100)

  return (
    <div className="flex flex-col gap-3" data-testid="gradient-editor">
      {/* Line / Circle / Sweep chips + Reverse */}
      <div className="flex items-center gap-1.5">
        <div role="group" aria-label={p.paintType} className="flex items-center gap-1.5">
          {GRADIENT_TYPES.map((type) => {
            const on = paint.type === type
            return (
              <button
                key={type}
                type="button"
                aria-pressed={on}
                data-paint-type={type}
                onClick={() => onSet((now) => switchGradientType(now, type))}
                className={cn(
                  'h-7 cursor-pointer rounded-full border px-2.5 text-caption font-medium transition-colors duration-[var(--chrome-fast)]',
                  FOCUS_RING,
                  on
                    ? 'border-transparent bg-accent-soft text-accent-text'
                    : 'border-line bg-bg text-muted hover:text-text',
                )}
              >
                {p.paintShort[type]}
              </button>
            )
          })}
        </div>
        <div className="flex-1" />
        <button
          type="button"
          aria-label={c.reverseGradient}
          title={c.reverseGradient}
          onClick={() => onSet((now) => ({ ...now, stops: reverseStops(now.stops) }))}
          className={cn(
            'grid size-7.5 cursor-pointer place-items-center rounded-lg border border-line bg-bg text-muted hover:bg-hover hover:text-text',
            FOCUS_RING,
          )}
        >
          <ArrowsHorizontalIcon size={14} aria-hidden />
        </button>
      </div>

      {/* Interactive 2D gradient handle preview */}
      <div
        ref={previewRef}
        dir="ltr"
        className="checker relative h-33 w-full overflow-hidden rounded-xl border border-line"
      >
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: previewCss(paint), opacity: paint.opacity ?? 1 }}
        />
        {paint.type === 'linear' && (
          <>
            <svg
              aria-hidden
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 size-full"
            >
              <path
                d={`M ${paint.from.x * 100} ${paint.from.y * 100} L ${paint.to.x * 100} ${paint.to.y * 100}`}
                stroke="#ffffff"
                strokeWidth="1"
                strokeDasharray="2 2"
              />
            </svg>
            {(['from', 'to'] as const).map((end) => (
              <span
                key={end}
                onPointerDown={(event) => {
                  if (viewOnly || event.button !== 0) return
                  event.currentTarget.setPointerCapture(event.pointerId)
                  gesture.current = editor.beginGesture()
                }}
                onPointerMove={(event) => {
                  if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
                  const pt = dragPoint(event.clientX, event.clientY)
                  onSet((now) => (now.type === 'linear' ? { ...now, [end]: pt } : now))
                }}
                onPointerUp={endGesture}
                onPointerCancel={endGesture}
                onLostPointerCapture={endGesture}
                style={{
                  left: `${clamp(paint[end].x, 0.05, 0.95) * 100}%`,
                  top: `${clamp(paint[end].y, 0.05, 0.95) * 100}%`,
                  backgroundColor: end === 'from' ? paint.stops[0]?.color : paint.stops.at(-1)?.color,
                }}
                className={cn(
                  'absolute size-3.5 -translate-1/2 cursor-grab touch-none rounded-full border-2 border-white active:cursor-grabbing',
                  end === 'from' ? 'shadow-[0_0_0_1.5px_var(--accent)]' : 'shadow-[0_0_0_1px_rgb(0_0_0/0.3)]',
                )}
              />
            ))}
          </>
        )}
        {(paint.type === 'radial' || paint.type === 'angular') && (
          <span
            onPointerDown={(event) => {
              if (viewOnly || event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              gesture.current = editor.beginGesture()
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
              const pt = dragPoint(event.clientX, event.clientY)
              onSet((now) => (now.type === 'linear' ? now : { ...now, center: pt }))
            }}
            onPointerUp={endGesture}
            onPointerCancel={endGesture}
            onLostPointerCapture={endGesture}
            style={{
              left: `${clamp(paint.center.x, 0.05, 0.95) * 100}%`,
              top: `${clamp(paint.center.y, 0.05, 0.95) * 100}%`,
              backgroundColor: paint.stops[0]?.color,
            }}
            className="absolute size-3.5 -translate-1/2 cursor-grab touch-none rounded-full border-2 border-white shadow-[0_0_0_1.5px_var(--accent)] active:cursor-grabbing"
          />
        )}
      </div>

      {/* Interactive stop bar */}
      <GradientBar paint={paint} picked={activeIndex} onPick={setPicked} editor={editor} p={p} onSet={onSet} />

      {/* Stops header + rows */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-small font-semibold text-text">{c.stopsTitle}</span>
          <button
            type="button"
            data-testid="gradient-add-stop"
            onClick={addStop}
            className="inline-flex cursor-pointer items-center gap-1 text-caption font-semibold text-text hover:text-accent-text"
          >
            <PlusIcon size={12} aria-hidden />
            {c.addStop}
          </button>
        </div>
        <div className="flex flex-col gap-1">
          {paint.stops.map((stop, i) => (
            <StopRow
              key={i}
              index={i}
              stop={stop}
              active={i === activeIndex}
              removable={paint.stops.length > 2}
              editor={editor}
              brandId={brandId}
              p={p}
              onPick={() => setPicked(i)}
              onSet={(to) => setStop(i, to)}
              onRemove={() => {
                onSet((now) => ({ ...now, stops: now.stops.filter((_, j) => j !== i) }))
                setPicked(Math.max(0, i - 1))
              }}
            />
          ))}
        </div>
      </div>

      {/* Angle / Center + Opacity */}
      <div className="grid grid-cols-2 gap-1.5">
        {paint.type === 'linear' && (
          <NumberField
            label={c.angle}
            name={p.gradientAngle}
            value={angleOf(paint)}
            unit="°"
            line={false}
            editor={editor}
            className="h-9 bg-bg"
            onSet={(v) => onSet((now) => (now.type === 'linear' ? { ...now, ...linearAt(v) } : now))}
            onEach={(change) =>
              onSet((now) => (now.type === 'linear' ? { ...now, ...linearAt(change(angleOf(now))) } : now))
            }
          />
        )}
        {paint.type === 'radial' && (
          <NumberField
            label={p.gradientSize}
            name={p.gradientSize}
            value={pct(paint.radius)}
            min={1}
            unit="%"
            line={false}
            editor={editor}
            className="h-9 bg-bg"
            onSet={(v) =>
              onSet((now) => (now.type === 'radial' ? { ...now, radius: tidy(Math.max(1, v) / 100) } : now))
            }
            onEach={(change) =>
              onSet((now) =>
                now.type === 'radial' ? { ...now, radius: tidy(Math.max(0.01, change(now.radius * 100) / 100)) } : now,
              )
            }
          />
        )}
        {paint.type === 'angular' && (
          <NumberField
            label={c.angle}
            name={p.gradientAngle}
            value={paint.angle}
            unit="°"
            line={false}
            editor={editor}
            className="h-9 bg-bg"
            onSet={(v) => onSet((now) => (now.type === 'angular' ? { ...now, angle: v } : now))}
            onEach={(change) => onSet((now) => (now.type === 'angular' ? { ...now, angle: change(now.angle) } : now))}
          />
        )}
        <NumberField
          label={p.opacity}
          name={format(p.alpha, { name: p.paint[paint.type] })}
          value={paint.opacity ?? 1}
          scale={100}
          min={0}
          max={1}
          unit="%"
          line={false}
          showFill={false}
          editor={editor}
          className="h-9 bg-bg"
          onSet={(v) => onSet((now) => ({ ...now, opacity: tidy(v) }))}
          onEach={(change) => onSet((now) => ({ ...now, opacity: tidy(clamp(change(now.opacity ?? 1), 0, 1)) }))}
        />
      </div>

      {/* Brand kit quick swatches for the selected stop */}
      {kitColors.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-small font-semibold text-text">{c.brandKit}</span>
          <div role="group" aria-label={c.brandKit} className="grid grid-cols-6 gap-1.5">
            {kitColors.map((entry) => {
              const entryHex = hexOf(entry.value).toUpperCase()
              const entryName = kitEntryName(roles, 'color', entry)
              return (
                <button
                  key={entry.token}
                  type="button"
                  aria-label={entryName}
                  title={`${entryName} · ${entryHex}`}
                  onClick={() => {
                    rememberColour(brandId, entryHex)
                    setStop(activeIndex, (s) => ({ ...s, color: withAlpha(entryHex, alphaOf(s.color)) }))
                  }}
                  className="group flex min-w-0 cursor-pointer flex-col items-center gap-1 text-center"
                >
                  <span
                    className="block h-6.5 w-full rounded-[9px] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] transition-transform duration-[var(--chrome-fast)] group-hover:scale-105"
                    style={{ backgroundColor: entryHex }}
                  />
                  <span className="w-full truncate text-micro text-muted">{entryName}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function StopRow({
  index,
  stop,
  active,
  removable,
  editor,
  brandId,
  p,
  onPick,
  onSet,
  onRemove,
}: {
  index: number
  stop: Stop
  active: boolean
  removable: boolean
  editor: Editor
  brandId: string
  p: P
  onPick: () => void
  onSet: (to: (stop: Stop) => Stop) => void
  onRemove: () => void
}) {
  const hex = hexOf(stop.color).replace(/^#/, '').toUpperCase()
  const [draft, setDraft, typedNow] = useDraft()
  const commit = (text: string) => {
    const typed = typedNow.current !== null
    setDraft(null)
    const change = typedHexChange(text)
    if (!change) return
    if (typed) rememberColour(brandId, text)
    onSet((s) => ({ ...s, color: change(s.color) }))
  }
  return (
    <div
      onClick={onPick}
      className={cn(
        'flex h-9 items-center gap-2 rounded-[0.625rem] px-1.5 transition-colors',
        active ? 'bg-surface' : 'hover:bg-hover',
      )}
    >
      <label className="relative size-5.5 shrink-0 cursor-pointer overflow-hidden rounded-md shadow-[inset_0_0_0_1px_rgb(0_0_0/0.1)]">
        <span aria-hidden className="block size-full" style={{ backgroundColor: hexOf(stop.color) }} />
        <input
          name={`stop-colour-${index}`}
          type="color"
          aria-label={format(p.stopColour, { n: index + 1 })}
          value={hexOf(stop.color)}
          onChange={(event) => {
            const next = event.target.value.toUpperCase()
            onSet((s) => ({ ...s, color: withAlpha(next, alphaOf(s.color)) }))
          }}
          className="sr-only"
        />
      </label>
      <input
        name={`stop-hex-${index}`}
        dir="ltr"
        aria-label={format(p.hexOf, { name: format(p.stopColour, { n: index + 1 }) })}
        value={draft ?? hex}
        spellCheck={false}
        onFocus={onPick}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => typedNow.current !== null && commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit(event.currentTarget.value)
          event.stopPropagation()
        }}
        className="min-w-0 flex-1 bg-transparent font-mono text-small text-text uppercase outline-none"
      />
      <div className="w-14 shrink-0">
        <NumberField
          label=""
          name={format(p.stop, { n: index + 1, at: Math.round(stop.offset * 100) })}
          value={stop.offset}
          scale={100}
          min={0}
          max={1}
          unit="%"
          line={false}
          showFill={false}
          editor={editor}
          className="h-7 border-transparent bg-transparent"
          onSet={(offset) => onSet((s) => ({ ...s, offset: tidy(offset) }))}
          onEach={(change) => onSet((s) => ({ ...s, offset: tidy(clamp(change(s.offset), 0, 1)) }))}
        />
      </div>
      <button
        type="button"
        disabled={!removable}
        aria-label={p.removeStop}
        title={p.removeStop}
        onClick={(event) => {
          event.stopPropagation()
          onRemove()
        }}
        className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:bg-hover hover:text-text disabled:cursor-default disabled:opacity-35"
      >
        <MinusIcon size={13} aria-hidden />
      </button>
    </div>
  )
}
