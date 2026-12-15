'use client'

// The glass bar above a picked AI frame, in a tab that may change the design: a small bar of light frosted glass over
// the frame's label, holding Retry layers on a frame made editable, Try again on one whose layers didn't finish, and
// the star. Retry layers lays the frame's picture out as layers again, each split drawing its own seed, and swaps the
// new layers in for the earlier ones as one undo step. While the frame waits for its picture or its layers are made,
// the bar says "Working…". It folds away while a gesture runs, and a copy of an AI frame, a plain frame, gets none.
// Why a retry didn't start shows in one quiet line under it.
import { type CSSProperties, useEffect, useRef, useState } from 'react'

import type { Editor } from '@dazbee/editor'

import { editState, useEditState } from '@/components/editor/edit-store.ts'
import { useDesignAi, usePickedFrame } from '@/components/editor/editor-hooks.ts'
import { useRetryLayers } from '@/components/editor/retry-layers.tsx'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { useWheelThrough } from '@/components/editor/wheel-through.ts'
import { ArrowsClockwiseIcon, CircleNotchIcon, WarningCircleIcon } from '@/components/ui/icons.tsx'
import { TooltipRow } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { type FrameOffer, frameOffer, type GlassPlace, glassPlace, warmingUp } from '@/lib/editor/glass-bar.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

/** A labelled action of the bar, its focus ring in Dazbee's blue inside it. */
const ACTION = cn(
  'flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-small text-text transition-colors duration-[var(--chrome-fast)] hover:bg-hover active:bg-pressed disabled:cursor-not-allowed disabled:opacity-45',
  'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--stage-accent)',
)

function barStyle(place: GlassPlace | null): CSSProperties {
  return place
    ? { left: 0, top: 0, transform: `translate3d(${place.left}px, ${place.top}px, 0)`, visibility: 'visible' }
    : { left: 0, top: 0, visibility: 'hidden' }
}

/**
 * Places the bar over the frame imperatively via `translate3d` and `visibility` as the view moves,
 * avoiding per-frame React re-renders during pan/zoom.
 */
function usePlace(editor: Editor, frameId: string, bar: HTMLElement | null) {
  const placeRef = useRef<GlassPlace | null>(null)
  const islandsBottom = useEditState((s) => s.islandsBottom)
  useEffect(() => {
    if (!bar) return
    const stage = bar.offsetParent as HTMLElement | null
    const apply = (at: GlassPlace | null) => {
      const prev = placeRef.current
      if (prev === at || (prev && at && prev.left === at.left && prev.top === at.top)) return
      placeRef.current = at
      if (at) {
        bar.style.transform = `translate3d(${at.left}px, ${at.top}px, 0)`
        bar.style.visibility = 'visible'
      } else {
        bar.style.visibility = 'hidden'
      }
    }
    const update = () => {
      const label = editor.labelRect(frameId)
      const frame = editor.design().frames[frameId]
      if (!stage || !label || !frame || editor.busy()) return apply(null)
      const origin = stage.getBoundingClientRect()
      const start = editor.screenPoint(0, 0, frameId)
      const end = editor.screenPoint(frame.width, frame.height, frameId)
      const room = stage.clientWidth
      if (end.x - origin.left < 0 || start.x - origin.left > room || end.y - origin.top < 0) return apply(null)
      const at = glassPlace({
        frame: { left: Math.min(start.x, end.x) - origin.left, right: Math.max(start.x, end.x) - origin.left },
        label: label.y,
        title: frame.sectionId ? editor.titleRect(frame.sectionId) : null,
        width: bar.offsetWidth,
        height: bar.offsetHeight,
        room,
        under: editState().islandsBottom,
      })
      apply(at)
    }
    let frame = 0
    const later = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    update()
    const stopShown = editor.onShown(update)
    const resize = new ResizeObserver(later)
    resize.observe(bar)
    window.addEventListener('pointerup', later)
    return () => {
      cancelAnimationFrame(frame)
      stopShown()
      resize.disconnect()
      window.removeEventListener('pointerup', later)
    }
  }, [editor, frameId, bar, islandsBottom])
  return placeRef
}

export function GlassBar({ editor }: { editor: Editor }) {
  const viewOnly = useViewOnly()
  const frameId = usePickedFrame(editor)
  const ai = useDesignAi(editor)
  const { design } = useLiveDesign(editor, 'held places')
  const offer = viewOnly ? null : frameOffer(ai, design, frameId)
  const isAi = !viewOnly && frameId !== null && ai?.frames.some((f) => f.frameId === frameId) && design.frames[frameId]
  if (!isAi || frameId === null || offer === null) return null
  return <FrameBar key={frameId} editor={editor} frameId={frameId} offer={offer} />
}

/** The bar of the picked AI frame `frameId`, offering what `offer` says. */
function FrameBar({ editor, frameId, offer }: { editor: Editor; frameId: string; offer: FrameOffer }) {
  const t = useMessages()
  const g = t.editor.glass
  const { design } = useLiveDesign(editor, 'held places')
  const ai = useDesignAi(editor)
  const frame = design.frames[frameId]
  const [bar, setBar] = useState<HTMLDivElement | null>(null)
  const placeRef = usePlace(editor, frameId, bar)
  useWheelThrough(bar)
  const { busy, said, retry } = useRetryLayers(editor)
  if (!frame) return null
  const job = ai?.jobs.find((j) => j.id === ai.frames.find((f) => f.frameId === frameId)?.jobId)

  return (
    <TooltipRow>
      <div
        ref={setBar}
        role="toolbar"
        aria-label={g.label}
        data-testid="glass-bar"
        data-frame={frameId}
        style={barStyle(placeRef.current)}
        className="absolute z-20 flex flex-col items-center gap-1 font-sans"
      >
        <div className="flex items-center gap-0.5 rounded-full surface-frost p-1">
          {offer === 'working' && (
            <span role="status" className="flex h-8 items-center gap-1.5 px-3 text-small text-muted">
              <CircleNotchIcon size={14} aria-hidden className="animate-spin" />
              {warmingUp(job, Date.now()) ? g.warmingUp : g.working}
            </span>
          )}
          {(offer === 'retry' || offer === 'unfinished') && (
            <button
              type="button"
              data-action="retry-layers"
              disabled={busy}
              onClick={() => void retry([frameId])}
              className={ACTION}
            >
              {busy ? (
                <CircleNotchIcon size={16} aria-hidden className="animate-spin" />
              ) : (
                <ArrowsClockwiseIcon size={16} aria-hidden />
              )}
              {offer === 'retry' ? g.retryLayers : g.tryAgain}
            </button>
          )}
        </div>
        {said && (
          <p
            role="status"
            data-testid="glass-said"
            className="flex max-w-80 items-center gap-1.5 rounded-[0.75rem] surface-frost px-3 py-1.5 text-small text-muted"
          >
            <WarningCircleIcon size={14} aria-hidden className="shrink-0" />
            {said}
          </p>
        )}
      </div>
    </TooltipRow>
  )
}
