'use client'

// Unified audio clip rows split into fixed left labels (`AudioLaneLabels`) and right-side scrollable
// waveform bars (`AudioLaneBars`) with trim sliders, fade handles, and settings popover.
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'

import type { Editor } from '@dazbee/editor'
import { type AudioClip, type Design, MAX_TIMELINE_DURATION } from '@dazbee/schema'

import { clamp } from '@/components/editor/edit-panel/number-field.tsx'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { SoundHighIcon, SoundOffIcon, XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { AudioClipPopover, AudioWaveformSvg } from './audio-clip-controls.tsx'
import { createEdgeAutoScroll, createRafCoalescer, dragRunwayEnd } from './edge-autoscroll.ts'
import { TIMELINE_PAD_START } from './time-ruler.tsx'
import { collectSnapTargets, roundTime, snapTime } from './timeline-snap.ts'

type AudioDraft = {
  id: string
  start: number
  duration: number
  sourceStart: number
  fadeIn: number
  fadeOut: number
  committedAtVersion?: number
}

const MIN_AUDIO_CLIP = 0.1

export function AudioLaneLabels({
  editor,
  frameId,
  clips,
}: {
  editor: Editor
  frameId: string
  clips: readonly AudioClip[]
}) {
  const t = useMessages().editor.animate.timeline
  const viewOnly = useViewOnly()

  if (clips.length === 0) return null

  const upsert = (clip: AudioClip) => {
    if (viewOnly || !frameId) return
    editor.session.run('frame.upsertAudioClip', { frameId, clip })
  }

  const remove = (clipId: string) => {
    if (viewOnly || !frameId) return
    editor.session.run('frame.deleteAudioClip', { frameId, clipId })
  }

  return (
    <div className="flex flex-col" data-testid="timeline-audio-lanes">
      {clips.map((clip) => {
        const muted = clip.muted === true
        const muteLabel = muted ? t.unmuteAudio : t.muteAudio
        return (
          <div
            key={clip.id}
            className="group/arow flex h-11 items-center gap-1 border-b border-line/60 bg-side px-2"
            data-timeline-audio={clip.id}
          >
            <span aria-hidden className="size-5 shrink-0" />
            <AudioClipPopover editor={editor} clip={clip} viewOnly={viewOnly} onChange={upsert} />

            <button
              type="button"
              disabled={viewOnly}
              aria-label={muteLabel}
              aria-pressed={muted}
              title={muteLabel}
              onClick={() => upsert({ ...clip, muted: !muted })}
              className={cn(
                'grid size-5 shrink-0 cursor-pointer place-items-center rounded transition-[opacity,color] hover:text-text disabled:cursor-default disabled:opacity-40',
                muted
                  ? 'text-subtle opacity-100'
                  : 'text-muted opacity-0 group-hover/arow:opacity-100 focus-visible:opacity-100',
                FOCUS_RING,
              )}
            >
              {muted ? <SoundOffIcon size={12} aria-hidden /> : <SoundHighIcon size={12} aria-hidden />}
            </button>

            {!viewOnly && (
              <button
                type="button"
                aria-label={t.deleteAudio}
                title={t.deleteAudio}
                onClick={() => remove(clip.id)}
                className={cn(
                  'grid size-5 shrink-0 cursor-pointer place-items-center rounded text-subtle opacity-0 transition-[opacity,color,background-color] group-hover/arow:opacity-100 hover:bg-hover hover:text-danger focus-visible:opacity-100',
                  FOCUS_RING,
                )}
              >
                <XIcon size={12} aria-hidden />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function AudioLaneBars({
  editor,
  design,
  designVersion,
  allLayerIds,
  frameId,
  clips,
  duration,
  pxPerSec,
  onSnapGuide,
  onDragReach,
  onDragActive,
  scrollerRef,
}: {
  editor: Editor
  design: Design
  designVersion: number
  allLayerIds: readonly string[]
  frameId: string
  clips: readonly AudioClip[]
  duration: number
  pxPerSec: number
  onSnapGuide: (at: number | null) => void
  onDragReach: (endSec: number | null, pinUntilNextVersion?: boolean) => void
  onDragActive: (active: boolean) => void
  scrollerRef: RefObject<HTMLDivElement | null>
}) {
  const t = useMessages().editor.animate.timeline
  const viewOnly = useViewOnly()
  const [draft, setDraft] = useState<AudioDraft | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)
  useEffect(() => () => cleanupRef.current?.(), [])
  const activeDraft =
    draft && (draft.committedAtVersion === undefined || draft.committedAtVersion === designVersion) ? draft : null
  const endX = TIMELINE_PAD_START + duration * pxPerSec

  if (clips.length === 0) return null

  const upsert = (clip: AudioClip) => {
    if (viewOnly || !frameId) return
    editor.session.run('frame.upsertAudioClip', { frameId, clip })
  }

  const startDrag =
    (clip: AudioClip, mode: 'move' | 'start' | 'end' | 'fadeIn' | 'fadeOut') =>
    (event: ReactPointerEvent<HTMLElement>) => {
      if (viewOnly || event.button !== 0) return
      event.stopPropagation()
      cleanupRef.current?.()
      const target = event.currentTarget
      target.setPointerCapture(event.pointerId)
      const originX = event.clientX
      const scroller = scrollerRef.current
      const originScrollLeft = scroller?.scrollLeft ?? 0
      const candidates = collectSnapTargets(design, allLayerIds, duration, editor.playback.time())
      const rate = clip.playbackRate ?? 1
      let moved = false
      let lastClientX = originX
      let lastAlt = event.altKey
      let lastGuide: number | null = null
      let lastReach: number | null = null
      const raf = createRafCoalescer()
      let latest: AudioDraft = {
        id: clip.id,
        start: clip.start,
        duration: clip.duration,
        sourceStart: clip.sourceStart,
        fadeIn: clip.fadeIn,
        fadeOut: clip.fadeOut,
      }

      const setGuide = (g: number | null) => {
        if (g !== lastGuide) {
          lastGuide = g
          onSnapGuide(g)
        }
      }
      const setReach = (r: number | null) => {
        if (r !== lastReach) {
          lastReach = r
          onDragReach(r)
        }
      }

      const applyAt = (clientX: number, altKey: boolean) => {
        const dx = clientX - originX + ((scroller?.scrollLeft ?? 0) - originScrollLeft)
        const dt = dx / pxPerSec
        if (mode === 'move') {
          const maxStart = Math.max(0, MAX_TIMELINE_DURATION - clip.duration)
          const snapped = snapTime(clip.start + dt, pxPerSec, candidates, 0, maxStart, altKey)
          latest = { ...latest, start: snapped.time }
          setGuide(snapped.guideAt)
        } else if (mode === 'start') {
          const endAt = clip.start + clip.duration
          const minStart = Math.max(0, clip.start - clip.sourceStart / rate)
          const snapped = snapTime(clip.start + dt, pxPerSec, candidates, minStart, endAt - MIN_AUDIO_CLIP, altKey)
          const delta = snapped.time - clip.start
          const nextDur = roundTime(endAt - snapped.time)
          latest = {
            ...latest,
            start: snapped.time,
            duration: nextDur,
            sourceStart: roundTime(Math.max(0, clip.sourceStart + delta * rate)),
            fadeIn: Math.min(clip.fadeIn, nextDur / 2),
            fadeOut: Math.min(clip.fadeOut, nextDur / 2),
          }
          setGuide(snapped.guideAt)
        } else if (mode === 'end') {
          const snapped = snapTime(
            clip.start + clip.duration + dt,
            pxPerSec,
            candidates,
            clip.start + MIN_AUDIO_CLIP,
            MAX_TIMELINE_DURATION,
            altKey,
          )
          const nextDur = roundTime(snapped.time - clip.start)
          latest = {
            ...latest,
            duration: nextDur,
            fadeIn: Math.min(clip.fadeIn, nextDur / 2),
            fadeOut: Math.min(clip.fadeOut, nextDur / 2),
          }
          setGuide(snapped.guideAt)
        } else if (mode === 'fadeIn') {
          const maxFade = Math.min(15, clip.duration / 2)
          latest = { ...latest, fadeIn: roundTime(clamp(clip.fadeIn + dt, 0, maxFade)) }
        } else {
          const maxFade = Math.min(15, clip.duration / 2)
          latest = { ...latest, fadeOut: roundTime(clamp(clip.fadeOut - dt, 0, maxFade)) }
        }
        setReach(mode === 'move' || mode === 'end' ? dragRunwayEnd(latest.start + latest.duration, duration) : null)
        setDraft(latest)
      }

      const autoScroll =
        mode === 'move' || mode === 'end' ? createEdgeAutoScroll(scroller, () => applyAt(lastClientX, lastAlt)) : null

      const onMove = (ev: PointerEvent) => {
        if (!moved && Math.abs(ev.clientX - originX) < 3) return
        if (!moved) {
          moved = true
          onDragActive(true)
        }
        lastClientX = ev.clientX
        lastAlt = ev.altKey
        raf.schedule(() => applyAt(lastClientX, lastAlt))
        autoScroll?.update(ev.clientX)
      }

      const onUp = () => {
        cleanupRef.current = null
        autoScroll?.stop()
        raf.flush()
        target.removeEventListener('pointermove', onMove)
        target.removeEventListener('pointerup', onUp)
        target.removeEventListener('pointercancel', onUp)
        setGuide(null)
        if (!moved) {
          setReach(null)
          setDraft(null)
          onDragActive(false)
          return
        }
        const changed =
          Math.abs(latest.start - clip.start) > 1e-4 ||
          Math.abs(latest.duration - clip.duration) > 1e-4 ||
          Math.abs(latest.sourceStart - clip.sourceStart) > 1e-4 ||
          Math.abs(latest.fadeIn - clip.fadeIn) > 1e-4 ||
          Math.abs(latest.fadeOut - clip.fadeOut) > 1e-4
        if (changed) {
          // Pin draft + runway only if the commit mutated the store so refused/no-op commits never stick.
          let mutated = false
          const off = editor.store.onChange(() => {
            mutated = true
          })
          try {
            upsert({
              ...clip,
              start: latest.start,
              duration: latest.duration,
              sourceStart: latest.sourceStart,
              fadeIn: latest.fadeIn,
              fadeOut: latest.fadeOut,
            })
          } catch {
            mutated = false
          } finally {
            off()
          }
          if (mutated) {
            setDraft({ ...latest, committedAtVersion: designVersion })
            if (lastReach !== null) onDragReach(lastReach, true)
          } else {
            setReach(null)
            setDraft(null)
            onDragActive(false)
          }
        } else {
          setReach(null)
          setDraft(null)
          onDragActive(false)
        }
      }

      cleanupRef.current = () => {
        cleanupRef.current = null
        autoScroll?.stop()
        raf.cancel()
        target.removeEventListener('pointermove', onMove)
        target.removeEventListener('pointerup', onUp)
        target.removeEventListener('pointercancel', onUp)
        setGuide(null)
        setReach(null)
        onDragActive(false)
      }

      target.addEventListener('pointermove', onMove)
      target.addEventListener('pointerup', onUp)
      target.addEventListener('pointercancel', onUp)
    }

  const stepAudioKey =
    (clip: AudioClip, mode: 'start' | 'end' | 'fadeIn' | 'fadeOut') => (event: ReactKeyboardEvent<HTMLElement>) => {
      if (viewOnly || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
      event.preventDefault()
      event.stopPropagation()
      const step = (event.shiftKey ? 0.5 : 0.1) * (event.key === 'ArrowRight' ? 1 : -1)
      const rate = clip.playbackRate ?? 1
      if (mode === 'start') {
        const endAt = clip.start + clip.duration
        const minStart = Math.max(0, clip.start - clip.sourceStart / rate)
        const nextStart = roundTime(clamp(clip.start + step, minStart, endAt - MIN_AUDIO_CLIP))
        const nextDur = roundTime(endAt - nextStart)
        if (Math.abs(nextStart - clip.start) > 1e-4)
          upsert({
            ...clip,
            start: nextStart,
            duration: nextDur,
            sourceStart: roundTime(Math.max(0, clip.sourceStart + (nextStart - clip.start) * rate)),
            fadeIn: Math.min(clip.fadeIn, nextDur / 2),
            fadeOut: Math.min(clip.fadeOut, nextDur / 2),
          })
      } else if (mode === 'end') {
        const nextDur = roundTime(clamp(clip.duration + step, MIN_AUDIO_CLIP, MAX_TIMELINE_DURATION - clip.start))
        if (Math.abs(nextDur - clip.duration) > 1e-4)
          upsert({
            ...clip,
            duration: nextDur,
            fadeIn: Math.min(clip.fadeIn, nextDur / 2),
            fadeOut: Math.min(clip.fadeOut, nextDur / 2),
          })
      } else {
        const maxFade = Math.min(15, clip.duration / 2)
        if (mode === 'fadeIn') upsert({ ...clip, fadeIn: roundTime(clamp(clip.fadeIn + step, 0, maxFade)) })
        else upsert({ ...clip, fadeOut: roundTime(clamp(clip.fadeOut - step, 0, maxFade)) })
      }
    }

  return (
    <div className="flex flex-col">
      {clips.map((clip) => {
        const active = activeDraft?.id === clip.id ? activeDraft : null
        const start = active?.start ?? clip.start
        const dur = active?.duration ?? clip.duration
        const fadeIn = active?.fadeIn ?? clip.fadeIn
        const fadeOut = active?.fadeOut ?? clip.fadeOut
        const pillLeft = TIMELINE_PAD_START + start * pxPerSec
        const pillWidth = Math.max(28, dur * pxPerSec)
        const fadeInPx = Math.min(pillWidth / 2, fadeIn * pxPerSec)
        const fadeOutPx = Math.min(pillWidth / 2, fadeOut * pxPerSec)
        const muted = clip.muted === true

        return (
          <div key={clip.id} className="relative h-11 border-b border-line/60">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 end-0 border-s border-dashed border-line"
              style={{ left: endX }}
            />

            <div
              data-timeline-audio-bar={clip.id}
              onPointerDown={startDrag(clip, 'move')}
              title={clip.name}
              className={cn(
                'group/audio absolute top-1.5 bottom-1.5 flex cursor-grab items-center overflow-hidden rounded-lg border border-clip-audio-line bg-clip-audio-bg text-clip-audio-fg select-none active:cursor-grabbing',
                muted && 'opacity-45',
              )}
              style={{ left: pillLeft, width: pillWidth }}
            >
              <AudioWaveformSvg editor={editor} assetId={clip.assetId} width={pillWidth} />

              {/* Visual fade-in and fade-out envelope ramps */}
              {fadeInPx > 1 && (
                <svg
                  aria-hidden
                  width={fadeInPx}
                  height="100%"
                  viewBox={`0 0 ${fadeInPx} 24`}
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-y-0 start-0"
                >
                  <polygon points={`0,0 ${fadeInPx},0 0,24`} className="fill-bg/45" />
                  <line x1="0" y1="24" x2={fadeInPx} y2="0" className="stroke-clip-audio-fg/75" strokeWidth="1.25" />
                </svg>
              )}
              {fadeOutPx > 1 && (
                <svg
                  aria-hidden
                  width={fadeOutPx}
                  height="100%"
                  viewBox={`0 0 ${fadeOutPx} 24`}
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-y-0 end-0"
                >
                  <polygon points={`0,0 ${fadeOutPx},0 ${fadeOutPx},24`} className="fill-bg/45" />
                  <line x1="0" y1="0" x2={fadeOutPx} y2="24" className="stroke-clip-audio-fg/75" strokeWidth="1.25" />
                </svg>
              )}

              {/* Left & right trim handles + non-overlapping inner fade handles */}
              {!viewOnly && (
                <>
                  <div
                    role="slider"
                    tabIndex={0}
                    aria-label={t.trimStart}
                    aria-valuemin={0}
                    aria-valuemax={roundTime(start + dur - MIN_AUDIO_CLIP)}
                    aria-valuenow={roundTime(start)}
                    onPointerDown={startDrag(clip, 'start')}
                    onKeyDown={stepAudioKey(clip, 'start')}
                    className={cn(
                      'absolute inset-y-0 start-0 z-20 w-2.5 cursor-ew-resize hover:bg-clip-audio-fg/20',
                      FOCUS_RING,
                    )}
                  />
                  <div
                    role="slider"
                    tabIndex={0}
                    aria-label={t.trimEnd}
                    aria-valuemin={roundTime(start + MIN_AUDIO_CLIP)}
                    aria-valuemax={MAX_TIMELINE_DURATION}
                    aria-valuenow={roundTime(start + dur)}
                    onPointerDown={startDrag(clip, 'end')}
                    onKeyDown={stepAudioKey(clip, 'end')}
                    className={cn(
                      'absolute inset-y-0 end-0 z-20 w-2.5 cursor-ew-resize hover:bg-clip-audio-fg/20',
                      FOCUS_RING,
                    )}
                  />

                  {pillWidth >= 48 && (
                    <>
                      <button
                        type="button"
                        aria-label={t.fadeInHandle}
                        title={t.fadeIn}
                        onPointerDown={startDrag(clip, 'fadeIn')}
                        onKeyDown={stepAudioKey(clip, 'fadeIn')}
                        className={cn(
                          'absolute top-0 z-20 grid size-3.5 cursor-ew-resize place-items-center transition-opacity focus-visible:opacity-100',
                          fadeIn > 0
                            ? 'opacity-75 group-hover/audio:opacity-100'
                            : 'opacity-0 group-hover/audio:opacity-100',
                          FOCUS_RING,
                        )}
                        style={{ left: Math.max(10, fadeInPx - 7) }}
                      >
                        <span className="size-2 rounded-full border-[1.5px] border-clip-audio-fg bg-bg shadow-xs" />
                      </button>
                      <button
                        type="button"
                        aria-label={t.fadeOutHandle}
                        title={t.fadeOut}
                        onPointerDown={startDrag(clip, 'fadeOut')}
                        onKeyDown={stepAudioKey(clip, 'fadeOut')}
                        className={cn(
                          'absolute top-0 z-20 grid size-3.5 cursor-ew-resize place-items-center transition-opacity focus-visible:opacity-100',
                          fadeOut > 0
                            ? 'opacity-75 group-hover/audio:opacity-100'
                            : 'opacity-0 group-hover/audio:opacity-100',
                          FOCUS_RING,
                        )}
                        style={{ right: Math.max(10, fadeOutPx - 7) }}
                      >
                        <span className="size-2 rounded-full border-[1.5px] border-clip-audio-fg bg-bg shadow-xs" />
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
