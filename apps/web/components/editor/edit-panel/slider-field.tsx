'use client'

// A horizontal slider paired with a compact numeric box, used for Transparency, Outline width,
// Raise, and Image adjustments. Dragging the track records one undo step via `editor.beginGesture`.
import { type KeyboardEvent, useEffect, useRef } from 'react'

import type { Editor } from '@dazbee/editor'

import { useViewOnly } from '@/components/editor/view-only.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { tidy } from '@/lib/editor/size.ts'

import { clamp, NumberField } from './number-field.tsx'

export function SliderField({
  label,
  name,
  value,
  min,
  max,
  step = 1,
  scale = 1,
  unit = '',
  centered = false,
  plainValue = false,
  editor,
  testId,
  onSet,
  onEach,
}: {
  /** Visible row label before the slider; omit for a standalone slider row (like Transparency). */
  label?: string
  name: string
  value: number | 'mixed' | undefined
  min: number
  max: number
  step?: number
  scale?: number
  unit?: string
  /** Fill from the track's centre (0) out to the thumb for bipolar sliders like -100..100. */
  centered?: boolean
  /** Render the numeric readout as plain mono text rather than a boxed NumberField. */
  plainValue?: boolean
  editor?: Editor | undefined
  testId?: string
  onSet: (value: number) => void
  onEach: (change: (now: number) => number) => void
}) {
  const viewOnly = useViewOnly()
  const track = useRef<HTMLDivElement>(null)
  const gesture = useRef<(() => void) | null>(null)
  const drag = useRef<{
    left: number
    right: number
    width: number
    rtl: boolean
    raf: number
    pending: number | null
  } | null>(null)
  const onSetRef = useRef(onSet)
  onSetRef.current = onSet

  const numeric = typeof value === 'number' ? clamp(value, min, max) : centered ? 0 : min
  const span = max - min || 1
  const pct = clamp(((numeric - min) / span) * 100, 0, 100)
  const zeroPct = clamp(((0 - min) / span) * 100, 0, 100)
  const fillStart = centered ? Math.min(zeroPct, pct) : 0
  const fillWidth = centered ? Math.abs(pct - zeroPct) : pct

  const snap = (raw: number) => {
    const scaledStep = step / scale
    return tidy(clamp(Math.round(raw / scaledStep) * scaledStep, min, max))
  }

  const fromBox = (box: { left: number; right: number; width: number; rtl: boolean }, clientX: number) => {
    if (box.width <= 0) return numeric
    const ratio = clamp(box.rtl ? (box.right - clientX) / box.width : (clientX - box.left) / box.width, 0, 1)
    return snap(min + ratio * span)
  }

  const flushPending = () => {
    const state = drag.current
    if (!state) return
    if (state.raf) {
      cancelAnimationFrame(state.raf)
      state.raf = 0
    }
    if (state.pending !== null) {
      const next = state.pending
      state.pending = null
      onSetRef.current(next)
    }
  }

  const endGesture = () => {
    flushPending()
    drag.current = null
    gesture.current?.()
    gesture.current = null
  }

  useEffect(
    () => () => {
      if (drag.current?.raf) cancelAnimationFrame(drag.current.raf)
      drag.current = null
      gesture.current?.()
    },
    [],
  )

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (viewOnly) return
    const delta = (step / scale) * (event.shiftKey ? 10 : 1)
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') onSet(snap(numeric + delta))
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') onSet(snap(numeric - delta))
    else if (event.key === 'Home') onSet(min)
    else if (event.key === 'End') onSet(max)
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div className="flex items-center gap-2" data-testid={testId}>
      {label && <span className="w-[4.25rem] shrink-0 truncate text-caption text-muted">{label}</span>}
      <div
        ref={track}
        role="slider"
        tabIndex={viewOnly ? -1 : 0}
        aria-label={name}
        aria-valuemin={tidy(min * scale)}
        aria-valuemax={tidy(max * scale)}
        aria-valuenow={typeof value === 'number' ? tidy(value * scale) : undefined}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          if (viewOnly || event.button !== 0 || !track.current) return
          event.currentTarget.setPointerCapture(event.pointerId)
          const box = track.current.getBoundingClientRect()
          const rtl = getComputedStyle(track.current).direction === 'rtl'
          const cached = { left: box.left, right: box.right, width: box.width, rtl, raf: 0, pending: null }
          drag.current = cached
          gesture.current = editor?.beginGesture() ?? null
          onSet(fromBox(cached, event.clientX))
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId) || !drag.current) return
          const cached = drag.current
          cached.pending = fromBox(cached, event.clientX)
          if (!cached.raf) cached.raf = requestAnimationFrame(flushPending)
        }}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        onLostPointerCapture={endGesture}
        className={cn(
          'relative flex h-6 min-w-0 flex-1 cursor-pointer touch-none items-center rounded-full',
          FOCUS_RING,
          viewOnly && 'cursor-default opacity-60',
        )}
      >
        <span aria-hidden className="relative h-1 w-full rounded-full bg-line">
          <span
            className="absolute top-0 h-full rounded-full bg-accent"
            style={{ insetInlineStart: `${fillStart}%`, width: `${fillWidth}%` }}
          />
          <span
            className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-bg rtl:translate-x-1/2"
            style={{ insetInlineStart: `${pct}%` }}
          />
        </span>
      </div>
      {plainValue ? (
        <span className="w-8 shrink-0 text-end font-mono text-caption text-muted tabular-nums">
          {typeof value === 'number' ? `${tidy(value * scale)}${unit}` : '—'}
        </span>
      ) : (
        <div className="w-[4rem] shrink-0">
          <NumberField
            label=""
            name={name}
            value={value}
            min={min}
            max={max}
            step={step}
            scale={scale}
            unit={unit}
            line={false}
            showFill={false}
            editor={editor}
            onSet={onSet}
            onEach={onEach}
          />
        </div>
      )}
    </div>
  )
}
