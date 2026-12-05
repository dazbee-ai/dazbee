// Numbered brush/eraser mask state and PNG export for the Board Refine overlay (`mocks/05-refine`).
// Coordinates are stored normalized to `[0, 1]` relative to the image frame so strokes stay crisp
// at any viewport size and export cleanly at the take's native pixel dimensions.
export interface RefinePoint {
  x: number
  y: number
}

export interface RefineStroke {
  id: string
  mode: 'brush' | 'eraser'
  /** Stroke width as a fraction of the image's shortest side (e.g. 0.03, 0.055, 0.09). */
  radiusFraction: number
  points: RefinePoint[]
}

export interface MarkBadge {
  number: number
  x: number
  y: number
}

/** Counts brush marks (eraser strokes do not increment the numbered mark count). */
export function countBrushMarks(strokes: readonly RefineStroke[]): number {
  let n = 0
  for (const stroke of strokes) {
    if (stroke.mode === 'brush' && stroke.points.length > 0) n += 1
  }
  return n
}

/** Returns auto-numbered badge positions (1, 2, …) at the start point of each brush stroke. */
export function markBadgePositions(strokes: readonly RefineStroke[]): MarkBadge[] {
  const badges: MarkBadge[] = []
  let num = 0
  for (const stroke of strokes) {
    if (stroke.mode !== 'brush' || stroke.points.length === 0) continue
    const first = stroke.points[0]
    if (!first) continue
    num += 1
    badges.push({ number: num, x: first.x, y: first.y })
  }
  return badges
}

/** Draws `strokes` (brush translucent cobalt + destination-out eraser) onto a 2D canvas context. */
export function drawRefineMarks(
  ctx: CanvasRenderingContext2D,
  strokes: readonly RefineStroke[],
  width: number,
  height: number,
): void {
  ctx.clearRect(0, 0, width, height)
  const shortSide = Math.min(width, height)
  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = Math.max(4, stroke.radiusFraction * shortSide)
    if (stroke.mode === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out'
      ctx.strokeStyle = 'rgba(0,0,0,1)'
      ctx.fillStyle = 'rgba(0,0,0,1)'
    } else {
      ctx.globalCompositeOperation = 'source-over'
      ctx.strokeStyle = 'rgba(51, 85, 255, 0.52)'
      ctx.fillStyle = 'rgba(51, 85, 255, 0.52)'
    }
    const [first, ...rest] = stroke.points
    if (!first) {
      ctx.restore()
      continue
    }
    if (rest.length === 0) {
      ctx.beginPath()
      ctx.arc(first.x * width, first.y * height, ctx.lineWidth / 2, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.beginPath()
      ctx.moveTo(first.x * width, first.y * height)
      for (const pt of rest) ctx.lineTo(pt.x * width, pt.y * height)
      ctx.stroke()
    }
    ctx.restore()
  }
}

/** Renders the transparent mask PNG (including numbered cobalt badges for the AI editor) at `(width, height)`. */
export async function exportMarksPng(
  strokes: readonly RefineStroke[],
  width: number,
  height: number,
): Promise<Blob | null> {
  if (countBrushMarks(strokes) === 0) return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  drawRefineMarks(ctx, strokes, width, height)

  // Draw crisp numbered badges onto the exported mask so the AI can resolve "1: ... 2: ..."
  const badges = markBadgePositions(strokes)
  const badgeRadius = Math.max(14, Math.round(Math.min(width, height) * 0.022))
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 ${Math.round(badgeRadius * 1.15)}px sans-serif`
  for (const badge of badges) {
    const cx = badge.x * width
    const cy = badge.y * height
    ctx.beginPath()
    ctx.arc(cx, cy, badgeRadius, 0, Math.PI * 2)
    ctx.fillStyle = '#3355ff'
    ctx.fill()
    ctx.lineWidth = Math.max(2, Math.round(badgeRadius * 0.14))
    ctx.strokeStyle = '#ffffff'
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    ctx.fillText(String(badge.number), cx, cy + 1)
  }

  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'))
}
