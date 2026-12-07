// The Board's sections on screen: each box, crisp at one pixel, and its name above it at the size
// the name rule gives: one line cut with "…", or, picked, in full on up to 2 lines. A name is hidden
// only while a picked picture's name is drawn over it.
import { intersects } from '@dazbee/doc'
import type { Rect } from '@dazbee/schema'

import { type BoardSectionBox, nameScreenSize, SECTION_NAME_SIZE, sectionNameBox } from '../board-layout.ts'
import { hexColour } from '../board-text.ts'
import { type DrawKit, fillRound, screenRect, strokeRound } from './kit.ts'

const SECTION_RADIUS = 14
/** The narrowest a picked section's name wraps at, in screen pixels, so it shows in full on a section drawn small. */
const PICKED_NAME_MIN_WIDTH = 160

/** Draws each visible section's box on screen, in its colour faintly or else the surface colour. */
export function drawSections(kit: DrawKit, sections: readonly BoardSectionBox[]) {
  const { colours, camera, viewport, dark } = kit
  const screen = { x: -2, y: -2, width: viewport.width + 4, height: viewport.height + 4 }
  for (const sec of sections) {
    const rect = screenRect(camera, sec.rect)
    if (!intersects(rect, screen)) continue
    const colour = sec.section.colour
    if (colour) fillRound(kit, rect, SECTION_RADIUS, colours.board[colour], dark ? 0.55 : 0.45)
    else fillRound(kit, rect, SECTION_RADIUS, colours.surface, dark ? 0.48 : 0.55)
    strokeRound(kit, rect, SECTION_RADIUS, colours.line, 1)
  }
}

/**
 * Draws each section's name above it: the picked one in the accent colour on up to 2 lines. A name
 * `covered`, a picked picture's name on screen, overlaps is left out.
 */
export function drawSectionNames(
  kit: DrawKit,
  sections: readonly BoardSectionBox[],
  picked: ReadonlySet<string>,
  covered: Rect | null,
) {
  const { c, colours, camera, viewport, text } = kit
  const size = nameScreenSize(SECTION_NAME_SIZE, camera.zoom)
  const ink = hexColour(colours.text)
  const accent = hexColour(colours.accentText)
  const screen = { x: 0, y: 0, width: viewport.width, height: viewport.height }
  for (const sec of sections) {
    const box = sectionNameBox(sec.rect, camera)
    const isPicked = picked.has(sec.id)
    const maxWidth = isPicked ? Math.max(box.width, PICKED_NAME_MIN_WIDTH) : Math.max(1, box.width)
    const area = isPicked
      ? { x: box.x, y: box.y - box.height, width: maxWidth, height: box.height * 2 }
      : { x: box.x, y: box.y, width: maxWidth, height: box.height }
    if (!intersects(area, screen)) continue
    const name = text.name({
      text: sec.section.title,
      size,
      colour: isPicked ? accent : ink,
      weight: 600,
      width: maxWidth,
      lines: isPicked ? 2 : 1,
    })
    if (!name) continue
    // The name's last line sits on the box's foot, so a picked name's second line grows it upward.
    const top = box.y + box.height - name.laid.height * name.scale
    const drawn = { x: box.x, y: top, width: name.laid.width * name.scale, height: name.laid.height * name.scale }
    if (covered && intersects(drawn, covered)) continue
    c.save()
    c.translate(box.x, top)
    c.scale(name.scale, name.scale)
    text.draw(c, name.laid, 0, 0)
    c.restore()
  }
}
