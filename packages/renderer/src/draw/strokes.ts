import type { Canvas, CanvasKit, Paint as CkPaint, Path } from '@dazbee/canvaskit'
import type { Flips } from '@dazbee/doc'
import type { BooleanProps, GraphicProps, Rect, Shape, Stroke } from '@dazbee/schema'

import type { Resources } from '../resources.ts'
import { fillPath, paintFor } from './paint.ts'
import { EVERYWHERE, markVolatile } from './paths.ts'

/** Normalized stroke trim interval `[start, end]` in `[0, 1]` for stroke draw/erase animations. */
export interface StrokeTrim {
  start: number
  end: number
}

/** Optional per-layer slot for reusing the outside-stroke clip path across repeated content passes. */
export interface OutsideClipCache {
  path: Path | null
}

type LineShape = Extract<Shape, { kind: 'line' }>

/** How long a line's end is, in widths of the stroke it ends. */
const END_SIZE = 3

/** Fills and strokes an outline; a line's strokes are always centred, and draw its ends. */
export function drawShape(
  ck: CanvasKit,
  canvas: Canvas,
  path: Path,
  props: GraphicProps | BooleanProps,
  resources: Resources,
  line: LineShape | null,
  strokeTrim?: StrokeTrim,
  outsideCache?: OutsideClipCache,
) {
  if (!line) for (const fill of props.fills) fillPath(ck, canvas, path, fill, props, resources)
  strokePath(ck, canvas, path, props, resources, line, strokeTrim, outsideCache)
}

/**
 * A shape's or a box's strokes along `path`, inside, centred on or outside it; a line's along it,
 * with its ends. An outside stroke is clipped to everywhere but the outline, worked out as one path
 * with the outline's own fill rule kept, which an SVG can hold where it can't hold a difference.
 */
export function strokePath(
  ck: CanvasKit,
  canvas: Canvas,
  path: Path,
  props: Rect & Flips & { strokes: readonly Stroke[] },
  resources: Resources,
  line: LineShape | null,
  strokeTrim?: StrokeTrim,
  outsideCache?: OutsideClipCache,
) {
  const isTrimmed = strokeTrim !== undefined && (strokeTrim.start > 1e-4 || strokeTrim.end < 1 - 1e-4)
  if (isTrimmed && strokeTrim.end - strokeTrim.start <= 1e-4) return
  let trimmedPath: Path | null = null
  if (isTrimmed && !line) {
    trimmedPath = path.makeTrimmed(strokeTrim.start, strokeTrim.end, false)
    if (!trimmedPath) return
    markVolatile(trimmedPath)
  }
  const activePath = trimmedPath ?? path
  let ownedOutside: Path | null = null
  try {
    for (const stroke of props.strokes) {
      const paint = paintFor(ck, stroke.paint, props, resources)
      if (!paint) continue
      try {
        paint.setStyle(ck.PaintStyle.Stroke)
        paint.setStrokeCap(
          { butt: ck.StrokeCap.Butt, round: ck.StrokeCap.Round, square: ck.StrokeCap.Square }[stroke.cap],
        )
        paint.setStrokeJoin(
          { miter: ck.StrokeJoin.Miter, round: ck.StrokeJoin.Round, bevel: ck.StrokeJoin.Bevel }[stroke.join],
        )
        paint.setStrokeMiter(stroke.miterLimit)
        if (stroke.dashes.length > 0) {
          // Skia needs dash and gap pairs; an odd list repeats, as in SVG.
          const dash = ck.PathEffect.MakeDash(
            stroke.dashes.length % 2 === 0 ? [...stroke.dashes] : [...stroke.dashes, ...stroke.dashes],
            stroke.dashOffset,
          )
          try {
            paint.setPathEffect(dash)
          } finally {
            dash.delete()
          }
        }
        canvas.save()
        try {
          if (line) {
            paint.setStrokeWidth(stroke.width)
            drawLine(ck, canvas, props, line, stroke, paint, strokeTrim)
            continue
          }
          if (stroke.align === 'center') {
            paint.setStrokeWidth(stroke.width)
          } else {
            // Half of a doubled stroke falls on each side of the outline; the clip keeps the wanted half.
            paint.setStrokeWidth(stroke.width * 2)
            if (stroke.align === 'inside') canvas.clipPath(path, ck.ClipOp.Intersect, true)
            else {
              let outside: Path | null = outsideCache ? outsideCache.path : ownedOutside
              if (!outside) {
                const everywhere = new ck.PathBuilder().addRect(EVERYWHERE).detachAndDelete()
                try {
                  outside = ck.Path.MakeFromOp(everywhere, path, ck.PathOp.Difference)
                } finally {
                  everywhere.delete()
                }
                if (outsideCache) outsideCache.path = outside
                else ownedOutside = outside
              }
              if (outside) canvas.clipPath(outside, ck.ClipOp.Intersect, true)
            }
          }
          canvas.drawPath(activePath, paint)
        } finally {
          canvas.restore()
        }
      } finally {
        paint.delete()
      }
    }
  } finally {
    ownedOutside?.delete()
    trimmedPath?.delete()
  }
}

