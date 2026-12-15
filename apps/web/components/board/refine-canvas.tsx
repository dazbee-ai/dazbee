'use client'

// Canvas-only Refine brush surface (pen.dev C3): aspect-locked take image with translucent cobalt
// brush strokes and a compact horizontal floating toolbar below the take (brush, eraser, 3 sizes,
// clear, undo). Words are typed in the Board chat panel beside the canvas.
import { type PointerEvent, useEffect, useRef, useState } from 'react'

import { ArrowArcLeftIcon, MagicWandIcon, MinusIcon, TrashIcon } from '@/components/ui/icons.tsx'
import { drawRefineMarks, markBadgePositions, type RefineStroke } from '@/lib/board/refine-marks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

const BRUSH_SIZES = [
  { id: 'sm', radius: 0.032, dotPx: 6 },
  { id: 'md', radius: 0.058, dotPx: 10 },
  { id: 'lg', radius: 0.095, dotPx: 14 },
] as const

export function RefineCanvas({
  imageUrl,
  width,
  height,
  versionNumber,
  strokes,
  onStrokesChange,
}: {
  imageUrl: string
  width: number
  height: number
  versionNumber: number
  strokes: RefineStroke[]
  onStrokesChange: (next: RefineStroke[]) => void
}) {
  const t = useMessages()
  const r = t.board.refine

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const drawingRef = useRef<RefineStroke | null>(null)
  const [mode, setMode] = useState<'brush' | 'eraser'>('brush')
  const [brushIdx, setBrushIdx] = useState(1)

  const redraw = (list: readonly RefineStroke[]) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    drawRefineMarks(ctx, list, canvas.width, canvas.height)
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const syncSize = () => {
      const w = Math.max(1, Math.round(canvas.clientWidth * (window.devicePixelRatio || 1)))
      const h = Math.max(1, Math.round(canvas.clientHeight * (window.devicePixelRatio || 1)))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      redraw(strokes)
    }
    syncSize()
    const obs = new ResizeObserver(syncSize)
    obs.observe(canvas)
    return () => obs.disconnect()
  }, [strokes])

  const pointFromEvent = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / Math.max(1, rect.height))),
    }
  }

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const pt = pointFromEvent(event)
    const stroke: RefineStroke = {
      id: crypto.randomUUID(),
      mode,
      radiusFraction: BRUSH_SIZES[brushIdx]?.radius ?? 0.058,
      points: [pt],
    }
    drawingRef.current = stroke
    redraw([...strokes, stroke])
  }

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = drawingRef.current
    if (!active) return
    const pt = pointFromEvent(event)
    active.points.push(pt)
    redraw([...strokes, active])
  }

  const finishStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = drawingRef.current
    if (!active) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    drawingRef.current = null
    onStrokesChange([...strokes, active])
  }

  const badges = markBadgePositions(strokes)
  const sizeLabels = [r.sizeSmall, r.sizeMedium, r.sizeLarge]

  return (
    <div className="relative flex flex-col items-center gap-3">
      {/* Aspect-locked image + mask drawing surface */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 px-0.5 font-mono text-caption">
          <span className="text-accent-text">{format(t.board.items.takeEyebrow, { w: width, h: height })}</span>
          <span className="text-subtle">{format(t.board.ai.versionLabel, { n: versionNumber })}</span>
        </div>

        <div
          className="relative overflow-hidden rounded-[0.875rem] border-[1.5px] border-accent bg-raised"
          style={{
            aspectRatio: `${width} / ${height}`,
            height: 'min(62vh, 560px)',
            maxWidth: 'min(56vw, 560px)',
          }}
        >
          <img src={imageUrl} alt="" draggable={false} className="size-full select-none object-cover" />
          <canvas
            ref={canvasRef}
            data-testid="refine-mask-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
            className="absolute inset-0 size-full cursor-crosshair touch-none"
          />

          {badges.map((badge) => (
            <span
              key={badge.number}
              aria-hidden
              style={{
                insetInlineStart: `${badge.x * 100}%`,
                top: `${badge.y * 100}%`,
              }}
              className="pointer-events-none absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-accent-solid font-mono text-micro font-bold text-on-accent shadow-sm"
            >
              {badge.number}
            </span>
          ))}
        </div>
      </div>

      {/* Compact horizontal floating toolbar below the take (pen.dev C3) */}
      <div
        role="toolbar"
        aria-label={r.title}
        data-testid="refine-paint-toolbar"
        className="flex items-center gap-1 rounded-full border border-line-strong bg-bg px-2 py-1 shadow-panel"
      >
        <button
          type="button"
          aria-label={r.brush}
          title={r.brush}
          aria-pressed={mode === 'brush'}
          onClick={() => setMode('brush')}
          className={cn(
            'grid size-8 cursor-pointer place-items-center rounded-full transition-colors',
            mode === 'brush' ? 'bg-accent-soft text-accent-text' : 'studio-ghost text-muted hover:text-text',
          )}
        >
          <MagicWandIcon size={15} aria-hidden />
        </button>

        <button
          type="button"
          aria-label={r.eraser}
          title={r.eraser}
          aria-pressed={mode === 'eraser'}
          onClick={() => setMode('eraser')}
          className={cn(
            'grid size-8 cursor-pointer place-items-center rounded-full transition-colors',
            mode === 'eraser' ? 'bg-accent-soft text-accent-text' : 'studio-ghost text-muted hover:text-text',
          )}
        >
          <MinusIcon size={15} aria-hidden />
        </button>

        <span role="separator" aria-orientation="vertical" className="mx-1 h-4 w-px bg-line" />

        {BRUSH_SIZES.map((spec, idx) => (
          <button
            key={spec.id}
            type="button"
            aria-label={sizeLabels[idx]}
            title={sizeLabels[idx]}
            aria-pressed={brushIdx === idx}
            onClick={() => setBrushIdx(idx)}
            className={cn(
              'studio-ghost grid size-8 cursor-pointer place-items-center rounded-full text-text',
              brushIdx === idx ? 'bg-surface ring-1 ring-line-strong' : 'bg-transparent',
            )}
          >
            <span aria-hidden className="rounded-full bg-current" style={{ width: spec.dotPx, height: spec.dotPx }} />
          </button>
        ))}

        <span role="separator" aria-orientation="vertical" className="mx-1 h-4 w-px bg-line" />

        <button
          type="button"
          aria-label={r.undoMark}
          title={r.undoMark}
          disabled={strokes.length === 0}
          onClick={() => onStrokesChange(strokes.slice(0, -1))}
          className="studio-ghost grid size-8 cursor-pointer place-items-center rounded-full text-muted hover:text-text disabled:opacity-35"
        >
          <ArrowArcLeftIcon size={15} aria-hidden />
        </button>

        <button
          type="button"
          aria-label={r.clearMarks}
          title={r.clearMarks}
          disabled={strokes.length === 0}
          onClick={() => onStrokesChange([])}
          className="studio-ghost grid size-8 cursor-pointer place-items-center rounded-full text-muted hover:text-text disabled:opacity-35"
        >
          <TrashIcon size={14} aria-hidden />
        </button>
      </div>
    </div>
  )
}
