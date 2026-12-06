// The Board's pictures: takes and reference pictures as rounded cards in world units, each clipped
// to its card, and a take with versions on a card behind it.
import type { Image as CkImage, Paint } from '@dazbee/canvaskit'
import type { Rect } from '@dazbee/schema'

import type { PageItems } from '../board-layout.ts'
import type { DrawKit } from './kit.ts'

const CARD_RADIUS = 10

/** Draws the page's takes and reference pictures, in world units: the canvas is already moved and scaled by the camera. */
export function drawPictures(
  kit: DrawKit,
  page: PageItems,
  image: (assetId: string) => CkImage | null,
  imagePaint: Paint,
) {
  for (const [, take] of page.takes) {
    const waiting = take.state === 'waiting' || take.state === 'running' || take.state === 'failed'
    drawCard(kit, take, take.assetId && !waiting ? image(take.assetId) : null, imagePaint, take.versions.length > 1)
  }
  for (const [, ref] of page.refs) drawCard(kit, ref, image(ref.assetId), imagePaint, false)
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
    c.save()
    c.clipRRect(cardRr, ck.ClipOp.Intersect, true)
    const src = ck.XYWHRect(0, 0, img.width(), img.height())
    const dst = ck.XYWHRect(rect.x, rect.y, rect.width, rect.height)
    c.drawImageRectOptions(img, src, dst, ck.FilterMode.Linear, ck.MipmapMode.Linear, imagePaint)
    c.restore()
  }

  stroke.setColor(colours.line)
  stroke.setStrokeWidth(1 / camera.zoom)
  c.drawRRect(cardRr, stroke)
}