/**
 * How far strokes reach past the outline: a mitred corner up to the miter limit × half the
 * width, a square cap √2 × half; a line's ends reach END_SIZE widths.
 */
export function strokeReach(strokes: readonly Stroke[], line: boolean) {
  return Math.max(
    0,
    ...strokes.map((s) => {
      if (line) return s.width * END_SIZE
      const half = s.align === 'inside' ? 0 : s.align === 'center' ? s.width / 2 : s.width
      return half * (s.join === 'miter' ? Math.max(s.miterLimit, Math.SQRT2) : Math.SQRT2)
    }),
  )
}

/**
 * A line with one stroke, and its ends: an arrow is two strokes back from the tip, a triangle
 * and a circle are filled, END_SIZE widths long. The line stops short under a triangle, so its
 * point stays sharp. It runs from its start edge to its end edge, the right one first when flipped
 * across its vertical centre line; across its horizontal one it is the same line.
 */
function drawLine(
  ck: CanvasKit,
  canvas: Canvas,
  box: Rect & Flips,
  line: LineShape,
  stroke: Stroke,
  paint: CkPaint,
  strokeTrim?: StrokeTrim,
) {
  const w = stroke.width
  const size = w * END_SIZE
  const y = box.y + box.height / 2
  const ahead = box.flipX ? -1 : 1
  const fullStart = box.flipX ? box.x + box.width : box.x
  const fullEnd = box.flipX ? box.x : box.x + box.width
  const trimStart = strokeTrim?.start ?? 0
  const trimEnd = strokeTrim?.end ?? 1
  const span = fullEnd - fullStart
  const start = fullStart + span * trimStart
  const end = fullStart + span * trimEnd
  const showStartEnd = trimStart <= 0.01
  const showFinishEnd = trimEnd >= 0.99
  const from = start + ahead * (showStartEnd && line.start === 'triangle' ? size / 2 : 0)
  const to = end - ahead * (showFinishEnd && line.end === 'triangle' ? size / 2 : 0)
  if ((to - from) * ahead > 0) canvas.drawLine(from, y, to, y, paint)
  // Ends are solid, whatever the dashes.
  paint.setPathEffect(null)
  for (const [kind, tip, back, show] of [
    [line.start, start, ahead, showStartEnd],
    [line.end, end, -ahead, showFinishEnd],
  ] as const) {
    if (kind === 'none' || !show) continue
    const base = tip + back * size
    if (kind === 'arrow') {
      const shaft = new ck.PathBuilder()
        .moveTo(base, y - size / 2)
        .lineTo(tip, y)
        .lineTo(base, y + size / 2)
        .detachAndDelete()
      try {
        canvas.drawPath(shaft, paint)
      } finally {
        shaft.delete()
      }
      continue
    }
    const fill = paint.copy()
    try {
      fill.setStyle(ck.PaintStyle.Fill)
      if (kind === 'circle') canvas.drawCircle(tip, y, size / 2, fill)
      else {
        const head = new ck.PathBuilder()
          .addPolygon([tip, y, base, y - size / 2, base, y + size / 2], true)
          .detachAndDelete()
        try {
          canvas.drawPath(head, fill)
        } finally {
          head.delete()
        }
      }
    } finally {
      fill.delete()
    }
  }
}
