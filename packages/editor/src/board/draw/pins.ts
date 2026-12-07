// The Board's comment pins on screen: a round pin with its author's initials at the comment's place,
// kept on its item when it is on one, the accent colour while its thread is open, and its count of
// replies. Resolved threads stay off the canvas unless opened for inspection, and a pending comment
// shows an accent `+` pin at the clicked spot while being written.
import type { Point, Rect } from '@dazbee/schema'

import { commentPlace, type PageItems } from '../board-layout.ts'
import { hexColour } from '../board-text.ts'
import type { DrawKit } from './kit.ts'

/** A pin's radius, its ring's width and its initials' size, in screen pixels. */
const PIN = 14
const RING = 2
const INITIALS = 10
const COUNT = 7
const PIN_MARGIN = PIN + COUNT + 2

/** Draws visible open thread pins on the page, an inspected resolved pin if open, and the live pending pin. */
export function drawPins(
  kit: DrawKit,
  page: PageItems,
  worldBoxes: ReadonlyMap<string, Rect>,
  openCommentId: string | null,
  pendingCommentAt: Point | null = null,
) {
  const { c, fill, stroke, colours, camera, viewport, text } = kit
  if (page.comments.length > 0) {
    const replies = new Map<string, number>()
    for (const [, comment] of page.comments)
      if (comment.parentId) replies.set(comment.parentId, (replies.get(comment.parentId) ?? 0) + 1)
    for (const [id, comment] of page.comments) {
      if (comment.parentId || (comment.resolved && id !== openCommentId)) continue
      const at = commentPlace(comment, worldBoxes)
      const x = at.x * camera.zoom + camera.x
      const y = at.y * camera.zoom + camera.y
      if (x < -PIN_MARGIN || x > viewport.width + PIN_MARGIN || y < -PIN_MARGIN || y > viewport.height + PIN_MARGIN)
        continue
      const open = id === openCommentId
      const body = comment.resolved ? colours.surface : open ? colours.accent : colours.text
      const ink = comment.resolved ? colours.muted : open ? colours.onAccent : colours.bg
      fill.setColor(colours.bg)
      c.drawCircle(x, y, PIN, fill)
      fill.setColor(body)
      c.drawCircle(x, y, PIN - RING, fill)
      if (comment.resolved) {
        stroke.setColor(colours.line)
        stroke.setStrokeWidth(1.25)
        c.drawCircle(x, y, PIN - RING, stroke)
        drawTick(kit, x, y)
      } else {
        const laid = text.layout({
          text: initialsOf(comment.author),
          size: INITIALS,
          colour: hexColour(ink),
          weight: 600,
        })
        if (laid) text.draw(c, laid, x - laid.width / 2, y - laid.height / 2)
      }
      const count = replies.get(id) ?? 0
      if (count > 0 && !comment.resolved) drawCount(kit, x + PIN * 0.75, y - PIN * 0.75, count)
    }
  }

  if (pendingCommentAt) {
    const x = pendingCommentAt.x * camera.zoom + camera.x
    const y = pendingCommentAt.y * camera.zoom + camera.y
    if (x >= -PIN_MARGIN && x <= viewport.width + PIN_MARGIN && y >= -PIN_MARGIN && y <= viewport.height + PIN_MARGIN) {
      fill.setColor(colours.bg)
      c.drawCircle(x, y, PIN, fill)
      fill.setColor(colours.accent)
      c.drawCircle(x, y, PIN - RING, fill)
      drawPlus(kit, x, y)
    }
  }
}

function drawTick(kit: DrawKit, x: number, y: number) {
  const { c, stroke, colours } = kit
  stroke.setColor(colours.muted)
  stroke.setStrokeWidth(2)
  c.drawLine(x - 4, y, x - 1, y + 3, stroke)
  c.drawLine(x - 1, y + 3, x + 4, y - 3, stroke)
}

function drawPlus(kit: DrawKit, x: number, y: number) {
  const { c, stroke, colours } = kit
  stroke.setColor(colours.onAccent)
  stroke.setStrokeWidth(2)
  c.drawLine(x - 4, y, x + 4, y, stroke)
  c.drawLine(x, y - 4, x, y + 4, stroke)
}

/** Up to two initials of a name, as its people's avatars show it. */
function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => [...word][0]?.toUpperCase() ?? '')
      .join('') || '?'
  )
}

function drawCount(kit: DrawKit, x: number, y: number, count: number) {
  const { c, fill, colours, text } = kit
  fill.setColor(colours.accent)
  c.drawCircle(x, y, COUNT, fill)
  const laid = text.layout({ text: String(count), size: 9, colour: hexColour(colours.onAccent), weight: 600 })
  if (laid) text.draw(c, laid, x - laid.width / 2, y - laid.height / 2)
}
