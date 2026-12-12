'use client'

// Smooth 60fps rAF-coalesced pointer drag & keyboard trim hook for TrackRow layer spans and clip sub-lanes.
// Committed drafts stay pinned at the exact dropped coordinates until `designVersion` increments on the
// next `onDraw` rAF, eliminating the 1-frame snap-back jitter on pointer release.
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'

import type { Editor } from '@dazbee/editor'
import { type Design, MAX_TIMELINE_DURATION, type Paint } from '@dazbee/schema'

import { createEdgeAutoScroll, createRafCoalescer, dragRunwayEnd } from './edge-autoscroll.ts'
import { collectSnapTargets, roundTime, snapTime } from './timeline-snap.ts'
import type { ClipDraft } from './track-sub-lanes.tsx'

export type SpanDraft = { trimStart: number; trimEnd: number; committedAtVersion?: number }
type PinnedClipDraft = ClipDraft & { committedAtVersion?: number }

const MIN_SPAN = 0.1
const MIN_CLIP = 0.05
const ZERO_SNAP_SEC = 0.005

export function useTrackDrag({
  id,
  design,
  designVersion,
  allLayerIds,
  duration,
  pxPerSec,
  viewOnly,
  videoFill,
  editor,
  scrollerRef,
  onSnapGuide,
  onDragReach,
  onDragActive,
  onSelectLayer,
  onOpenSubClip,
}: {
  id: string
  design: Design
  designVersion: number
  allLayerIds: readonly string[]
  duration: number
  pxPerSec: number
  viewOnly: boolean
  videoFill: { paint: Extract<Paint, { type: 'video' }> } | null
  editor: Editor
  scrollerRef: RefObject<HTMLDivElement | null>
  onSnapGuide: (at: number | null) => void
  onDragReach: (endSec: number | null, pinUntilNextVersion?: boolean) => void
  onDragActive: (active: boolean) => void
  onSelectLayer: () => void
  onOpenSubClip: (clipId: string) => void
}) {
  const motion = design.nodes[id]?.props.motion
  const [spanDraft, setSpanDraft] = useState<SpanDraft | null>(null)
  const [clipDraft, setClipDraft] = useState<PinnedClipDraft | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)
  useEffect(() => () => cleanupRef.current?.(), [])

  // Drop pinned drafts on the exact render that receives the committed `designVersion` from `onDraw`.
  const activeSpanDraft =
    spanDraft && (spanDraft.committedAtVersion === undefined || spanDraft.committedAtVersion === designVersion)
      ? spanDraft
      : null
  const activeClipDraft =
    clipDraft && (clipDraft.committedAtVersion === undefined || clipDraft.committedAtVersion === designVersion)
      ? clipDraft
      : null

  const commitTrim = (nextStart: number, nextEnd: number, initStart: number, edge: 'move' | 'start' | 'end') => {
    const deltaStart = nextStart - initStart
    const videoSource =
      edge === 'start' && videoFill !== null
        ? roundTime(Math.max(0, (videoFill.paint.sourceStart ?? 0) + deltaStart * (videoFill.paint.playbackRate ?? 1)))
        : undefined
    editor.session.run('node.setTrim', {
      id,
      trimStart: nextStart <= ZERO_SNAP_SEC ? null : roundTime(nextStart),
      trimEnd: Math.abs(nextEnd - duration) <= 0.001 ? null : roundTime(nextEnd),
      ...(videoSource !== undefined ? { sourceStart: videoSource } : {}),
    })
  }

  const startSpanDrag = (edge: 'move' | 'start' | 'end') => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    if (viewOnly) {
      if (edge === 'move') {
        event.stopPropagation()
        onSelectLayer()
      }
      return
    }
    event.stopPropagation()
    cleanupRef.current?.()
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    const originX = event.clientX
    const scroller = scrollerRef.current
    const originScrollLeft = scroller?.scrollLeft ?? 0
    const initStart = motion?.trimStart ?? 0
    const initEnd = motion?.trimEnd ?? duration
    const spanLen = initEnd - initStart
    const candidates = collectSnapTargets(design, allLayerIds, duration, editor.playback.time(), id)
    let moved = edge !== 'move'
    let latest: SpanDraft = { trimStart: initStart, trimEnd: initEnd }
    let lastClientX = originX
    let lastAlt = event.altKey
    let lastGuide: number | null = null
    let lastReach: number | null = null
    const raf = createRafCoalescer()
    if (moved) {
      onDragActive(true)
      setSpanDraft(latest)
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
      if (edge === 'move') {
        const rawStart = initStart + dt
        const maxStart = Math.max(0, duration - spanLen)
        const snapStart = snapTime(rawStart, pxPerSec, candidates, 0, maxStart, altKey)
        const snapEnd = snapTime(rawStart + spanLen, pxPerSec, candidates, spanLen, duration, altKey)
        const useEnd =
          snapEnd.guideAt !== null &&
          (snapStart.guideAt === null ||
            Math.abs(snapEnd.time - (rawStart + spanLen)) < Math.abs(snapStart.time - rawStart))
        const nextStart = useEnd ? roundTime(snapEnd.time - spanLen) : snapStart.time
        const nextEnd = roundTime(Math.min(duration, nextStart + spanLen))
        latest = { trimStart: nextStart, trimEnd: nextEnd }
        setGuide(useEnd ? snapEnd.guideAt : snapStart.guideAt)
      } else if (edge === 'start') {
        const snapped = snapTime(initStart + dt, pxPerSec, candidates, 0, initEnd - MIN_SPAN, altKey)
        latest = { trimStart: snapped.time, trimEnd: initEnd }
        setGuide(snapped.guideAt)
      } else {
        const snapped = snapTime(
          initEnd + dt,
          pxPerSec,
          candidates,
          initStart + MIN_SPAN,
          MAX_TIMELINE_DURATION,
          altKey,
        )
        latest = { trimStart: initStart, trimEnd: snapped.time }
        setGuide(snapped.guideAt)
        setReach(dragRunwayEnd(latest.trimEnd, duration))
      }
      setSpanDraft(latest)
    }

    const autoScroll = edge === 'end' ? createEdgeAutoScroll(scroller, () => applyAt(lastClientX, lastAlt)) : null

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
        setSpanDraft(null)
        onDragActive(false)
        onSelectLayer()
        return
      }
      const finalStart = latest.trimStart <= ZERO_SNAP_SEC ? 0 : latest.trimStart
      const finalEnd = latest.trimEnd
      const changed = Math.abs(finalStart - initStart) > 1e-4 || Math.abs(finalEnd - initEnd) > 1e-4
      if (changed) {
        // Pin draft + runway only if the commit actually mutated the store so refused/no-op commits never stick.
        let mutated = false
        const off = editor.store.onChange(() => {
          mutated = true
        })
        try {
          commitTrim(finalStart, finalEnd, initStart, edge)
        } catch {
          mutated = false
        } finally {
          off()
        }
        if (mutated) {
          setSpanDraft({ trimStart: finalStart, trimEnd: finalEnd, committedAtVersion: designVersion })
          if (lastReach !== null) onDragReach(lastReach, true)
        } else {
          setReach(null)
          setSpanDraft(null)
          onDragActive(false)
        }
      } else {
        setReach(null)
        setSpanDraft(null)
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

  const stepTrimKey = (edge: 'start' | 'end') => (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (viewOnly) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    event.stopPropagation()
    const step = (event.shiftKey ? 0.5 : 0.1) * (event.key === 'ArrowRight' ? 1 : -1)
    const initStart = motion?.trimStart ?? 0
    const initEnd = motion?.trimEnd ?? duration
    if (edge === 'start') {
      const nextStart = roundTime(Math.max(0, Math.min(initEnd - MIN_SPAN, initStart + step)))
      if (Math.abs(nextStart - initStart) > 1e-4) commitTrim(nextStart, initEnd, initStart, 'start')
    } else {
      const nextEnd = roundTime(Math.max(initStart + MIN_SPAN, Math.min(MAX_TIMELINE_DURATION, initEnd + step)))
      if (Math.abs(nextEnd - initEnd) > 1e-4) commitTrim(initStart, nextEnd, initStart, 'end')
    }
  }

  const startClipDrag =
    (
      clipId: string,
      initStart: number,
      initDur: number,
      mode: 'move' | 'start' | 'end',
      commit: (nextStart: number, nextDur: number) => void,
    ) =>
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return
      if (viewOnly) {
        if (mode === 'move') {
          event.stopPropagation()
          onOpenSubClip(clipId)
        }
        return
      }
      event.stopPropagation()
      cleanupRef.current?.()
      const target = event.currentTarget
      target.setPointerCapture(event.pointerId)
      const originX = event.clientX
      const scroller = scrollerRef.current
      const originScrollLeft = scroller?.scrollLeft ?? 0
      const candidates = collectSnapTargets(design, allLayerIds, duration, editor.playback.time(), id, clipId)
      let moved = false
      let latest: ClipDraft = { id: clipId, start: initStart, duration: initDur }
      let lastClientX = originX
      let lastAlt = event.altKey
      let lastGuide: number | null = null
      let lastReach: number | null = null
      const raf = createRafCoalescer()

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
          const snapped = snapTime(
            initStart + dt,
            pxPerSec,
            candidates,
            0,
            Math.max(0, MAX_TIMELINE_DURATION - initDur),
            altKey,
          )
          latest = { id: clipId, start: snapped.time, duration: initDur }
          setGuide(snapped.guideAt)
        } else if (mode === 'start') {
          const endAt = initStart + initDur
          const snapped = snapTime(initStart + dt, pxPerSec, candidates, 0, endAt - MIN_CLIP, altKey)
          latest = { id: clipId, start: snapped.time, duration: roundTime(endAt - snapped.time) }
          setGuide(snapped.guideAt)
        } else {
          const snapped = snapTime(
            initStart + initDur + dt,
            pxPerSec,
            candidates,
            initStart + MIN_CLIP,
            MAX_TIMELINE_DURATION,
            altKey,
          )
          latest = { id: clipId, start: initStart, duration: roundTime(snapped.time - initStart) }
          setGuide(snapped.guideAt)
        }
        setReach(mode !== 'start' ? dragRunwayEnd(latest.start + latest.duration, duration) : null)
        setClipDraft(latest)
      }

      const autoScroll = mode !== 'start' ? createEdgeAutoScroll(scroller, () => applyAt(lastClientX, lastAlt)) : null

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
          setClipDraft(null)
          onDragActive(false)
          onOpenSubClip(clipId)
          return
        }
        const changed = Math.abs(latest.start - initStart) > 1e-4 || Math.abs(latest.duration - initDur) > 1e-4
        if (changed) {
          let mutated = false
          const off = editor.store.onChange(() => {
            mutated = true
          })
          try {
            commit(latest.start, latest.duration)
          } catch {
            mutated = false
          } finally {
            off()
          }
          if (mutated) {
            setClipDraft({ ...latest, committedAtVersion: designVersion })
            if (lastReach !== null) onDragReach(lastReach, true)
          } else {
            setReach(null)
            setClipDraft(null)
            onDragActive(false)
          }
        } else {
          setReach(null)
          setClipDraft(null)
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

  return {
    spanDraft: activeSpanDraft,
    clipDraft: activeClipDraft,
    startSpanDrag,
    startClipDrag,
    stepTrimKey,
  }
}
