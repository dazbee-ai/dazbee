// Smooth requestAnimationFrame drag coalescing and edge auto-scroll primitives for timeline bars.
import { MAX_TIMELINE_DURATION } from '@dazbee/schema'

export interface EdgeAutoScroll {
  update: (clientX: number) => void
  stop: () => void
}

export interface RafCoalescer {
  schedule: (fn: () => void) => void
  flush: () => void
  cancel: () => void
}

const EDGE_ZONE_PX = 44
const MAX_PX_PER_FRAME = 10

/**
 * Coalesces high-frequency pointermove callbacks (120–1000Hz) to at most one update per display
 * animation frame, with synchronous `flush()` on pointerup so final drop positions stay exact.
 */
export function createRafCoalescer(): RafCoalescer {
  let rafId: number | null = null
  let pending: (() => void) | null = null

  const run = () => {
    rafId = null
    const fn = pending
    pending = null
    fn?.()
  }

  return {
    schedule(fn: () => void) {
      pending = fn
      if (rafId === null) rafId = requestAnimationFrame(run)
    },
    flush() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
      const fn = pending
      pending = null
      fn?.()
    },
    cancel() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
      pending = null
    },
  }
}

/**
 * Computes a chunked extended runway duration when a drag reaches past the current frame duration,
 * returning `null` while inside `[0, duration]` so TimelineDrawer never re-renders or toggles
 * scrollbars during normal in-frame dragging.
 */
export function dragRunwayEnd(reachSec: number, frameDuration: number): number | null {
  if (reachSec <= frameDuration) return null
  return Math.min(MAX_TIMELINE_DURATION, Math.ceil((reachSec + 1.5) / 2) * 2)
}

/**
 * Starts/stops a smooth horizontal auto-scroll loop when `clientX` enters the leading or trailing
 * edge zone of `scroller`, calling `onStep` after each scroll increment so active drags update live.
 */
export function createEdgeAutoScroll(scroller: HTMLElement | null, onStep: () => void): EdgeAutoScroll {
  let rafId: number | null = null
  let velocity = 0

  const tick = () => {
    rafId = null
    if (!scroller || velocity === 0) return
    const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth)
    if (maxScroll <= 0) return
    const prev = scroller.scrollLeft
    scroller.scrollLeft = Math.max(0, Math.min(maxScroll, prev + velocity))
    if (scroller.scrollLeft !== prev) {
      onStep()
      if (velocity !== 0) rafId = requestAnimationFrame(tick)
    } else {
      velocity = 0
    }
  }

  return {
    update(clientX: number) {
      if (!scroller) return
      const rect = scroller.getBoundingClientRect()
      const rightStart = rect.right - EDGE_ZONE_PX
      const leftEnd = rect.left + EDGE_ZONE_PX
      const hasRightRoom = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1
      if (clientX > rightStart && hasRightRoom) {
        const ratio = Math.min(1.5, (clientX - rightStart) / EDGE_ZONE_PX)
        velocity = Math.max(2, ratio * MAX_PX_PER_FRAME)
      } else if (clientX < leftEnd && scroller.scrollLeft > 0) {
        const ratio = Math.min(1.5, (leftEnd - clientX) / EDGE_ZONE_PX)
        velocity = -Math.max(2, ratio * MAX_PX_PER_FRAME)
      } else {
        velocity = 0
      }
      if (velocity !== 0 && rafId === null) {
        rafId = requestAnimationFrame(tick)
      } else if (velocity === 0 && rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    },
    stop() {
      velocity = 0
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    },
  }
}
