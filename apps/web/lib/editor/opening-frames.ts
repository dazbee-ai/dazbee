// The frames a design showed when it was last open on this device, kept so the design draws them as grey stand-ins,
// with their names and sizes, while it opens again; and where each stand-in goes in the room they share.
import { fit, type Insets, toScreen, type Viewport } from '@dazbee/editor/camera'
import type { Design } from '@dazbee/schema'

/** A frame as its stand-in draws it: its name and size, and where it sits on its page. */
export interface OpeningFrame {
  name: string
  width: number
  height: number
  x: number
  y: number
}

/** A stand-in's place in the room the stand-ins share, each edge as a share of the room, from 0 to 1. */
export interface PlacedFrame extends OpeningFrame {
  left: number
  top: number
  across: number
  down: number
}

/** The most frames kept for a design. */
const MOST = 12
/** What a design that was never open here opens as: one empty 1080 × 1080 frame, with no name shown. */
const FIRST_OPEN: readonly OpeningFrame[] = [{ name: '', width: 1080, height: 1080, x: 0, y: 0 }]

const keyOf = (designId: string) => `dazbee.opening-frames.${designId}`

/** The frames of page `pageId` of `design`, in their order, MOST at the most. */
export function framesOfPage(design: Pick<Design, 'frames'>, pageId: string): OpeningFrame[] {
  return Object.values(design.frames)
    .filter((frame) => frame.pageId === pageId)
    .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
    .slice(0, MOST)
    .map(({ name, width, height, x, y }) => ({ name, width, height, x, y }))
}

/** Keeps `frames` as what design `designId` shows as it opens next on this device; nothing where the storage refuses. */
export function keepOpeningFrames(designId: string, frames: readonly OpeningFrame[], storage: Storage) {
  try {
    storage.setItem(keyOf(designId), JSON.stringify(frames.slice(0, MOST)))
  } catch {
    // Full or turned off: the next opening draws one stand-in frame.
  }
}

/** The frames design `designId` showed when it was last open on this device, or one plain frame for a first open. */
export function openingFrames(designId: string, storage: Storage | null): readonly OpeningFrame[] {
  try {
    const kept: unknown = JSON.parse(storage?.getItem(keyOf(designId)) ?? 'null')
    if (!Array.isArray(kept)) return FIRST_OPEN
    const frames = kept.filter(isOpeningFrame).slice(0, MOST)
    return frames.length > 0 ? frames : FIRST_OPEN
  } catch {
    return FIRST_OPEN
  }
}

/**
 * Where each of `frames` goes in a room as wide as their bounds over as tall (`ratio`), as shares of it: their places
 * on the page kept, fitted together to the room.
 */
export function placeFrames(frames: readonly OpeningFrame[]): { ratio: number; placed: PlacedFrame[] } {
  if (frames.length === 0) return { ratio: 1, placed: [] }
  const left = Math.min(...frames.map((f) => f.x))
  const top = Math.min(...frames.map((f) => f.y))
  const width = Math.max(1, Math.max(...frames.map((f) => f.x + f.width)) - left)
  const height = Math.max(1, Math.max(...frames.map((f) => f.y + f.height)) - top)
  return {
    ratio: width / height,
    placed: frames.map((f) => ({
      ...f,
      left: (f.x - left) / width,
      top: (f.y - top) / height,
      across: f.width / width,
      down: f.height / height,
    })),
  }
}

/** A stand-in's place on the stage, in screen pixels from the stage's top-left corner. */
export interface StageFrame extends OpeningFrame {
  left: number
  top: number
  across: number
  down: number
}

/**
 * Where each of `frames` shows on a stage of `size` with `insets` covered, in pixels: where the editor's first fit puts
 * them, so the stand-ins hand over to the drawn frames in place.
 */
export function fitFrames(frames: readonly OpeningFrame[], size: Viewport, insets: Insets): StageFrame[] {
  if (frames.length === 0) return []
  const left = Math.min(...frames.map((f) => f.x))
  const top = Math.min(...frames.map((f) => f.y))
  const right = Math.max(...frames.map((f) => f.x + f.width))
  const bottom = Math.max(...frames.map((f) => f.y + f.height))
  const camera = fit({ x: left, y: top, width: right - left, height: bottom - top }, size, undefined, insets)
  return frames.map((f) => {
    const corner = toScreen(camera, f)
    return { ...f, left: corner.x, top: corner.y, across: f.width * camera.zoom, down: f.height * camera.zoom }
  })
}

function isOpeningFrame(value: unknown): value is OpeningFrame {
  if (typeof value !== 'object' || value === null) return false
  const { name, width, height, x, y } = value as Record<string, unknown>
  const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n)
  return (
    typeof name === 'string' &&
    finite(x) &&
    finite(y) &&
    finite(width) &&
    finite(height) &&
    Number(width) > 0 &&
    Number(height) > 0
  )
}
