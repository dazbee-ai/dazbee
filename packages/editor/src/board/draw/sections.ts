// The Board's sections on screen: each box, crisp at one pixel, and its name above it at the size
// the name rule gives: one line cut with "…", or, picked, in full on up to 2 lines. A name is hidden
// only while a picked picture's name is drawn over it.
import { intersects } from '@dazbee/doc'
import type { Rect } from '@dazbee/schema'

import { type BoardSectionBox, nameScreenSize, SECTION_NAME_SIZE, sectionNameBox } from '../board-layout.ts'
import { easeInOutCubic, easeOutCubic } from '../board-motion.ts'
import { hexColour } from '../board-text.ts'
import { type DrawKit, fillRound, screenRect, strokeRound } from './kit.ts'

const SECTION_RADIUS = 14
/** Minimum visual screen padding (px) around a section so cards at low zoom never touch its rounded corners. */
const MIN_SCREEN_PAD = 10
/** The narrowest a picked section's name wraps at, in screen pixels, so it shows in full on a section drawn small. */
const PICKED_NAME_MIN_WIDTH = 160

/** Visually expands a section's screen box slightly at very low zoom so cards never poke through rounded corners. */
function visualSectionRect(rect: Rect, zoom: number): { rect: Rect; radius: number } {
  const outset = Math.max(0, MIN_SCREEN_PAD - 32 * zoom)
  const radius = Math.min(SECTION_RADIUS, Math.max(6, 56 * zoom))
  return {
    rect:
      outset > 0
        ? { x: rect.x - outset, y: rect.y - outset, width: rect.width + outset * 2, height: rect.height + outset * 2 }
        : rect,
    radius,
  }
}

/** Draws each visible section's box on screen, with outline draw-in, hover highlight/dim, and done pulse (#493). */
export function drawSections(kit: DrawKit, sections: readonly BoardSectionBox[]) {
  const { ck, c, stroke, colours, camera, viewport, dark, motion } = kit
  const screen = { x: -2, y: -2, width: viewport.width + 4, height: viewport.height + 4 }
  for (const sec of sections) {
    const { rect, radius } = visualSectionRect(screenRect(camera, sec.rect), camera.zoom)
    if (!intersects(rect, screen)) continue
    const dim = motion?.dimOf(sec.id) ?? 1
    const po = motion?.sectionOutlineProgress(sec.id) ?? 1
    const reduced = motion?.reducedMotion ?? false
    const fillFade = reduced ? po : easeOutCubic(po)

    const colour = sec.section.colour
    if (colour) fillRound(kit, rect, radius, colours.board[colour], (dark ? 0.55 : 0.45) * dim * fillFade)
    else fillRound(kit, rect, radius, colours.surface, (dark ? 0.48 : 0.55) * dim * fillFade)

    const highlighted = Boolean(motion && motion.highlightId === sec.id && motion.highlightAmount > 0.01)
    const borderColour = highlighted ? colours.accent : colours.line
    const borderWidth = highlighted ? 2 : 1
    const borderAlpha = highlighted
      ? (0.4 + 0.6 * (motion?.highlightAmount ?? 1)) * (reduced ? po : 1)
      : dim * (reduced ? po : 1)

    if (!reduced && po < 1) {
      const perimeter = 2 * (rect.width + rect.height)
      const dash = ck.PathEffect.MakeDash([Math.max(1, perimeter * easeInOutCubic(po)), perimeter + 20], 0)
      try {
        stroke.setPathEffect(dash)
        strokeRound(kit, rect, radius, borderColour, borderWidth, borderAlpha)
      } finally {
        stroke.setPathEffect(null)
        dash.delete()
      }
    } else {
      strokeRound(kit, rect, radius, borderColour, borderWidth, borderAlpha)
    }

    // Done pulse ring expanding outward when all takes in this section settle (700ms easeOut).
    const pulse = motion?.sectionDonePulse(sec.id) ?? null
    if (pulse !== null && !reduced) {
      const grow = 10 * easeOutCubic(pulse)
      const pulseRect: Rect = {
        x: rect.x - grow,
        y: rect.y - grow,
        width: rect.width + grow * 2,
        height: rect.height + grow * 2,
      }
      strokeRound(kit, pulseRect, radius + grow, colours.accent, 2, dim * (1 - pulse) * 0.8)
    }
    void c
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
  const { c, colours, camera, viewport, text, motion } = kit
  const size = nameScreenSize(SECTION_NAME_SIZE, camera.zoom)
  const ink = hexColour(colours.text)
  const accent = hexColour(colours.accentText)
  const screen = { x: 0, y: 0, width: viewport.width, height: viewport.height }
  for (const sec of sections) {
    const rawBox = sectionNameBox(sec.rect, camera)
    const outset = Math.max(0, MIN_SCREEN_PAD - 32 * camera.zoom)
    const box = outset > 0 ? { ...rawBox, x: rawBox.x - outset, y: rawBox.y - outset } : rawBox
    const isPicked = picked.has(sec.id)
    const isHighlighted = Boolean(motion && motion.highlightId === sec.id && motion.highlightAmount > 0.01)
    const alpha = (motion?.dimOf(sec.id) ?? 1) * (motion?.sectionOutlineProgress(sec.id) ?? 1)
    if (alpha <= 0.01) continue
    const maxWidth = isPicked ? Math.max(box.width, PICKED_NAME_MIN_WIDTH) : Math.max(1, box.width)
    const area = isPicked
      ? { x: box.x, y: box.y - box.height, width: maxWidth, height: box.height * 2 }
      : { x: box.x, y: box.y, width: maxWidth, height: box.height }
    if (!intersects(area, screen)) continue
    const name = text.name({
      text: sec.section.title,
      size,
      colour: withHexAlpha(isPicked || isHighlighted ? accent : ink, alpha),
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

function withHexAlpha(hex: string, alpha: number): string {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
  const base = hex.length === 9 ? hex.slice(0, 7) : hex
  return `${base}${a.toString(16).padStart(2, '0').toUpperCase()}`
}
