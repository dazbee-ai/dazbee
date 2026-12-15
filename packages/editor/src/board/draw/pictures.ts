// The Board's pictures as rounded cards in world units, each filling its card, with staggered
// waiting shimmer placeholders, 420ms blur-up + scale-up landing, and hover section dimming (#493).
import type { Image as CkImage, Paint } from '@dazbee/canvaskit'
import type { BoardPicture, Rect } from '@dazbee/schema'

import { easeOutCubic } from '../board-motion.ts'
import type { DrawKit } from './kit.ts'

const CARD_RADIUS = 10

/** Draws one picture, in world units: the canvas is already moved and scaled by the camera. */
export function drawPicture(
  kit: DrawKit,
  id: string,
  picture: BoardPicture,
  image: (assetId: string) => CkImage | null,
  imagePaint: Paint,
  liveFailed = false,
) {
  const { motion } = kit
  const entrance = motion?.takeEntranceAlpha(id) ?? 1
  if (entrance <= 0.01) return
  const dim = motion?.dimOf(picture.sectionId) ?? 1
  const state = liveFailed && !picture.assetId ? 'failed' : (picture.ai?.state ?? 'ready')
  const shows = picture.assetId && state === 'ready' ? image(picture.assetId) : null
  const landProgress = motion?.takeLandProgress(id) ?? 1
  const waiting = state === 'waiting' || state === 'running'
  drawCard(kit, picture, shows, imagePaint, {
    hasStack: (picture.ai?.versions.length ?? 0) > 1,
    alpha: dim * entrance,
    waiting,
    slotIndex: motion?.takeSlotIndex(id) ?? 0,
    landProgress,
  })
}

function drawCard(
  kit: DrawKit,
  rect: Rect,
  img: CkImage | null,
  imagePaint: Paint,
  opts: {
    hasStack: boolean
    alpha: number
    waiting: boolean
    slotIndex: number
    landProgress: number
  },
) {
  const { ck, c, fill, stroke, colours, camera, motion } = kit
  const { hasStack, alpha, waiting, slotIndex, landProgress } = opts
  const reduced = motion?.reducedMotion ?? false
  const radius = CARD_RADIUS / Math.max(camera.zoom, 0.35)
  if (hasStack) {
    const offset = 6 / Math.max(camera.zoom, 0.4)
    const backRr = ck.RRectXY(
      ck.XYWHRect(rect.x + offset, rect.y - offset * 0.5, rect.width, rect.height),
      radius,
      radius,
    )
    fill.setColor(colours.card)
    fill.setAlphaf((colours.card[3] ?? 1) * alpha)
    c.drawRRect(backRr, fill)
    fill.setAlphaf(1)
    stroke.setColor(colours.line)
    stroke.setAlphaf((colours.line[3] ?? 1) * alpha)
    stroke.setStrokeWidth(1 / camera.zoom)
    c.drawRRect(backRr, stroke)
    stroke.setAlphaf(1)
  }

  const cardRr = ck.RRectXY(ck.XYWHRect(rect.x, rect.y, rect.width, rect.height), radius, radius)
  fill.setColor(colours.card)
  fill.setAlphaf((colours.card[3] ?? 1) * alpha)
  c.drawRRect(cardRr, fill)
  fill.setAlphaf(1)

  // Subtle ambient diagonal sheen while waiting (refined 0.06 soft sheen; off under reduced motion).
  if ((waiting || (img && landProgress < 1)) && !reduced && motion) {
    const shimmerAlpha = waiting ? alpha : alpha * (1 - landProgress * 0.6)
    const span = rect.width + rect.height
    const phase = ((motion.now / 1800 + slotIndex * 0.14) % 1) * (span * 1.8) - span * 0.4
    const band = Math.max(160, rect.width * 0.5)
    const sheenPeak = kit.dark ? 0.065 : 0.09
    const tint = kit.dark ? [1, 1, 1] : [0.2, 0.33, 1]
    const clear = Float32Array.of(tint[0] ?? 1, tint[1] ?? 1, tint[2] ?? 1, 0)
    const glow = Float32Array.of(tint[0] ?? 1, tint[1] ?? 1, tint[2] ?? 1, sheenPeak * shimmerAlpha)
    const shimmer = ck.Shader.MakeLinearGradient(
      [rect.x + phase - band, rect.y],
      [rect.x + phase + band, rect.y + rect.height * 0.35],
      [clear, glow, clear],
      [0, 0.5, 1],
      ck.TileMode.Clamp,
    )
    try {
      fill.setShader(shimmer)
      c.drawRRect(cardRr, fill)
    } finally {
      fill.setShader(null)
      shimmer.delete()
    }
  }

  if (img) {
    const landing = landProgress < 1
    const eased = landing ? easeOutCubic(landProgress) : 1
    const scale = landing && !reduced ? 0.97 + 0.03 * eased : 1
    const drawW = rect.width * scale
    const drawH = rect.height * scale
    const drawX = rect.x + (rect.width - drawW) / 2
    const drawY = rect.y + (rect.height - drawH) / 2
    const imgAlpha = landing ? alpha * (reduced ? landProgress : Math.min(1, landProgress * 1.8)) : alpha
    const sigma = landing && !reduced ? (1 - eased) * 16 : 0
    const sx = drawW / img.width()
    const sy = drawH / img.height()
    const shader = img.makeShaderOptions(
      ck.TileMode.Clamp,
      ck.TileMode.Clamp,
      ck.FilterMode.Linear,
      ck.MipmapMode.Linear,
      [sx, 0, drawX, 0, sy, drawY, 0, 0, 1],
    )
    const blur = sigma > 0.3 ? ck.ImageFilter.MakeBlur(sigma, sigma, ck.TileMode.Clamp, null) : null
    try {
      imagePaint.setShader(shader)
      imagePaint.setAlphaf(imgAlpha)
      if (blur) imagePaint.setImageFilter(blur)
      c.drawRRect(cardRr, imagePaint)
    } finally {
      imagePaint.setShader(null)
      imagePaint.setAlphaf(1)
      if (blur) {
        imagePaint.setImageFilter(null)
        blur.delete()
      }
      shader.delete()
    }
  }

  stroke.setColor(colours.line)
  stroke.setAlphaf((colours.line[3] ?? 1) * alpha)
  stroke.setStrokeWidth(1 / camera.zoom)
  c.drawRRect(cardRr, stroke)
  stroke.setAlphaf(1)

  // Brief accent glow border as a newly landed take settles (prototype: (1 - lp) * 0.5).
  if (img && landProgress < 1 && !reduced) {
    stroke.setColor(colours.accent)
    stroke.setAlphaf((colours.accent[3] ?? 1) * alpha * (1 - landProgress) * 0.55)
    stroke.setStrokeWidth(2 / camera.zoom)
    c.drawRRect(cardRr, stroke)
    stroke.setAlphaf(1)
  }
}
