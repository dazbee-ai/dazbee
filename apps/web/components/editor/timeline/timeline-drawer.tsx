'use client'

// Collapsible/resizable Studio TimelineDrawer (playback lives in ToolDock; options & collapse sit in TimelineControlsTab).
import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import type { Editor } from '@dazbee/editor'
import { type AudioClip, hasLayerMotion, MAX_TIMELINE_DURATION, resolveFrameTimeline } from '@dazbee/schema'

import { useSelection, useShownFrames } from '@/components/editor/editor-hooks.ts'
import { useLiveDesign } from '@/components/editor/use-live-design.ts'
import { useOverlayScroll } from '@/components/ui/overlay-scroll.ts'
import { cn } from '@/lib/cn.ts'
import { treeRows } from '@/lib/editor/layer-tree.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { AudioLaneBars, AudioLaneLabels } from './audio-lanes.tsx'
import { TIMELINE_PAD_START, TIMELINE_TAIL_PX, TimeRuler, TRACK_LABEL_WIDTH } from './time-ruler.tsx'
import { MAX_PX_PER_SEC, MIN_FIT_PX_PER_SEC } from './timeline-snap.ts'
import { TrackRowLabel, TrackRowLane } from './track-row.tsx'
import { type PlaybackSnapshot, usePlayback, usePlayheadTick } from './use-playback.ts'
import { useTimelineViewport } from './use-timeline-viewport.ts'

export interface TimelineZoomApi {
  zoom: (nextPxPerSec: number) => void
  fit: () => void
}

export const DEFAULT_DRAWER_HEIGHT = 248
const MIN_DRAWER_HEIGHT = 168

function fittedPxPerSec(availableLaneWidth: number, duration: number): number {
  const usable = Math.max(1, availableLaneWidth - TIMELINE_PAD_START - TIMELINE_TAIL_PX - 1)
  return Math.max(MIN_FIT_PX_PER_SEC, Math.min(MAX_PX_PER_SEC, Math.floor(usable / Math.max(0.5, duration))))
}

export function TimelineDrawerContent({
  editor,
  height,
  drawerRef,
  pxPerSec,
  onPxPerSecChange,
  zoomApiRef,
  onResizeHeight,
  onResizeStateChange,
}: {
  editor: Editor
  height: number
  drawerRef?: RefObject<HTMLElement | null>
  pxPerSec: number
  onPxPerSecChange: (next: number) => void
  zoomApiRef: RefObject<TimelineZoomApi | null>
  onResizeHeight: (next: number) => void
  onResizeStateChange?: (resizing: boolean) => void
}) {
  const { design, version } = useLiveDesign(editor, 'held places')
  const selection = useSelection(editor)
  const frames = useShownFrames(editor)
  const playback = usePlayback(editor)

  const activeFrameId = playback.activeFrameId ?? frames[0]?.id ?? null
  const activeFrame = activeFrameId ? design.frames[activeFrameId] : undefined
  const timeline = resolveFrameTimeline(activeFrame?.timeline)
  const audioClips = activeFrame?.timeline?.audio ?? []

  return (
    <TimelineDrawerBody
      editor={editor}
      design={design}
      designVersion={version}
      frameId={activeFrameId}
      frameName={activeFrame?.name ?? ''}
      duration={timeline.duration}
      audioClips={audioClips}
      selection={selection}
      playback={playback}
      height={height}
      drawerRef={drawerRef}
      pxPerSec={pxPerSec}
      onPxPerSecChange={onPxPerSecChange}
      zoomApiRef={zoomApiRef}
      onResizeHeight={onResizeHeight}
      onResizeStateChange={onResizeStateChange}
    />
  )
}

