'use client'

// Compact inline playback controls inside ToolDock: Reset to 00:00 and Play/Pause with a
// 60fps ref-driven white circular progress outline (stays visible at current progress while paused).
import { useLayoutEffect, useRef } from 'react'

import type { Editor } from '@dazbee/editor'
import { resolveFrameTimeline } from '@dazbee/schema'

import { usePlayback, usePlayheadTick } from '@/components/editor/timeline/use-playback.ts'
import { PauseIcon, PlayIcon, SkipPrevIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { Tooltip, withShortcut } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { keyOf } from '@/lib/shortcut-keys.ts'

import { useShownFrames } from './editor-hooks.ts'
import { useLiveDesign } from './use-live-design.ts'

const RING_RADIUS = 14.75
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

export function DockPlayback({ editor }: { editor: Editor }) {
  const t = useMessages().editor.animate.timeline
  const { design } = useLiveDesign(editor, 'held places')
  const frames = useShownFrames(editor)
  const playback = usePlayback(editor)
  const ringRef = useRef<SVGCircleElement>(null)

  const fallbackFrameId = playback.activeFrameId ?? frames[0]?.id ?? null
  const designRef = useRef(design)
  designRef.current = design
  const fallbackFrameRef = useRef(fallbackFrameId)
  fallbackFrameRef.current = fallbackFrameId

  const syncRing = (sec: number, tickFrameId?: string | null) => {
    const circle = ringRef.current
    if (!circle) return
    const fid = tickFrameId ?? fallbackFrameRef.current
    const frame = fid ? designRef.current.frames[fid] : undefined
    const duration = Math.max(0.001, resolveFrameTimeline(frame?.timeline).duration)
    const progress = Math.max(0, Math.min(1, sec / duration))
    if (progress <= 0.0005) {
      circle.style.opacity = '0'
      circle.style.strokeDashoffset = String(RING_CIRCUMFERENCE)
    } else {
      circle.style.opacity = '1'
      circle.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - progress))
    }
  }

  usePlayheadTick(editor, (sec, tickFrameId) => syncRing(sec, tickFrameId))

  const activeFrame = fallbackFrameId ? design.frames[fallbackFrameId] : undefined
  const activeDuration = resolveFrameTimeline(activeFrame?.timeline).duration

  useLayoutEffect(() => {
    syncRing(editor.playback.time(), editor.playback.activeFrameId())
  }, [editor, activeDuration, fallbackFrameId])

  return (
    <div className="flex items-center gap-0.5" data-testid="dock-playback">
      <Tooltip label={t.jumpStart}>
        <button
          type="button"
          data-testid="dock-reset-zero"
          aria-label={t.jumpStart}
          onClick={() => editor.playback.jumpStart()}
          className={cn(
            'grid size-10 shrink-0 cursor-pointer place-items-center rounded-full text-muted transition-[color,background-color,transform] duration-[var(--chrome-fast)] ease-[var(--ease-out)] hover:bg-hover hover:text-text active:scale-95 active:bg-pressed',
            FOCUS_RING,
          )}
        >
          <SkipPrevIcon size={17} aria-hidden />
        </button>
      </Tooltip>

      <Tooltip label={withShortcut(playback.isPlaying ? t.pause : t.play, keyOf('playPause'))}>
        <button
          type="button"
          data-testid="dock-play-toggle"
          aria-label={playback.isPlaying ? t.pause : t.play}
          aria-pressed={playback.isPlaying}
          onClick={() => editor.playback.togglePlay()}
          className={cn(
            'relative mx-1 grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-[var(--studio-action)] text-[var(--studio-action-text)] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-accent-soft hover:text-accent-text active:scale-95',
            FOCUS_RING,
          )}
        >
          <svg
            aria-hidden
            viewBox="0 0 32 32"
            fill="none"
            className="pointer-events-none absolute inset-0 size-full -rotate-90"
          >
            <circle
              ref={ringRef}
              data-testid="dock-play-progress"
              cx="16"
              cy="16"
              r={RING_RADIUS}
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={RING_CIRCUMFERENCE}
              style={{ opacity: 0 }}
            />
          </svg>
          {playback.isPlaying ? (
            <PauseIcon size={13} weight="fill" aria-hidden className="relative z-10" />
          ) : (
            <PlayIcon size={13} weight="fill" aria-hidden className="relative z-10 translate-x-[0.5px]" />
          )}
        </button>
      </Tooltip>
    </div>
  )
}
