'use client'

// The glass bar above a picked AI frame, in a tab that may change the design: a small bar of light frosted glass over
// the frame's label, holding Retry layers on a frame made editable, Try again on one whose layers didn't finish, and
// the star. Retry layers lays the frame's picture out as layers again, each split drawing its own seed, and swaps the
// new layers in for the earlier ones as one undo step. While the frame waits for its picture or its layers are made,
// the bar says "Working…". It folds away while a gesture runs, and a copy of an AI frame, a plain frame, gets none.
// Why a retry didn't start shows in one quiet line under it.
import { useEffect, useState } from 'react'

import type { Editor } from '@dazbee/editor'

import { editState, useEditState } from '@/components/editor/edit-store.ts'
import { useDesignAi, usePickedFrame } from '@/components/editor/editor-hooks.ts'
import { useRetryLayers } from '@/components/editor/retry-layers.tsx'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { useWheelThrough } from '@/components/editor/wheel-through.ts'
import { ArrowsClockwiseIcon, CircleNotchIcon, StarIcon, WarningCircleIcon } from '@/components/ui/icons.tsx'
import { Tooltip, TooltipRow } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { type FrameOffer, frameOffer, type GlassPlace, glassPlace, warmingUp } from '@/lib/editor/glass-bar.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

/** A labelled action of the bar, its focus ring in Dazbee's blue inside it. */
const ACTION = cn(
  'flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-small text-text transition-colors duration-[var(--chrome-fast)] hover:bg-hover active:bg-pressed disabled:cursor-not-allowed disabled:opacity-45',
  'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--stage-accent)',
)

/**
 * Where the bar goes over the frame, kept current as the view moves and the frame changes; null while a gesture runs
 * or the frame is off the stage, when it folds away.
 */
function usePlace(editor: Editor, frameId: string, bar: HTMLElement | null): GlassPlace | null {
  const [place, setPlace] = useState<GlassPlace | null>(null)
  const { islandsBottom } = useEditState()
  useEffect(() => {
    if (!bar) return
    const stage = bar.offsetParent as HTMLElement | null
    const update = () => {
      const label = editor.labelRect(frameId)
      const frame = editor.design().frames[frameId]
      if (!stage || !label || !frame || editor.busy()) return setPlace(null)
      const origin = stage.getBoundingClientRect()
      const start = editor.screenPoint(0, 0, frameId)
      const end = editor.screenPoint(frame.width, frame.height, frameId)
      const room = stage.clientWidth
      if (end.x - origin.left < 0 || start.x - origin.left > room || end.y - origin.top < 0) return setPlace(null)
      const at = glassPlace({
        frame: { left: Math.min(start.x, end.x) - origin.left, right: Math.max(start.x, end.x) - origin.left },
        label: label.y,
        title: frame.sectionId ? editor.titleRect(frame.sectionId) : null,
        width: bar.offsetWidth,
        height: bar.offsetHeight,
        room,
        under: editState().islandsBottom,
      })
      setPlace((now) => (now && now.left === at.left && now.top === at.top ? now : at))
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
  return place
}

export function GlassBar({ editor }: { editor: Editor }) {
  const viewOnly = useViewOnly()
  const frameId = usePickedFrame(editor)
  const ai = useDesignAi(editor)
  const { design } = useLiveDesign(editor)
  const offer = viewOnly ? null : frameOffer(ai, design, frameId)
  const isAi = !viewOnly && frameId !== null && ai?.frames.some((f) => f.frameId === frameId) && design.frames[frameId]
  if (!isAi || frameId === null) return null
  return <FrameBar key={frameId} editor={editor} frameId={frameId} offer={offer} />
}

/** The bar of the picked AI frame `frameId`, offering what `offer` says. */
function FrameBar({ editor, frameId, offer }: { editor: Editor; frameId: string; offer: FrameOffer | null }) {
  const t = useMessages()
  const g = t.editor.glass
  const { design } = useLiveDesign(editor)
  const ai = useDesignAi(editor)
  const frame = design.frames[frameId]
  const [bar, setBar] = useState<HTMLDivElement | null>(null)
  const place = usePlace(editor, frameId, bar)
  useWheelThrough(bar)
  const { busy, said, retry } = useRetryLayers(editor)
  if (!frame) return null
  const starred = frame.starred === true
  const job = ai?.jobs.find((j) => j.id === ai.frames.find((f) => f.frameId === frameId)?.jobId)

  return (
    <TooltipRow>
      <div
        ref={setBar}
        role="toolbar"
        aria-label={g.label}
        data-testid="glass-bar"
        data-frame={frameId}
        style={place ? { left: place.left, top: place.top } : undefined}
        className={cn('absolute z-20 flex flex-col items-center gap-1 font-sans', place ? 'visible' : 'invisible')}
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
          <Tooltip plain label={starred ? t.editor.frames.unstar : t.editor.frames.star}>
            <button
              type="button"
              data-action="star"
              aria-label={starred ? t.editor.frames.unstar : t.editor.frames.star}
              aria-pressed={starred}
              onClick={() => editor.session.run('frame.update', { frameId, starred: !starred })}
              className={cn(ACTION, 'px-2', starred && 'text-(--star)')}
            >
              {starred ? <StarIcon size={16} weight="fill" aria-hidden /> : <StarIcon size={16} aria-hidden />}
            </button>
          </Tooltip>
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
