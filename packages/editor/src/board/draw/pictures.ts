// The Board's pictures as rounded cards in world units, each filling its card, and an AI picture
// with versions on a card behind it.
import type { Image as CkImage, Paint } from '@dazbee/canvaskit'
import type { BoardPicture, Rect } from '@dazbee/schema'

import type { DrawKit } from './kit.ts'

const CARD_RADIUS = 10

/** Draws one picture, in world units: the canvas is already moved and scaled by the camera. */
export function drawPicture(
  kit: DrawKit,
  picture: BoardPicture,
  image: (assetId: string) => CkImage | null,
  imagePaint: Paint,
) {
  const state = picture.ai?.state ?? 'ready'
  const shows = picture.assetId && state === 'ready' ? image(picture.assetId) : null
  drawCard(kit, picture, shows, imagePaint, (picture.ai?.versions.length ?? 0) > 1)
}

function drawCard(kit: DrawKit, rect: Rect, img: CkImage | null, imagePaint: Paint, hasStack: boolean) {
  const { ck, c, fill, stroke, colours, camera } = kit
  const radius = CARD_RADIUS / Math.max(camera.zoom, 0.35)
  if (hasStack) {
    const offset = 6 / Math.max(camera.zoom, 0.4)
    const backRr = ck.RRectXY(
      ck.XYWHRect(rect.x + offset, rect.y - offset * 0.5, rect.width, rect.height),
      radius,
      radius,
    )
    fill.setColor(colours.card)
    c.drawRRect(backRr, fill)
    stroke.setColor(colours.line)
    stroke.setStrokeWidth(1 / camera.zoom)
    c.drawRRect(backRr, stroke)
  }

  const cardRr = ck.RRectXY(ck.XYWHRect(rect.x, rect.y, rect.width, rect.height), radius, radius)
  fill.setColor(colours.card)
  c.drawRRect(cardRr, fill)

  if (img) {
    // The picture fills its rounded card as the card's paint, stretched to it, so no clip is needed.
    const sx = rect.width / img.width()
    const sy = rect.height / img.height()
    const shader = img.makeShaderOptions(
      ck.TileMode.Clamp,
      ck.TileMode.Clamp,
      ck.FilterMode.Linear,
      ck.MipmapMode.Linear,
      [sx, 0, rect.x, 0, sy, rect.y, 0, 0, 1],
    )
    try {
      imagePaint.setShader(shader)
      c.drawRRect(cardRr, imagePaint)
    } finally {
      imagePaint.setShader(null)
      shader.delete()
    }
  }

  stroke.setColor(colours.line)
  stroke.setStrokeWidth(1 / camera.zoom)
  c.drawRRect(cardRr, stroke)
}
