'use client'

// Unified bottom assembly uniting ToolDock and TimelineDrawer into a single expandable surface.
// Uses an explicit 4-phase state machine (`closed -> pre-open -> open -> closing -> closed`) so
// mounting the drawer at the collapsed offset ALWAYS happens with `transition: none` BEFORE the
// GPU-composited `transform: translate3d` transition begins — zero downward flicker, zero frame-0
// mount jank, and seamless mid-flight interruption.
import { useReducedMotion } from 'motion/react'
import dynamic from 'next/dynamic'
import { type ReactNode, type TransitionEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { Editor } from '@dazbee/editor'

import { EDIT_PANEL_WIDTH } from '@/components/editor/stage-insets.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import type { TimelineZoomApi } from './timeline-drawer.tsx'
import { DEFAULT_PX_PER_SEC } from './timeline-snap.ts'
import { ReturnToEditChip, TimelineControlsTab } from './transport-bar.tsx'

type Phase = 'closed' | 'pre-open' | 'open' | 'closing'

export const DEFAULT_DRAWER_HEIGHT = 248

const TimelineDrawerContent = dynamic(() => import('./timeline-drawer.tsx').then((m) => m.TimelineDrawerContent), {
  ssr: false,
})

/** Distance in CSS pixels the floating collapsed pill sits above the stage bottom edge. */
const FLOAT_GAP = 18
const DRAWER_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'
const OPEN_MS = 280
const CLOSE_MS = 240

export function TimelineDock({
  editor,
  timelineOpen,
  clearRightPanel,
  height,
  onHeightChange,
  onSettled,
  start,
  dock,
}: {
  editor: Editor | null
  timelineOpen: boolean
  clearRightPanel: boolean
  height: number
  onHeightChange: (next: number) => void
  /** Called once expand/collapse settles so EditorShell re-measures stage chrome insets. */
  onSettled?: () => void
  start?: ReactNode
  /** Renders ToolDock with the synchronized visual expanded state. */
  dock: (expanded: boolean) => ReactNode
}) {
  const t = useMessages().editor.animate.timeline
  const reduced = useReducedMotion()
  const isOpen = timelineOpen && editor !== null

  const [phase, setPhase] = useState<Phase>(isOpen ? 'open' : 'closed')
  const [resizing, setResizing] = useState(false)
  const [pxPerSec, setPxPerSec] = useState(DEFAULT_PX_PER_SEC)
  const zoomApiRef = useRef<TimelineZoomApi | null>(null)
  const drawerRef = useRef<HTMLElement>(null)
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onSettledRef = useRef(onSettled)
  onSettledRef.current = onSettled

  // Synchronously transition phase before paint so `pre-open` mounts with `transition: none`
  // at the exact collapsed pixel before any CSS transform transition is enabled.
  useLayoutEffect(() => {
    if (settleTimer.current) {
      clearTimeout(settleTimer.current)
      settleTimer.current = null
    }
    if (isOpen) {
      setPhase((curr) => {
        if (curr === 'open') return curr
        if (reduced) return 'open'
        // If interrupting a close mid-flight, reverse directly to `open` from the current pixel.
        if (curr === 'closing') return 'open'
        return 'pre-open'
      })
      if (reduced) onSettledRef.current?.()
    } else {
      setPhase((curr) => {
        if (curr === 'closed') return curr
        if (reduced || curr === 'pre-open') return 'closed'
        return 'closing'
      })
      if (reduced) onSettledRef.current?.()
    }
  }, [isOpen, reduced])

  // Promote `pre-open -> open` after the browser has painted frame 0 (drawer mounted & positioned),
  // and guard `open` / `closing` with fallback settle timers.
  useEffect(() => {
    if (phase === 'pre-open') {
      let raf2 = 0
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setPhase('open'))
      })
      return () => {
        cancelAnimationFrame(raf1)
        cancelAnimationFrame(raf2)
      }
    }
    if (phase === 'open') {
      settleTimer.current = setTimeout(() => onSettledRef.current?.(), OPEN_MS + 40)
      return () => {
        if (settleTimer.current) clearTimeout(settleTimer.current)
      }
    }
    if (phase === 'closing') {
      settleTimer.current = setTimeout(() => {
        setPhase('closed')
        onSettledRef.current?.()
      }, CLOSE_MS + 40)
      return () => {
        if (settleTimer.current) clearTimeout(settleTimer.current)
      }
    }
    return undefined
  }, [phase])

  const handleTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.propertyName !== 'transform') return
    if (settleTimer.current) {
      clearTimeout(settleTimer.current)
      settleTimer.current = null
    }
    if (phase === 'closing') setPhase('closed')
    onSettledRef.current?.()
  }

  const drawerMounted = phase !== 'closed'
  const expanded = phase === 'open'
  // Account for `-mb-px` (1px border overlap) so `pre-open` / `closing` end matches `closed` to 0.00px.
  const collapsedOffset = Math.max(0, height - 1 - FLOAT_GAP)
  const translateY = phase === 'pre-open' || phase === 'closing' ? collapsedOffset : 0
  const animateTransform = (phase === 'open' || phase === 'closing') && !resizing && !reduced
  const drawerOpacityTransition =
    phase === 'closed' || phase === 'pre-open' || reduced
      ? 'none'
      : expanded
        ? 'opacity 150ms ease-out'
        : 'opacity 140ms ease-out 50ms'

  return (
    <div
      onTransitionEnd={handleTransitionEnd}
      style={{
        bottom: drawerMounted ? 0 : FLOAT_GAP,
        transform: `translate3d(0, ${translateY}px, 0)`,
        transition: animateTransform ? `transform ${phase === 'open' ? OPEN_MS : CLOSE_MS}ms ${DRAWER_EASE}` : 'none',
        willChange: drawerMounted ? 'transform' : 'auto',
        ...(clearRightPanel ? { ['--dock-end-inset' as string]: `${EDIT_PANEL_WIDTH}px` } : {}),
      }}
      className={cn(
        '@container/timeline pointer-events-none absolute start-0 z-[18] flex flex-col items-center',
        clearRightPanel ? 'end-0 lg:end-(--dock-end-inset)' : 'end-0',
      )}
    >
      <div
        className={cn(
          'pointer-events-none relative z-20 flex w-full items-end',
          drawerMounted && '-mb-px @min-[49rem]/timeline:gap-10',
        )}
      >
        <div className="flex min-w-0 flex-1 flex-col items-start @max-[49rem]/timeline:w-full @max-[49rem]/timeline:absolute @max-[49rem]/timeline:bottom-full @max-[49rem]/timeline:start-0">
          {/* Only lift the switcher above the tools when there isn't room beside them. */}
          <div
            className={cn(
              'flex max-w-full empty:hidden @max-[62rem]/timeline:absolute @max-[62rem]/timeline:start-0 @max-[62rem]/timeline:bottom-full @max-[62rem]/timeline:mb-2',
              drawerMounted && 'mb-2 @max-[49rem]/timeline:mb-12',
            )}
          >
            {start}
          </div>
          {drawerMounted && editor && (
            <div style={{ opacity: expanded ? 1 : 0, transition: drawerOpacityTransition }}>
              <ReturnToEditChip editor={editor} expanded={expanded} />
            </div>
          )}
        </div>

        <div className="shrink-0 @max-[49rem]/timeline:mx-auto">{dock(expanded)}</div>

        <div
          style={{ opacity: expanded ? 1 : 0, transition: drawerOpacityTransition }}
          className="flex min-w-max flex-1 items-end justify-end @max-[49rem]/timeline:absolute @max-[49rem]/timeline:bottom-full @max-[49rem]/timeline:end-1 @max-[49rem]/timeline:mb-2"
        >
          {drawerMounted && editor && (
            <TimelineControlsTab
              editor={editor}
              pxPerSec={pxPerSec}
              expanded={expanded}
              onZoom={(next) => zoomApiRef.current?.zoom(next)}
              onFit={() => zoomApiRef.current?.fit()}
            />
          )}
        </div>
      </div>

      {drawerMounted && editor && (
        <section
          ref={drawerRef}
          data-timeline-chrome={phase === 'open' ? '' : undefined}
          data-testid="timeline-drawer"
          aria-label={t.label}
          aria-hidden={!expanded}
          inert={!expanded}
          style={{
            height,
            opacity: expanded ? 1 : 0,
            transition: drawerOpacityTransition,
            contain: 'layout style',
            willChange: 'opacity',
          }}
          className={cn(
            'relative flex w-full flex-col border-t border-side-edge bg-side',
            expanded ? 'pointer-events-auto' : 'pointer-events-none',
          )}
        >
          <TimelineDrawerContent
            editor={editor}
            height={height}
            drawerRef={drawerRef}
            pxPerSec={pxPerSec}
            onPxPerSecChange={setPxPerSec}
            zoomApiRef={zoomApiRef}
            onResizeHeight={onHeightChange}
            onResizeStateChange={setResizing}
          />
        </section>
      )}
    </div>
  )
}
