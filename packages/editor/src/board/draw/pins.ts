// The Board's comment pins on screen: a round pin with its author's initials at the comment's place,
// kept on its item when it is on one, a tick once resolved, the accent colour while its thread is
// open, and its count of replies.
import { commentPlace, connectableWorldBoxes, type PageItems } from '../board-layout.ts'
import { hexColour } from '../board-text.ts'
import type { DrawKit } from './kit.ts'

/** A pin's radius, its ring's width and its initials' size, in screen pixels. */
const PIN = 14
const RING = 2
const INITIALS = 10
const COUNT = 7

/** Draws a pin for each thread on the page, the open one in the accent colour. */
export function drawPins(kit: DrawKit, page: PageItems, openCommentId: string | null) {
  const { c, fill, colours, camera, text } = kit
  const replies = new Map<string, number>()
  for (const [, comment] of page.comments)
    if (comment.parentId) replies.set(comment.parentId, (replies.get(comment.parentId) ?? 0) + 1)
  const boxes = page.comments.length > 0 ? connectableWorldBoxes(page) : new Map()
  for (const [id, comment] of page.comments) {
    if (comment.parentId) continue
    const at = commentPlace(comment, boxes)
    const x = at.x * camera.zoom + camera.x
    const y = at.y * camera.zoom + camera.y
    const open = id === openCommentId
    const body = comment.resolved ? colours.surface : open ? colours.accent : colours.text
    const ink = comment.resolved ? colours.muted : open ? colours.onAccent : colours.bg
    fill.setColor(colours.bg)
    c.drawCircle(x, y, PIN, fill)
    fill.setColor(body)
    c.drawCircle(x, y, PIN - RING, fill)
    if (comment.resolved) drawTick(kit, x, y)
    else {
      const laid = text.layout({
        text: initialsOf(comment.author),
        size: INITIALS,
        colour: hexColour(ink),
        weight: 600,
      })
      if (laid) text.draw(c, laid, x - laid.width / 2, y - laid.height / 2)
    }
    const count = replies.get(id) ?? 0
    if (count > 0) drawCount(kit, x + PIN * 0.75, y - PIN * 0.75, count)
  }
}

function drawTick(kit: DrawKit, x: number, y: number) {
  const { c, stroke, colours } = kit
  stroke.setColor(colours.muted)
  stroke.setStrokeWidth(2)
  c.drawLine(x - 4, y, x - 1, y + 3, stroke)
  c.drawLine(x - 1, y + 3, x + 4, y - 3, stroke)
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
