// Pure magnetic snapping, adaptive tick calculation, and tabular timecode formatting for the timeline.
import type { Design, LayerMotion } from '@dazbee/schema'

/** Horizontal snap capture distance in CSS pixels. */
export const SNAP_THRESHOLD_PX = 5
/** Minimum and maximum timeline horizontal zoom levels (CSS pixels per second). */
export const MIN_FIT_PX_PER_SEC = 8
export const MIN_PX_PER_SEC = 40
export const MAX_PX_PER_SEC = 320
export const DEFAULT_PX_PER_SEC = 110

export interface SnapResult {
  time: number
  /** The snapped guide timestamp (seconds), or null when no snap target captured the drag. */
  guideAt: number | null
}

export interface RulerStep {
  majorSec: number
  minorDivisions: number
}

/**
 * Snaps `rawTime` (clamped to `[min, max]`) to the closest candidate within `SNAP_THRESHOLD_PX`.
 * Candidates normally include `0`, frame `duration`, current `playhead`, and sibling layer/clip edges.
 */
export function snapTime(
  rawTime: number,
  pxPerSec: number,
  candidates: readonly number[],
  min = 0,
  max = Number.POSITIVE_INFINITY,
  disabled = false,
): SnapResult {
  const clamped = Math.max(min, Math.min(max, rawTime))
  if (disabled || pxPerSec <= 0) return { time: roundTime(clamped), guideAt: null }
  const thresholdSec = SNAP_THRESHOLD_PX / pxPerSec
  let best = clamped
  let bestDist = thresholdSec + 1e-9
  let guideAt: number | null = null
  for (const target of candidates) {
    if (target < min - 1e-6 || target > max + 1e-6) continue
    const dist = Math.abs(clamped - target)
    if (dist < bestDist) {
      bestDist = dist
      best = Math.max(min, Math.min(max, target))
      guideAt = best
    }
  }
  return { time: roundTime(best), guideAt }
}

/** Collects deduplicated magnetic snap points from frame bounds, playhead, and other layers/clips. */
export function collectSnapTargets(
  design: Design,
  layerIds: readonly string[],
  duration: number,
  playheadTime: number,
  excludeLayerId?: string,
  excludeClipId?: string,
): number[] {
  const set = new Set<number>([0, duration])
  if (playheadTime > 0.001) set.add(roundTime(playheadTime))
  for (const id of layerIds) {
    const motion: LayerMotion | undefined = design.nodes[id]?.props.motion
    if (!motion) continue
    const isSelfLayer = id === excludeLayerId
    // Dragging a layer's own span excludes its own trims, clips, and path so it never self-snaps.
    if (isSelfLayer && excludeClipId === undefined) continue
    if (!isSelfLayer) {
      if (motion.trimStart !== undefined) set.add(roundTime(motion.trimStart))
      if (motion.trimEnd !== undefined) set.add(roundTime(motion.trimEnd))
    }
    for (const clip of motion.clips) {
      if (isSelfLayer && clip.id === excludeClipId) continue
      set.add(roundTime(clip.start))
      set.add(roundTime(Math.min(duration, clip.start + clip.duration)))
    }
    if (motion.path && !(isSelfLayer && excludeClipId === '__path__')) {
      set.add(roundTime(motion.path.start))
      set.add(roundTime(Math.min(duration, motion.path.start + motion.path.duration)))
    }
  }
  return [...set].sort((a, b) => a - b)
}

/** Picks clean major & minor ruler intervals so labels never crowd at any zoom level. */
export function adaptiveRulerStep(pxPerSec: number): RulerStep {
  if (pxPerSec >= 200) return { majorSec: 0.5, minorDivisions: 5 }
  if (pxPerSec >= 90) return { majorSec: 1, minorDivisions: 4 }
  if (pxPerSec >= 48) return { majorSec: 2, minorDivisions: 4 }
  if (pxPerSec >= 20) return { majorSec: 5, minorDivisions: 5 }
  return { majorSec: 10, minorDivisions: 5 }
}

/** Formats seconds as compact `1.4s` for ruler flags and collapsed pill. */
export function formatShortSeconds(sec: number): string {
  const clamped = Math.max(0, sec)
  return `${clamped.toFixed(1)}s`
}

/** Formats seconds as `00:01.40` for the expanded transport bar's tabular timecode. */
export function formatTimecode(sec: number): string {
  const clamped = Math.max(0, sec)
  const mins = Math.floor(clamped / 60)
  const rem = clamped - mins * 60
  const secs = Math.floor(rem)
  const hundredths = Math.floor((rem - secs) * 100 + 1e-6)
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`
}

/** Frame number at `sec` for `fps` (0-indexed). */
export function frameIndexAt(sec: number, fps: number): number {
  return Math.max(0, Math.round(Math.max(0, sec) * fps))
}

export function roundTime(sec: number): number {
  return Math.round(sec * 1000) / 1000
}

/** Computes horizontal `scrollLeft` keeping `anchorSec` pinned at `anchorOffsetPx` after a zoom change. */
export function anchoredScrollLeft(
  anchorSec: number,
  nextPxPerSec: number,
  anchorOffsetPx: number,
  maxScroll: number,
  padStartPx: number,
): number {
  const raw = padStartPx + anchorSec * nextPxPerSec - anchorOffsetPx
  return Math.max(0, Math.min(Math.max(0, maxScroll), Math.round(raw)))
}

/**
 * Computes the next `scrollLeft` to keep the playhead inside the visible viewport during playback,
 * or `null` when no scroll adjustment is needed.
 */
export function playheadFollowScrollLeft(
  needleX: number,
  scrollLeft: number,
  viewportWidth: number,
  maxScroll: number,
  padStartPx: number,
): number | null {
  if (maxScroll <= 0 || viewportWidth <= 0) return null
  const margin = Math.min(80, Math.round(viewportWidth * 0.2))
  if (needleX > scrollLeft + viewportWidth - margin) {
    return Math.min(maxScroll, Math.round(needleX - (viewportWidth - margin)))
  }
  if (needleX < scrollLeft + padStartPx) {
    return Math.max(0, Math.round(needleX - padStartPx))
  }
  return null
}
