// The Board's link cards in world units: a card with the page's picture across its top, its title in
// bold on up to two lines, and its site name under it, all scaling with the camera as one.
import type { Image as CkImage, Paint } from '@dazbee/canvaskit'
import type { BoardNote } from '@dazbee/schema'

import { hexColour, LINK_DEFAULT_WIDTH, LINK_SITE_SIZE, linkPictureHeight, noteInk, noteWords } from '../board-text.ts'
import type { DrawKit } from './kit.ts'

const CARD_RADIUS = 10

/** Draws one link card, in world units: the canvas is already moved and scaled by the camera. */
export function drawLink(kit: DrawKit, card: BoardNote, image: (assetId: string) => CkImage | null, imagePaint: Paint) {
  const { ck, c, fill, stroke, colours, camera, text } = kit
  const r = (CARD_RADIUS * card.width) / LINK_DEFAULT_WIDTH
  const box = ck.XYWHRect(card.x, card.y, card.width, card.height)
  const rr = ck.RRectXY(box, r, r)
  fill.setColor(colours.card)
  c.drawRRect(rr, fill)

  c.save()
  c.clipRRect(rr, ck.ClipOp.Intersect, true)
  const pictureHeight = linkPictureHeight(card)
  const img = card.assetId ? image(card.assetId) : null
  if (img) {
    // The picture covers its band, cut to its shape from the middle.
    const scale = Math.max(card.width / img.width(), pictureHeight / img.height())
    const dx = card.x + (card.width - img.width() * scale) / 2
    const dy = card.y + (pictureHeight - img.height() * scale) / 2
    const shader = img.makeShaderOptions(
      ck.TileMode.Clamp,
      ck.TileMode.Clamp,
      ck.FilterMode.Linear,
      ck.MipmapMode.Linear,
      [scale, 0, dx, 0, scale, dy, 0, 0, 1],
    )
    imagePaint.setShader(shader)
    c.drawRect(ck.XYWHRect(card.x, card.y, card.width, pictureHeight), imagePaint)
    imagePaint.setShader(null)
    shader.delete()
  } else if (pictureHeight > 0) {
    fill.setColor(colours.line)
    c.drawRect(ck.XYWHRect(card.x, card.y, card.width, pictureHeight), fill)
  }
  const { fontSize, padding } = noteInk(card)
  const title = text.layout(noteWords(card, hexColour(colours.text)))
  let y = card.y + pictureHeight + padding
  if (title) {
    text.draw(c, title, card.x + padding, y)
    y += title.height + padding / 2
  }
  const site = text.layout({
    text: card.site ?? '',
    size: fontSize * LINK_SITE_SIZE,
    colour: hexColour(colours.muted),
    width: Math.max(1, card.width - padding * 2),
    lines: 1,
  })
  if (site && card.site) text.draw(c, site, card.x + padding, y)
  c.restore()

  stroke.setColor(colours.line)
  stroke.setStrokeWidth(1 / camera.zoom)
  c.drawRRect(rr, stroke)
}
