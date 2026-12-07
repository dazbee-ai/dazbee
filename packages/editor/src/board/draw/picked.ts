// The picked items on screen: each one's outline in the accent colour (rotated with the item),
// the one picked item's corner handles plus side width pills on text/note boxes, a picked picture's
// name above it, in full on up to 2 lines at the picked name's size, and the snap lines of a move or resize.
import type { Rect } from '@dazbee/schema'

import type { Box } from '../../layers/transform.ts'
import {
  boardItemBounds,
  boardItemBox,
  type BoardSectionBox,
  NAME_GAP,
  nameScreenSize,
  type PageItems,
  PICKED_NAME_SIZE,
} from '../board-layout.ts'
import type { SnapLine } from '../board-snap.ts'
import { hexColour } from '../board-text.ts'
import { type DrawKit, screenRect, strokeRound } from './kit.ts'

/** A handle's side, a side pill's dimensions, and outline width, in screen pixels. */
const HANDLE = 7
const PILL_W = 4
const PILL_H = 16
const OUTLINE = 1.5
/** The narrowest a picked name wraps at, in screen pixels, so it shows in full on a picture drawn small. */
const NAME_MIN_WIDTH = 160

/** A picked picture's name laid out, and where it is drawn on screen. */
export interface PickedName {
  name: NonNullable<ReturnType<DrawKit['text']['name']>>
  box: Rect
}

/** The name of the one picked item when it is a picture, laid out over it on screen; null otherwise. */
export function pickedName(kit: DrawKit, page: PageItems, picked: ReadonlySet<string>): PickedName | null {
  const [id] = picked
  const picture = picked.size === 1 && id !== undefined ? page.pictures.find(([pid]) => pid === id)?.[1] : undefined
  if (!picture) return null
  const { camera, colours, text } = kit
  const rect = screenRect(camera, boardItemBounds(picture))
  const name = text.name({
    text: picture.name,
    size: nameScreenSize(PICKED_NAME_SIZE, camera.zoom),
    colour: hexColour(colours.accentText),
    weight: 600,
    width: Math.max(rect.width, NAME_MIN_WIDTH),
    lines: 2,
  })
  if (!name) return null
  const height = name.laid.height * name.scale
  return { name, box: { x: rect.x, y: rect.y - NAME_GAP - height, width: name.laid.width * name.scale, height } }
}

/** Draws the outline of each picked item, the handles of the one picked item, and a picked picture's name. */
export function drawPicked(
  kit: DrawKit,
  page: PageItems,
  sections: readonly BoardSectionBox[],
  picked: ReadonlySet<string>,
  name: PickedName | null,
) {
  if (picked.size === 0) return
  const entries: { box: Box; sidePills: boolean; locked: boolean }[] = []
  for (const sec of sections)
    if (picked.has(sec.id))
      entries.push({ box: boardItemBox(sec.rect), sidePills: false, locked: Boolean(sec.section.locked) })
  for (const [id, picture] of page.pictures)
    if (picked.has(id)) entries.push({ box: boardItemBox(picture), sidePills: false, locked: Boolean(picture.locked) })
  for (const [id, note] of page.notes)
    if (picked.has(id))
      entries.push({
        box: boardItemBox(note),
        sidePills: note.kind !== 'swatch',
        locked: Boolean(note.locked),
      })

  const single = entries.length === 1
  for (const entry of entries) {
    const rect = screenRect(kit.camera, entry.box)
    const { c } = kit
    c.save()
    if (entry.box.rotation) c.rotate(entry.box.rotation, rect.x + rect.width / 2, rect.y + rect.height / 2)
    strokeRound(kit, rect, 2, kit.colours.accent, OUTLINE)
    if (single && !entry.locked) drawHandles(kit, rect, entry.sidePills)
    c.restore()
  }
  if (name) drawPickedName(kit, name)
}

function drawHandles(kit: DrawKit, rect: Rect, sidePills: boolean) {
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
  if (sidePills && rect.height >= 16) {
    const pillH = Math.min(PILL_H, Math.max(8, rect.height * 0.45))
    const midY = rect.y + rect.height / 2
    for (const x of [rect.x, rect.x + rect.width]) {
      const rr = ck.RRectXY(ck.XYWHRect(x - PILL_W / 2, midY - pillH / 2, PILL_W, pillH), PILL_W / 2, PILL_W / 2)
      c.drawRRect(rr, fill)
      c.drawRRect(rr, stroke)
    }
  }
}

function drawPickedName(kit: DrawKit, { name, box }: PickedName) {
  const { c, text } = kit
  c.save()
  c.translate(box.x, box.y)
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
