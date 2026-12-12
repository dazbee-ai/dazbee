'use client'

// Adaptive time ruler with click/drag live scrubbing, 60fps ref-driven playhead flag + caret,
// and active frame label in the sticky top-left corner.
import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type UIEvent as ReactUIEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react'

import type { Editor } from '@dazbee/editor'

import { FrameCornersIcon, SparksIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { adaptiveRulerStep, formatShortSeconds } from './timeline-snap.ts'
import { usePlayheadTick } from './use-playback.ts'

export const TRACK_LABEL_WIDTH = 216
export const TIMELINE_PAD_START = 20
export const TIMELINE_TAIL_PX = 48

export function TimeRuler({
  editor,
  frameName,
  duration,
  tickDuration = duration,
  pxPerSec,
  totalWidth,
  animatedOnly = false,
  onToggleAnimatedOnly,
  rulerScrollerRef,
  onRulerScroll,
  onRulerPointerDown,
  panning = false,
}: {
  editor: Editor
  frameName?: string
  duration: number
  /** Extended tick span during live drag-past-end preview so ruler ticks grow seamlessly. */
  tickDuration?: number
  pxPerSec: number
  totalWidth: number
  animatedOnly?: boolean
  onToggleAnimatedOnly?: () => void
  rulerScrollerRef?: RefObject<HTMLDivElement | null>
  onRulerScroll?: (event: ReactUIEvent<HTMLDivElement>) => void
  onRulerPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void
  panning?: boolean
}) {
  const t = useMessages().editor.animate.timeline
  const rulerRef = useRef<HTMLDivElement>(null)
  const flagRef = useRef<HTMLDivElement>(null)
  const flagTextRef = useRef<HTMLSpanElement>(null)
  const scrubbing = useRef(false)

  const syncFlag = (sec: number) => {
    const x = TIMELINE_PAD_START + sec * pxPerSec
    if (flagRef.current) flagRef.current.style.transform = `translate3d(${x}px, 0, 0)`
    if (flagTextRef.current) flagTextRef.current.textContent = formatShortSeconds(sec)
  }

  usePlayheadTick(editor, (sec) => syncFlag(sec))

  useLayoutEffect(() => {
    syncFlag(editor.playback.time())
  }, [editor, pxPerSec, duration])

  useEffect(
    () => () => {
      if (scrubbing.current) {
        scrubbing.current = false
        editor.playback.endScrub()
      }
    },
    [editor],
  )

  const ticks = useMemo(() => {
    const visibleSec = pxPerSec > 0 ? Math.max(0, (totalWidth - TIMELINE_PAD_START) / pxPerSec) : duration
    const span = Math.max(duration, tickDuration, visibleSec)
    const { majorSec, minorDivisions } = adaptiveRulerStep(pxPerSec)
    const minorSec = majorSec / minorDivisions
    const count = Math.ceil(span / minorSec) + 1
    const items: { sec: number; x: number; major: boolean; label: string; beyond: boolean }[] = []
    for (let i = 0; i <= count; i++) {
      const sec = Number((i * minorSec).toFixed(4))
      if (sec > span + 1e-4) break
      const x = TIMELINE_PAD_START + sec * pxPerSec
      if (x > totalWidth - 8) break
      items.push({
        sec,
        x,
        major: i % minorDivisions === 0,
        label: `${Number(sec.toFixed(1))}s`,
        beyond: sec > duration + 1e-4,
      })
    }
    return items
  }, [duration, tickDuration, pxPerSec, totalWidth])

  const seekFromClientX = (clientX: number) => {
    const rect = rulerRef.current?.getBoundingClientRect()
    if (!rect) return
    const localX = clientX - rect.left - TIMELINE_PAD_START
    const tSec = Math.max(0, Math.min(duration, localX / pxPerSec))
    editor.playback.seek(tSec, 'scrubbing')
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    scrubbing.current = true
    seekFromClientX(event.clientX)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrubbing.current) return
    seekFromClientX(event.clientX)
  }

  const onPointerUp = () => {
    if (!scrubbing.current) return
    scrubbing.current = false
    editor.playback.endScrub()
  }

  const endX = TIMELINE_PAD_START + duration * pxPerSec

  return (
    <div dir="ltr" className="relative z-30 flex h-7 shrink-0 border-b border-line bg-side">
      {/* Fixed left corner aligned with layer names column (active frame name + subtle Animated-only filter) */}
      <div
        className="flex shrink-0 items-center justify-between gap-1.5 border-e border-line bg-side px-2.5 text-micro font-medium text-muted select-none"
        style={{ width: TRACK_LABEL_WIDTH }}
        data-testid="timeline-active-frame"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {frameName && (
            <>
              <FrameCornersIcon size={12} aria-hidden className="shrink-0 opacity-70" />
              <span className="truncate">{frameName}</span>
            </>
          )}
        </div>
        {onToggleAnimatedOnly && (
          <Tooltip label={t.animatedOnly}>
            <button
              type="button"
              data-testid="timeline-animated-only"
              aria-label={t.animatedOnly}
              aria-pressed={animatedOnly}
              onClick={onToggleAnimatedOnly}
              className={cn(
                'grid size-5 shrink-0 cursor-pointer place-items-center rounded transition-[color,background-color,transform] duration-150 active:scale-95',
                animatedOnly ? 'bg-accent-soft text-accent-text' : 'text-subtle hover:bg-hover hover:text-text',
                FOCUS_RING,
              )}
            >
              <SparksIcon size={12} aria-hidden />
            </button>
          </Tooltip>
        )}
      </div>

      {/* Right-only horizontally synced ruler viewport (never scrolls behind left layer column) */}
      <div
        ref={rulerScrollerRef}
        dir="ltr"
        data-hide-x-scrollbar
        onScroll={onRulerScroll}
        onPointerDown={onRulerPointerDown}
        className={cn(
          'min-w-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain',
          panning && 'cursor-grabbing',
        )}
      >
        <div
          ref={rulerRef}
          data-testid="timeline-ruler"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className={cn(
            'relative h-full min-w-full shrink-0 select-none',
            panning ? 'cursor-grabbing' : 'cursor-ew-resize',
          )}
          style={{ width: totalWidth }}
        >
          {/* Hatched out-of-range zone past frame duration extending cleanly to right edge */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 end-0 border-s border-dashed border-line-strong"
            style={{
              left: endX,
              backgroundImage:
                'repeating-linear-gradient(-45deg, transparent, transparent 5px, var(--line) 5px, var(--line) 6px)',
              opacity: 0.45,
            }}
          />

          {ticks.map((tick) => (
            <div
              key={tick.sec}
              className={cn('pointer-events-none absolute bottom-0', tick.beyond && 'opacity-45')}
              style={{ left: tick.x }}
            >
              <span className={tick.major ? 'block h-2.5 w-px bg-line-strong' : 'block h-1.5 w-px bg-line'} />
              {tick.major && (
                <span className="absolute start-1 bottom-2.5 font-mono text-micro text-muted tabular-nums">
                  {tick.label}
                </span>
              )}
            </div>
          ))}

          {/* 60fps ref-driven playhead timecode badge + downward pointer caret aligned to exact x */}
          <div
            ref={flagRef}
            aria-hidden
            className="pointer-events-none absolute start-0 top-0.5 z-25 will-change-transform"
            style={{ transform: `translate3d(${TIMELINE_PAD_START + editor.playback.time() * pxPerSec}px, 0, 0)` }}
          >
            <div className="flex -translate-x-1/2 flex-col items-center">
              <span
                ref={flagTextRef}
                className="inline-flex h-[1.125rem] items-center rounded-[5px] bg-[var(--studio-action)] px-1.5 font-mono text-micro leading-none font-semibold text-[var(--studio-action-text)] tabular-nums"
              >
                {formatShortSeconds(editor.playback.time())}
              </span>
              <svg width={8} height={5} viewBox="0 0 8 5" fill="none" className="-mt-px text-accent-solid">
                <path d="M0 0h8L4 5 0 0Z" fill="currentColor" />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
