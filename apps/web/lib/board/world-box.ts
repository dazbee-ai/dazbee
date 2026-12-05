// Where the Board's DOM overlay draws what belongs inside an item (a note's text, a take's badges and
// states): laid out at the item's own size in world units and scaled with the camera, so it grows and
// shrinks with the picture the canvas draws under it, as a whole.
import type { CSSProperties } from 'react'

import type { Camera } from '@dazbee/editor/camera'

interface WorldRect {
  x: number
  y: number
  width: number
  height: number
}

/** The style that puts a box of the rect's world size over the rect on screen, scaled by the camera's zoom. */
export function worldBoxStyle(camera: Camera, rect: WorldRect): CSSProperties {
  const x = rect.x * camera.zoom + camera.x
  const y = rect.y * camera.zoom + camera.y
  return {
    transform: `translate3d(${x}px, ${y}px, 0) scale(${camera.zoom})`,
    transformOrigin: '0 0',
    width: rect.width,
    height: rect.height,
  }
}

/** The narrowest an item may be drawn on screen, in CSS pixels, and still carry its name beside it. */
export const LABEL_MIN_WIDTH = 48

/** Whether an item of this world width is drawn wide enough on screen to carry its screen-size name. */
export function labelFits(camera: Camera, width: number): boolean {
  return width * camera.zoom >= LABEL_MIN_WIDTH
}

/** A note's text and inset at the size `DEFAULT_NOTE_SIZE` shows them, so its words keep their place as it grows. */
const NOTE_TEXT_AT_DEFAULT = 12.5
const NOTE_INSET_AT_DEFAULT = 12
const NOTE_DEFAULT_WIDTH = 220

/** A note's text size and inset in world units, in step with its width: a wider note has larger words, as on paper. */
export function noteInk(width: number): { fontSize: number; padding: number } {
  const scale = width / NOTE_DEFAULT_WIDTH
  return { fontSize: NOTE_TEXT_AT_DEFAULT * scale, padding: NOTE_INSET_AT_DEFAULT * scale }
}
