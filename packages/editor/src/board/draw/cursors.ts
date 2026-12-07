// Other people's cursors on screen: an arrow in each person's colour at their pointer on this page,
// with their name on a pill of the same colour.
import type { CanvasKit, Path } from '@dazbee/canvaskit'
import type { RemoteBoardPresence } from '@dazbee/doc/board-sync'
import { type BoardPageId, PEOPLE_COLOURS } from '@dazbee/schema'

import type { DrawKit } from './kit.ts'

/** A name pill's height, its words' size and the room beside them, in screen pixels. */
const PILL_HEIGHT = 18
const PILL_TEXT = 11
const PILL_PAD = 8
const WHITE = '#FFFFFFFF'

/** Builds the static cursor arrow path with its tip at (0, 0). */
export function cursorArrowPath(ck: CanvasKit): Path {
  const builder = new ck.PathBuilder()
  try {
    builder.moveTo(0, 0).lineTo(3.5, 15.5).lineTo(7.5, 8.5).lineTo(15.5, 4).close()
    return builder.detachAndDelete()
  } catch (err) {
    builder.delete()
    throw err
  }
}

/** Draws the cursor of each other person whose pointer is on this page. */
export function drawCursors(kit: DrawKit, presences: readonly RemoteBoardPresence[], pageId: BoardPageId, arrow: Path) {
  const { ck, c, fill, stroke, camera, text } = kit
  for (const person of presences) {
    const pointer = person.presence.pointer
    if (!pointer || (person.presence.pageId && person.presence.pageId !== pageId)) continue
    const x = pointer[0] * camera.zoom + camera.x
    const y = pointer[1] * camera.zoom + camera.y
    const colour = ck.parseColorString(
      PEOPLE_COLOURS[Math.abs(person.colour) % PEOPLE_COLOURS.length] ?? PEOPLE_COLOURS[0],
    )
    c.save()
    c.translate(x, y)
    fill.setColor(colour)
    c.drawPath(arrow, fill)
    stroke.setColor(ck.WHITE)
    stroke.setStrokeWidth(1.5)
    c.drawPath(arrow, stroke)
    c.restore()

    const laid = text.layout({ text: person.name, size: PILL_TEXT, colour: WHITE, weight: 600 })
    if (!laid) continue
    const pill = ck.XYWHRect(x + 12, y + 14, laid.width + PILL_PAD * 2, PILL_HEIGHT)
    c.drawRRect(ck.RRectXY(pill, PILL_HEIGHT / 2, PILL_HEIGHT / 2), fill)
    text.draw(c, laid, x + 12 + PILL_PAD, y + 14 + (PILL_HEIGHT - laid.height) / 2)
  }
}
