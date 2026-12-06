// The picked items on screen: each one's outline in the accent colour, the one picked item's corner
// handles, a picked picture's name above it, in full on up to 2 lines at the picked name's size, and
// the snap lines of a move or resize.
import type { Rect } from '@dazbee/schema'

import { type BoardSectionBox, NAME_GAP, nameScreenSize, type PageItems, PICKED_NAME_SIZE } from '../board-layout.ts'
import type { SnapLine } from '../board-snap.ts'
import { hexColour } from '../board-text.ts'
import { type DrawKit, screenRect, strokeRound } from './kit.ts'

/** A handle's side and its outline's width, in screen pixels. */
const HANDLE = 7
const OUTLINE = 1.5
/** The narrowest a picked name wraps at, in screen pixels, so it shows in full on a picture drawn small. */
const NAME_MIN_WIDTH = 160

/** Draws the outline of each picked item, the handles of the one picked item, and a picked picture's name. */
export function drawPicked(
  kit: DrawKit,
  page: PageItems,
  sections: readonly BoardSectionBox[],
  picked: ReadonlySet<string>,
) {
  if (picked.size === 0) return
  const boxes: Rect[] = []
  let named: { rect: Rect; name: string } | null = null
  for (const sec of sections) if (picked.has(sec.id)) boxes.push(sec.rect)
  for (const [id, picture] of page.pictures) {
    if (!picked.has(id)) continue
    boxes.push(picture)
    named = { rect: picture, name: picture.name }
  }
  for (const [id, note] of page.notes) if (picked.has(id)) boxes.push(note)

  const screens = boxes.map((rect) => screenRect(kit.camera, rect))
  for (const rect of screens) strokeRound(kit, rect, 2, kit.colours.accent, OUTLINE)
  const [only] = screens
  if (screens.length === 1 && only) drawHandles(kit, only)
  if (named && boxes.length === 1) drawPickedName(kit, screenRect(kit.camera, named.rect), named.name)
}

function drawHandles(kit: DrawKit, rect: Rect) {
  const { ck, c, fill, stroke, colours } = kit
  fill.setColor(colours.bg)
  stroke.setColor(colours.accent)
  stroke.setStrokeWidth(OUTLINE)
  for (const x of [rect.x, rect.x + rect.width])
    for (const y of [rect.y, rect.y + rect.height]) {
      const handle = ck.XYWHRect(x - HANDLE / 2, y - HANDLE / 2, HANDLE, HANDLE)
      c.drawRect(handle, fill)
      c.drawRect(handle, stroke)
    }
}

function drawPickedName(kit: DrawKit, rect: Rect, title: string) {
  const { c, camera, colours, text } = kit
  const name = text.name({
    text: title,
    size: nameScreenSize(PICKED_NAME_SIZE, camera.zoom),
    colour: hexColour(colours.accentText),
    weight: 600,
    width: Math.max(rect.width, NAME_MIN_WIDTH),
    lines: 2,
  })
  if (!name) return
  c.save()
  c.translate(rect.x, rect.y - NAME_GAP - name.laid.height * name.scale)
  c.scale(name.scale, name.scale)
  text.draw(c, name.laid, 0, 0)
  c.restore()
}

/** Draws the lines a move or resize snapped to, thin in the accent colour, across the boxes that met them. */
export function drawSnapLines(kit: DrawKit, lines: readonly SnapLine[]) {
  if (lines.length === 0) return
  const { c, camera, stroke, colours } = kit
  stroke.setColor(colours.accent)
  stroke.setStrokeWidth(1)
  for (const line of lines) {
    const along = (v: number) => (line.axis === 'x' ? v * camera.zoom + camera.y : v * camera.zoom + camera.x)
    const at = line.axis === 'x' ? line.at * camera.zoom + camera.x : line.at * camera.zoom + camera.y
    const from = along(line.from)
    const to = along(line.to)
    if (line.axis === 'x') c.drawLine(at, from, at, to, stroke)
    else c.drawLine(from, at, to, at, stroke)
  }
}
