'use client'

// Interactive Refine mask canvas (`mocks/05-refine`): vertical Brush/Eraser/3-size/Undo rail on
// the start side and an aspect-locked image frame with translucent cobalt strokes + numbered badges.
import { type PointerEvent, useEffect, useRef, useState } from 'react'

import { ArrowArcLeftIcon, MagicWandIcon, MinusIcon } from '@/components/ui/icons.tsx'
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
    <div className="relative flex items-center justify-center gap-4">
      {/* Vertical floating Brush / Eraser / 3 sizes / Undo pill */}
      <div className="flex flex-col items-center gap-0.5 rounded-full border border-line bg-bg p-1">
        <button
          type="button"
          aria-label={r.brush}
          aria-pressed={mode === 'brush'}
          onClick={() => setMode('brush')}
          className={cn(
            'grid size-10 cursor-pointer place-items-center rounded-full',
            mode === 'brush' ? 'bg-accent-soft text-accent-text' : 'studio-ghost text-muted',
          )}
        >
          <MagicWandIcon size={18} aria-hidden />
        </button>

        <button
          type="button"
          aria-label={r.eraser}
          aria-pressed={mode === 'eraser'}
          onClick={() => setMode('eraser')}
          className={cn(
            'grid size-10 cursor-pointer place-items-center rounded-full',
            mode === 'eraser' ? 'bg-accent-soft text-accent-text' : 'studio-ghost text-muted',
          )}
        >
          <MinusIcon size={18} aria-hidden />
        </button>

        <span aria-hidden className="my-1 h-px w-5.5 bg-line" />

        {BRUSH_SIZES.map((spec, idx) => (
          <button
            key={spec.id}
            type="button"
            aria-label={sizeLabels[idx]}
            aria-pressed={brushIdx === idx}
            onClick={() => setBrushIdx(idx)}
            className={cn(
              'studio-ghost grid h-8 w-10 cursor-pointer place-items-center rounded-full text-text',
              brushIdx === idx ? 'bg-surface' : 'bg-transparent',
            )}
          >
            <span aria-hidden className="rounded-full bg-current" style={{ width: spec.dotPx, height: spec.dotPx }} />
          </button>
        ))}

        <span aria-hidden className="my-1 h-px w-5.5 bg-line" />

        <button
          type="button"
          aria-label={r.undoMark}
          disabled={strokes.length === 0}
          onClick={() => onStrokesChange(strokes.slice(0, -1))}
          className="studio-ghost grid size-10 cursor-pointer place-items-center rounded-full text-muted disabled:opacity-35"
        >
          <ArrowArcLeftIcon size={18} aria-hidden />
        </button>
      </div>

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
            height: 'min(56vh, 550px)',
            maxWidth: 'min(52vw, 560px)',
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

          {/* Auto-numbered cobalt mark badges */}
          {badges.map((badge) => (
            <span
              key={badge.number}
              aria-hidden
              style={{
                insetInlineStart: `${badge.x * 100}%`,
                top: `${badge.y * 100}%`,
              }}
              className="pointer-events-none absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-accent-solid font-mono text-[0.6875rem] font-bold text-on-accent shadow-sm"
            >
              {badge.number}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
