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
