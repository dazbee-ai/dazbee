'use client'

// Right-pane timeline viewport interactions: synced ruler/track horizontal scroll, edge fade flags,
// cursor/playhead-anchored zoom (buttons & Ctrl+wheel), middle-mouse pan, empty-lane scrubbing, and
// playback playhead auto-follow.
import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type UIEvent as ReactUIEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import type { Editor } from '@dazbee/editor'

import { TIMELINE_PAD_START } from './time-ruler.tsx'
import { anchoredScrollLeft, MAX_PX_PER_SEC, MIN_PX_PER_SEC, playheadFollowScrollLeft } from './timeline-snap.ts'

export interface ScrollEdges {
  left: boolean
  right: boolean
}

const SCRUB_BLOCK_SELECTOR =
  '[data-timeline-span], [data-timeline-clip], [data-timeline-path], [data-timeline-audio-bar], button, [role="slider"]'

export function useTimelineViewport({
  editor,
  duration,
  pxPerSec,
  totalWidth,
  laneViewportWidth,
  isEmpty,
  hScrollerRef,
  rulerScrollerRef,
  lanesRef,
  onZoomChange,
}: {
  editor: Editor
  duration: number
  pxPerSec: number
  totalWidth: number
  laneViewportWidth: number
  isEmpty: boolean
  hScrollerRef: RefObject<HTMLDivElement | null>
  rulerScrollerRef: RefObject<HTMLDivElement | null>
  lanesRef: RefObject<HTMLDivElement | null>
  onZoomChange: (nextPxPerSec: number) => void
}) {
  const [scrollEdges, setScrollEdges] = useState<ScrollEdges>({ left: false, right: false })
  const [panning, setPanning] = useState(false)
  const pendingAnchorRef = useRef<{ anchorSec: number; anchorOffsetPx: number } | null>(null)
  const activeDragCleanup = useRef<(() => void) | null>(null)
  const pxPerSecRef = useRef(pxPerSec)
  pxPerSecRef.current = pxPerSec
  const durationRef = useRef(duration)
  durationRef.current = duration

  useEffect(() => () => activeDragCleanup.current?.(), [])

  const activeScroller = useCallback(
    () => hScrollerRef.current ?? rulerScrollerRef.current,
    [hScrollerRef, rulerScrollerRef],
  )

  const syncScrollEdges = useCallback(() => {
    const el = activeScroller()
    if (!el) return
    const left = el.scrollLeft > 1
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setScrollEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }))
  }, [activeScroller])

  const setHorizontalScroll = useCallback(
    (x: number) => {
      if (hScrollerRef.current && hScrollerRef.current.scrollLeft !== x) hScrollerRef.current.scrollLeft = x
      if (rulerScrollerRef.current && rulerScrollerRef.current.scrollLeft !== x) rulerScrollerRef.current.scrollLeft = x
      syncScrollEdges()
    },
    [hScrollerRef, rulerScrollerRef, syncScrollEdges],
  )

  const resetHorizontalScroll = useCallback(() => {
    pendingAnchorRef.current = null
    setHorizontalScroll(0)
  }, [setHorizontalScroll])

  const handleTracksScroll = useCallback(
    (event: ReactUIEvent<HTMLDivElement>) => {
      const x = event.currentTarget.scrollLeft
      if (rulerScrollerRef.current && rulerScrollerRef.current.scrollLeft !== x) {
        rulerScrollerRef.current.scrollLeft = x
      }
      syncScrollEdges()
    },
    [rulerScrollerRef, syncScrollEdges],
  )

  const handleRulerScroll = useCallback(
    (event: ReactUIEvent<HTMLDivElement>) => {
      const x = event.currentTarget.scrollLeft
      if (hScrollerRef.current && hScrollerRef.current.scrollLeft !== x) {
        hScrollerRef.current.scrollLeft = x
      }
      syncScrollEdges()
    },
    [hScrollerRef, syncScrollEdges],
  )

  const zoomTo = useCallback(
    (nextRaw: number, anchorClientX?: number) => {
      const next = Math.max(MIN_PX_PER_SEC, Math.min(MAX_PX_PER_SEC, Math.round(nextRaw)))
      const cur = pxPerSecRef.current
      if (next === cur) return
      const scroller = activeScroller()
      if (scroller && cur > 0) {
        const scrollLeft = scroller.scrollLeft
        const viewW = scroller.clientWidth
        if (anchorClientX !== undefined) {
          const rect = scroller.getBoundingClientRect()
          const anchorOffsetPx = Math.max(0, Math.min(viewW, anchorClientX - rect.left))
          const anchorSec = Math.max(0, (scrollLeft + anchorOffsetPx - TIMELINE_PAD_START) / cur)
          pendingAnchorRef.current = { anchorSec, anchorOffsetPx }
        } else {
          const playheadSec = editor.playback.time()
          const playheadX = TIMELINE_PAD_START + playheadSec * cur
          const playheadVisible = playheadX >= scrollLeft && playheadX <= scrollLeft + viewW
          if (playheadVisible) {
            pendingAnchorRef.current = { anchorSec: playheadSec, anchorOffsetPx: playheadX - scrollLeft }
          } else {
            const anchorOffsetPx = viewW / 2
            const anchorSec = Math.max(0, (scrollLeft + anchorOffsetPx - TIMELINE_PAD_START) / cur)
            pendingAnchorRef.current = { anchorSec, anchorOffsetPx }
          }
        }
      }
      onZoomChange(next)
    },
    [activeScroller, editor, onZoomChange],
  )

  // Apply pending zoom anchor scroll synchronously after the new `totalWidth` lays out, then refresh edge fades.
  useLayoutEffect(() => {
    const pending = pendingAnchorRef.current
    if (pending) {
      pendingAnchorRef.current = null
      const scroller = activeScroller()
      if (scroller) {
        const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth)
        setHorizontalScroll(
          anchoredScrollLeft(pending.anchorSec, pxPerSec, pending.anchorOffsetPx, maxScroll, TIMELINE_PAD_START),
        )
        return
      }
    }
    syncScrollEdges()
  }, [pxPerSec, totalWidth, laneViewportWidth, isEmpty, activeScroller, setHorizontalScroll, syncScrollEdges])

  // Non-passive wheel handling: Ctrl/Cmd+wheel zooms around cursor; vertical wheel on ruler pans horizontally.
  useEffect(() => {
    const rulerEl = rulerScrollerRef.current
    const tracksEl = hScrollerRef.current
    const onWheel = (fromRuler: boolean) => (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const factor = Math.max(0.7, Math.min(1.4, Math.exp(-event.deltaY * 0.004)))
        const cur = pxPerSecRef.current
        let next = Math.round(cur * factor)
        if (next === cur && event.deltaY !== 0) next = cur + (event.deltaY < 0 ? 1 : -1)
        zoomTo(next, event.clientX)
        return
      }
      if (fromRuler && Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        const scroller = activeScroller()
        if (!scroller) return
        const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth)
        if (maxScroll <= 0) return
        event.preventDefault()
        setHorizontalScroll(Math.max(0, Math.min(maxScroll, scroller.scrollLeft + event.deltaY)))
      }
    }
    const rulerWheel = onWheel(true)
    const tracksWheel = onWheel(false)
    rulerEl?.addEventListener('wheel', rulerWheel, { passive: false })
    tracksEl?.addEventListener('wheel', tracksWheel, { passive: false })
    return () => {
      rulerEl?.removeEventListener('wheel', rulerWheel)
      tracksEl?.removeEventListener('wheel', tracksWheel)
    }
  }, [activeScroller, hScrollerRef, isEmpty, rulerScrollerRef, setHorizontalScroll, zoomTo])

  const startMiddlePan = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 1) return
      const scroller = activeScroller()
      if (!scroller) return
      const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth)
      if (maxScroll <= 0) return
      event.preventDefault()
      activeDragCleanup.current?.()
      const target = event.currentTarget
      target.setPointerCapture(event.pointerId)
      const originX = event.clientX
      const originScrollLeft = scroller.scrollLeft
      setPanning(true)

      const onMove = (ev: PointerEvent) => {
        const max = Math.max(0, scroller.scrollWidth - scroller.clientWidth)
        const next = Math.max(0, Math.min(max, originScrollLeft - (ev.clientX - originX)))
        setHorizontalScroll(next)
      }
      const onUp = () => {
        activeDragCleanup.current = null
        setPanning(false)
        target.removeEventListener('pointermove', onMove)
        target.removeEventListener('pointerup', onUp)
        target.removeEventListener('pointercancel', onUp)
      }
      activeDragCleanup.current = onUp
      target.addEventListener('pointermove', onMove)
      target.addEventListener('pointerup', onUp)
      target.addEventListener('pointercancel', onUp)
    },
    [activeScroller, setHorizontalScroll],
  )

  const handleLanesPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button === 1) {
        startMiddlePan(event)
        return
      }
      if (event.button !== 0) return
      if (event.target instanceof Element && event.target.closest(SCRUB_BLOCK_SELECTOR)) return
      const lanes = lanesRef.current
      if (!lanes) return
      activeDragCleanup.current?.()
      const target = event.currentTarget
      target.setPointerCapture(event.pointerId)

      const seekAt = (clientX: number) => {
        const rect = lanes.getBoundingClientRect()
        const localX = clientX - rect.left - TIMELINE_PAD_START
        const tSec = Math.max(0, Math.min(durationRef.current, localX / pxPerSecRef.current))
        editor.playback.seek(tSec, 'scrubbing')
      }

      seekAt(event.clientX)
      const onMove = (ev: PointerEvent) => seekAt(ev.clientX)
      const onUp = () => {
        activeDragCleanup.current = null
        editor.playback.endScrub()
        target.removeEventListener('pointermove', onMove)
        target.removeEventListener('pointerup', onUp)
        target.removeEventListener('pointercancel', onUp)
      }
      activeDragCleanup.current = onUp
      target.addEventListener('pointermove', onMove)
      target.addEventListener('pointerup', onUp)
      target.addEventListener('pointercancel', onUp)
    },
    [editor, lanesRef, startMiddlePan],
  )

  const followPlayhead = useCallback(
    (sec: number, isPlaying: boolean) => {
      if (!isPlaying) return
      const scroller = activeScroller()
      if (!scroller) return
      const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth)
      const needleX = TIMELINE_PAD_START + sec * pxPerSecRef.current
      const next = playheadFollowScrollLeft(
        needleX,
        scroller.scrollLeft,
        scroller.clientWidth,
        maxScroll,
        TIMELINE_PAD_START,
      )
      if (next !== null) setHorizontalScroll(next)
    },
    [activeScroller, setHorizontalScroll],
  )

  return {
    scrollEdges,
    panning,
    resetHorizontalScroll,
    handleTracksScroll,
    handleRulerScroll,
    zoomTo,
    startMiddlePan,
    handleLanesPointerDown,
    followPlayhead,
  }
}
