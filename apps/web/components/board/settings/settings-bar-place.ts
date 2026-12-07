// Where the settings bar sits on screen over the picked item.
import { type Camera, toScreen } from '@dazbee/editor/camera'
import type { Rect } from '@dazbee/schema'

/** The gap between the bar and its item, and the screen's edges, in screen pixels. */
const GAP = 12
/** The room the Board's top bar takes, which the bar never goes under. */
const TOP_ROOM = 76

/**
 * Where the bar sits on screen for `box`, a world rect: centred above it, `lift` screen pixels higher
 * for a name drawn over the item; below it when above would go under the top bar; kept on screen.
 * Null when the item is off screen, so the bar leaves with it.
 */
export function settingsBarPlace(
  box: Rect,
  camera: Camera,
  lift: number,
  bar: { width: number; height: number },
  screen: { width: number; height: number },
): { x: number; y: number } | null {
  const topLeft = toScreen(camera, { x: box.x, y: box.y })
  const width = box.width * camera.zoom
  const height = box.height * camera.zoom
  if (topLeft.x > screen.width || topLeft.y > screen.height || topLeft.x + width < 0 || topLeft.y + height < 0)
    return null
  const above = topLeft.y - lift - GAP - bar.height
  const below = topLeft.y + height + GAP
  const y = above >= TOP_ROOM ? above : Math.min(below, screen.height - GAP - bar.height)
  const centred = topLeft.x + width / 2 - bar.width / 2
  const x = Math.min(Math.max(GAP, centred), Math.max(GAP, screen.width - GAP - bar.width))
  return { x: Math.round(x), y: Math.round(Math.max(TOP_ROOM, y)) }
}