function TimelineDrawerBody({
  editor,
  design,
  designVersion,
  frameId,
  frameName,
  duration,
  audioClips,
  selection,
  playback,
  height,
  drawerRef,
  pxPerSec,
  onPxPerSecChange,
  zoomApiRef,
  onResizeHeight,
  onResizeStateChange,
}: {
  editor: Editor
  design: ReturnType<Editor['design']>
  designVersion: number
  frameId: string | null
  frameName: string
  duration: number
  audioClips: readonly AudioClip[]
  selection: string[]
  playback: PlaybackSnapshot
  height: number
  drawerRef?: RefObject<HTMLElement | null> | undefined
  pxPerSec: number
  onPxPerSecChange: (next: number) => void
  zoomApiRef: RefObject<TimelineZoomApi | null>
  onResizeHeight: (next: number) => void
  onResizeStateChange?: ((resizing: boolean) => void) | undefined
}) {
  const t = useMessages().editor.animate.timeline
  const [laneViewportWidth, setLaneViewportWidth] = useState(0)
  const [animatedOnly, setAnimatedOnly] = useState(false)
  const [expandedLayers, setExpandedLayers] = useState<ReadonlySet<string>>(() => new Set())
  const [snapGuideAt, setSnapGuideAt] = useState<number | null>(null)
  const [dragReach, setDragReach] = useState<{ sec: number; committedAtVersion?: number } | null>(null)
  const vScrollerRef = useRef<HTMLDivElement>(null)
  const setVScroller = useOverlayScroll(vScrollerRef)
  const hScrollerRef = useRef<HTMLDivElement>(null)
  const rulerScrollerRef = useRef<HTMLDivElement>(null)
  const lanesRef = useRef<HTMLDivElement>(null)
  const needleRef = useRef<HTMLDivElement>(null)
  const userZoomed = useRef(false)
  const draggingRef = useRef(false)
  const fittedFrameRef = useRef<string | null>(null)
  const pxPerSecRef = useRef(pxPerSec)
  pxPerSecRef.current = pxPerSec
  const isPlayingRef = useRef(playback.isPlaying)
  isPlayingRef.current = playback.isPlaying

  const activeDragReach =
    dragReach && (dragReach.committedAtVersion === undefined || dragReach.committedAtVersion === designVersion)
      ? dragReach.sec
      : null

  const selectedSet = useMemo(() => new Set(selection), [selection])

  // Auto-expand the selected layer's clip sub-lanes when it has clips so users immediately see its pills.
  useEffect(() => {
    const first = selection[0]
    if (!first) return
    const motion = design.nodes[first]?.props.motion
    if (motion && (motion.clips.length > 0 || motion.path !== undefined)) {
      setExpandedLayers((prev) => (prev.has(first) ? prev : new Set([...prev, first])))
    }
  }, [selection, design, designVersion])

  // Flat list of all layers in the frame (expand every container so nested animated layers show).
  const allRows = useMemo(() => {
    if (!frameId) return []
    const allOpen = new Set(Object.keys(design.nodes))
    return treeRows(design, frameId, allOpen).rows
  }, [design, designVersion, frameId])

  const shownRows = useMemo(
    () => (animatedOnly ? allRows.filter((r) => hasLayerMotion(r.node.props.motion)) : allRows),
    [allRows, animatedOnly],
  )
  const allLayerIds = useMemo(() => allRows.map((r) => r.id), [allRows])

  const displayDuration =
    activeDragReach !== null ? Math.max(duration, Math.min(MAX_TIMELINE_DURATION, activeDragReach)) : duration
  const minLaneWidth = laneViewportWidth > 0 ? laneViewportWidth : 360
  const contentLaneWidth = Math.floor(TIMELINE_PAD_START + displayDuration * pxPerSec + TIMELINE_TAIL_PX)
  const totalWidth = Math.max(minLaneWidth, contentLaneWidth)
  const isEmpty = shownRows.length === 0 && audioClips.length === 0

  const handleZoomChange = useCallback(
    (next: number) => {
      userZoomed.current = true
      onPxPerSecChange(next)
    },
    [onPxPerSecChange],
  )

  const {
    scrollEdges,
    panning,
    resetHorizontalScroll,
    handleTracksScroll,
    handleRulerScroll,
    zoomTo,
    startMiddlePan,
    handleLanesPointerDown,
    followPlayhead,
  } = useTimelineViewport({
    editor,
    duration,
    pxPerSec,
    totalWidth,
    laneViewportWidth,
    isEmpty,
    hScrollerRef,
    rulerScrollerRef,
    lanesRef,
    onZoomChange: handleZoomChange,
  })

  const handleDragReach = useCallback(
    (sec: number | null, pinUntilNextVersion = false) => {
      if (sec === null) {
        setDragReach(null)
        if (!userZoomed.current) resetHorizontalScroll()
        return
      }
      setDragReach((prev) => {
        if (pinUntilNextVersion) return { sec, committedAtVersion: designVersion }
        if (prev?.sec === sec && prev.committedAtVersion === undefined) return prev
        return { sec }
      })
    },
    [designVersion, resetHorizontalScroll],
  )

  const prevVersionRef = useRef(designVersion)

  // When a committed drag lands on the next `onDraw` rAF (`designVersion` advances), unfreeze ResizeObserver
  // BEFORE the `duration` auto-fit effect runs so runway clear, scroll reset, and re-fit happen in 1 paint.
  useLayoutEffect(() => {
    if (prevVersionRef.current === designVersion) return
    prevVersionRef.current = designVersion
    draggingRef.current = false
    if (dragReach?.committedAtVersion !== undefined && dragReach.committedAtVersion !== designVersion) {
      setDragReach(null)
      if (!userZoomed.current) resetHorizontalScroll()
    }
  }, [designVersion, dragReach, resetHorizontalScroll])

  // Track right-pane lane width so ruler/tracks always fill 100% width and auto-fit cleanly on open
  // or frame switch. When `duration` shrinks (e.g. auto-shrinking ad duration after trimming a layer),
  // keep `pxPerSec` steady so the bar never zooms/jumps under the cursor; only auto-fit if `duration`
  // expands past the visible lane width or when the user switches frames / clicks Fit.
  useLayoutEffect(() => {
    const el = rulerScrollerRef.current
    if (!el) return
    const syncWidth = () => {
      if (draggingRef.current) return
      const w = Math.floor(el.getBoundingClientRect().width) || el.clientWidth
      if (w <= 0) return
      setLaneViewportWidth(w)
      if (userZoomed.current) return
      const isNewFrame = fittedFrameRef.current !== frameId
      const neededWidth = Math.floor(TIMELINE_PAD_START + duration * pxPerSecRef.current + TIMELINE_TAIL_PX)
      if (isNewFrame || neededWidth > w) {
        fittedFrameRef.current = frameId
        onPxPerSecChange(fittedPxPerSec(w, duration))
        if (isNewFrame) resetHorizontalScroll()
      }
    }
    syncWidth()
    const observer = new ResizeObserver(syncWidth)
    observer.observe(el)
    return () => observer.disconnect()
  }, [duration, frameId, onPxPerSecChange, resetHorizontalScroll])

  const syncNeedle = (sec: number) => {
    if (!needleRef.current) return
    const x = TIMELINE_PAD_START + sec * pxPerSec
    needleRef.current.style.transform = `translate3d(${x}px, 0, 0)`
  }

  usePlayheadTick(editor, (sec) => {
    syncNeedle(sec)
    followPlayhead(sec, isPlayingRef.current)
  })

  useLayoutEffect(() => {
    syncNeedle(editor.playback.time())
  }, [editor, pxPerSec, duration])

  const handleSnapGuide = useCallback((at: number | null) => {
    setSnapGuideAt((prev) => (prev === at ? prev : at))
  }, [])

  const handleDragActive = useCallback(
    (active: boolean) => {
      draggingRef.current = active
      if (!active && !userZoomed.current && rulerScrollerRef.current) {
        const w =
          Math.floor(rulerScrollerRef.current.getBoundingClientRect().width) || rulerScrollerRef.current.clientWidth
        const neededWidth = Math.floor(TIMELINE_PAD_START + duration * pxPerSecRef.current + TIMELINE_TAIL_PX)
        if (w > 0 && neededWidth > w) {
          onPxPerSecChange(fittedPxPerSec(w, duration))
        }
      }
    },
    [duration, onPxPerSecChange],
  )

  const fitTimeline = useCallback(() => {
    const w = rulerScrollerRef.current
      ? Math.floor(rulerScrollerRef.current.getBoundingClientRect().width) || rulerScrollerRef.current.clientWidth
      : 484
    userZoomed.current = false
    onPxPerSecChange(fittedPxPerSec(w, duration))
    resetHorizontalScroll()
  }, [duration, onPxPerSecChange, resetHorizontalScroll])

  zoomApiRef.current = { zoom: zoomTo, fit: fitTimeline }

  const resizeCleanupRef = useRef<(() => void) | null>(null)
  useEffect(() => () => resizeCleanupRef.current?.(), [])

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    resizeCleanupRef.current?.()
    const target = event.currentTarget
    const drawerEl = drawerRef?.current ?? target.closest<HTMLElement>('[data-testid="timeline-drawer"]')
    target.setPointerCapture(event.pointerId)
    onResizeStateChange?.(true)
    const startY = event.clientY
    const startH = height
    const maxH = Math.round(window.innerHeight * 0.55)
    let latestHeight = startH
    let rafId = 0
    const applyHeight = () => {
      rafId = 0
      if (drawerEl) drawerEl.style.height = `${latestHeight}px`
    }
    const onMove = (ev: PointerEvent) => {
      latestHeight = Math.max(MIN_DRAWER_HEIGHT, Math.min(maxH, startH + (startY - ev.clientY)))
      if (drawerEl) {
        if (!rafId) rafId = requestAnimationFrame(applyHeight)
      } else {
        onResizeHeight(latestHeight)
      }
    }
    const onUp = () => {
      resizeCleanupRef.current = null
      if (rafId) {
        cancelAnimationFrame(rafId)
        rafId = 0
      }
      if (drawerEl) drawerEl.style.height = `${latestHeight}px`
      onResizeStateChange?.(false)
      onResizeHeight(latestHeight)
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onUp)
      target.removeEventListener('pointercancel', onUp)
    }
    resizeCleanupRef.current = onUp
    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onUp)
    target.addEventListener('pointercancel', onUp)
  }

  const toggleExpand = useCallback((id: string) => {
    setExpandedLayers((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  return (
    <>
      {/* Full-width top-edge resize grip sitting behind the ToolDock island and right controls tab */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={t.resize}
        onPointerDown={startResize}
        className="group/resize absolute inset-x-0 -top-1 z-10 h-2 cursor-ns-resize"
      >
        <span className="pointer-events-none absolute inset-x-0 top-1 h-px bg-transparent transition-colors duration-[var(--chrome-fast)] group-hover/resize:bg-accent" />
      </div>

      <div dir="ltr" className="relative flex min-h-0 flex-1 flex-col bg-bg">
        {/* Pinned header row: fixed left frame corner + right-only horizontally synced ruler */}
        <TimeRuler
          editor={editor}
          frameName={frameName}
          duration={duration}
          tickDuration={displayDuration}
          pxPerSec={pxPerSec}
          totalWidth={totalWidth}
          animatedOnly={animatedOnly}
          onToggleAnimatedOnly={() => setAnimatedOnly((was) => !was)}
          rulerScrollerRef={rulerScrollerRef}
          onRulerScroll={handleRulerScroll}
          onRulerPointerDown={startMiddlePan}
          panning={panning}
        />

        {/* Vertically scrollable tracks body: fixed left layer list + right-only horizontally scrollable lanes */}
        <div
          ref={setVScroller}
          className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
        >
          {isEmpty ? (
            <div className="flex h-28 items-center justify-center px-6 text-caption text-muted">{t.emptyFrame}</div>
          ) : (
            <div dir="ltr" className="flex min-h-full">
              <div
                className="flex shrink-0 flex-col border-e border-line bg-side pb-2 select-none"
                style={{ width: TRACK_LABEL_WIDTH }}
              >
                {shownRows.map((row) => (
                  <TrackRowLabel
                    key={row.id}
                    row={row}
                    frameId={frameId ?? ''}
                    selected={selectedSet.has(row.id)}
                    selectedClipId={playback.selectedClipId}
                    expanded={expandedLayers.has(row.id)}
                    onToggleExpand={toggleExpand}
                    editor={editor}
                  />
                ))}

                {frameId && <AudioLaneLabels editor={editor} frameId={frameId} clips={audioClips} />}
              </div>

              <div
                ref={hScrollerRef}
                dir="ltr"
                data-hide-x-scrollbar
                onScroll={handleTracksScroll}
                onPointerDown={handleLanesPointerDown}
                className={cn(
                  'relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden overscroll-x-contain',
                  panning && 'cursor-grabbing',
                )}
              >
                <div ref={lanesRef} className="relative min-h-full min-w-full pb-2" style={{ width: totalWidth }}>
                  {shownRows.map((row) => (
                    <TrackRowLane
                      key={row.id}
                      row={row}
                      design={design}
                      designVersion={designVersion}
                      allLayerIds={allLayerIds}
                      frameId={frameId ?? ''}
                      duration={duration}
                      pxPerSec={pxPerSec}
                      selected={selectedSet.has(row.id)}
                      selectedClipId={playback.selectedClipId}
                      expanded={expandedLayers.has(row.id)}
                      onSnapGuide={handleSnapGuide}
                      onDragReach={handleDragReach}
                      onDragActive={handleDragActive}
                      scrollerRef={hScrollerRef}
                      editor={editor}
                    />
                  ))}

                  {frameId && (
                    <AudioLaneBars
                      editor={editor}
                      design={design}
                      designVersion={designVersion}
                      allLayerIds={allLayerIds}
                      frameId={frameId}
                      clips={audioClips}
                      duration={duration}
                      pxPerSec={pxPerSec}
                      onSnapGuide={handleSnapGuide}
                      onDragReach={handleDragReach}
                      onDragActive={handleDragActive}
                      scrollerRef={hScrollerRef}
                    />
                  )}

                  {/* Magnetic snap vertical guide hairline (clipped strictly to right lanes pane) */}
                  {snapGuideAt !== null && (
                    <div
                      aria-hidden
                      className="pointer-events-none absolute inset-y-0 z-25 w-px bg-accent/70"
                      style={{ left: TIMELINE_PAD_START + snapGuideAt * pxPerSec }}
                    />
                  )}

                  {/* 60fps ref-driven full-height vertical playhead needle (clipped strictly to right lanes pane) */}
                  <div
                    ref={needleRef}
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 start-0 z-25 w-[1.5px] -translate-x-1/2 bg-accent-solid will-change-transform"
                    style={{
                      transform: `translate3d(${TIMELINE_PAD_START + editor.playback.time() * pxPerSec}px, 0, 0)`,
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Subtle leading/trailing edge fades over the right pane when zoomed content extends off-screen */}
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-y-0 z-[31] w-5 bg-linear-to-r from-bg/85 to-transparent transition-opacity duration-150',
            scrollEdges.left ? 'opacity-100' : 'opacity-0',
          )}
          style={{ insetInlineStart: TRACK_LABEL_WIDTH }}
        />
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-y-0 end-0 z-[31] w-6 bg-linear-to-l from-bg/85 to-transparent transition-opacity duration-150',
            scrollEdges.right ? 'opacity-100' : 'opacity-0',
          )}
        />
      </div>
    </>
  )
}
