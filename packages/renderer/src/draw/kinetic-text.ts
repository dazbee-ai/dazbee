// Opacity-batched RSXform kinetic typography renderer over cached PlacedRun[] (ADR-0021, ADR-0027).
import type { Canvas, CanvasKit, Paint, Path, PathBuilder, TextBlob } from '@dazbee/canvaskit'
import {
  type GradientPaint,
  type Paint as SchemaPaint,
  type Rect,
  shownGradient,
  shownImage,
  type TextImagePaint,
  type TextProps,
} from '@dazbee/schema'

import type { GlyphPose, LayerPose } from '../animation/pose.ts'
import { unitIndexForOffset } from '../animation/stagger.ts'
import { color } from '../color.ts'
import { imageSizeOf, type Resources } from '../resources.ts'
import type { SceneLayer } from '../scene.ts'
import { laidOut } from '../text/cache.ts'
import { EXTRUSION_SHADE, shadedColour } from '../text/extrusion.ts'
import { placedBounds, type PlacedLine, placedPoint, type PlacedRun } from '../text/placed.ts'
import { drawsLines, gradientKey, imageKey, linesColour, passPaint, type TextPass } from '../text/text-paint.ts'
import { flipMatrix } from './flip.ts'
import { fillPath, imagePlacement, paintFor } from './paint.ts'
import { markVolatile } from './paths.ts'

type TextLayer = Extract<SceneLayer, { type: 'text' }>

const DEG_TO_RAD = Math.PI / 180
const ALPHA_EPSILON = 0.002

/**
 * Draws a text layer with per-unit kinetic `glyphPoses`, reusing cached `PlacedRun[]` without
 * re-shaping paragraphs. Groups consecutive glyphs of matching quantized alpha into single
 * `TextBlob.MakeFromRSXformGlyphs` draw calls. Supports curved/bounced text, RTL reading order,
 * gradient lines, image fills, line-clipped Word Rise, and smooth 3D extrusion fade-in.
 */
export function drawKineticText(
  ck: CanvasKit,
  canvas: Canvas,
  layer: TextLayer,
  pose: LayerPose,
  resources: Resources,
): void {
  const glyphPoses = pose.glyphPoses
  const glyphRanges = pose.glyphRanges
  if (!glyphPoses || !glyphRanges) return

  const { blocks, dy, placed, letters, sides, done } = laidOut(ck, layer.props, resources)
  try {
    const { props } = layer
    const placement = placed ?? letters()
    const flip = flipMatrix(ck, props)

    canvas.save()
    try {
      if (flip) canvas.concat(flip)
      canvas.translate(props.x, props.y)
      const box: Rect = { x: 0, y: 0, width: props.width, height: props.height }

      // 3D extrusion: fade cached sides smoothly by average glyph opacity once letters settle (keeps 60fps).
      const drawnSides = sides()
      if (drawnSides) {
        const avgAlpha =
          glyphPoses.length > 0 ? glyphPoses.reduce((sum, g) => sum + g.opacity, 0) / glyphPoses.length : 1
        if (avgAlpha >= 0.999) {
          drawKineticSides(ck, canvas, props, drawnSides, box, resources)
        } else if (avgAlpha > 0.05) {
          const fadePaint = new ck.Paint()
          try {
            fadePaint.setAlphaf(avgAlpha)
            canvas.saveLayer(fadePaint, drawnSides.getBounds())
          } finally {
            fadePaint.delete()
          }
          try {
            drawKineticSides(ck, canvas, props, drawnSides, box, resources)
          } finally {
            canvas.restore()
          }
        }
      }

      const runsByBlock: PlacedRun[][] = blocks.map(() => [])
      for (const run of placement.runs) runsByBlock[run.block]?.push(run)
      for (const [i, b] of blocks.entries()) {
        if (b.outlineUnder) {
          drawKineticPass(ck, canvas, runsByBlock[i] ?? [], { kind: 'outline', under: true }, box, pose)
        }
      }
      for (const [i, b] of blocks.entries()) {
        const runs = runsByBlock[i] ?? []
        drawKineticPass(ck, canvas, runs, { kind: 'fill' }, box, pose)
        for (const { gradient } of b.gradientLines) {
          const pass: TextPass = { kind: 'lines', gradient: gradientKey(gradient) }
          const bounds = kineticBounds(runs, pose, box)
          if (bounds) {
            fillKineticWith(ck, canvas, gradient, box, bounds, resources, () =>
              drawKineticPass(ck, canvas, runs, pass, box, pose),
            )
          }
        }
        for (const image of b.images) drawKineticImageFill(ck, canvas, image, runs, box, pose, resources)
        if (b.outline) {
          drawKineticPass(ck, canvas, runs, { kind: 'outline', under: false }, box, pose)
        }
        if (b.marker) canvas.drawParagraph(b.marker, b.markerX, dy + b.y + b.markerY)
      }
    } finally {
      canvas.restore()
    }
  } finally {
    done()
  }
}

function drawKineticSides(
  ck: CanvasKit,
  canvas: Canvas,
  props: TextProps,
  sides: Path,
  box: Rect,
  resources: Resources,
): void {
  const chosen = props.extrusion?.color
  const { style } = props
  const image = shownImage(style)
  const gradient = shownGradient(style)
  let paint: SchemaPaint
  if (chosen) paint = { type: 'solid', color: chosen }
  else if (image) {
    fillPath(ck, canvas, sides, image, box, resources)
    paint = { type: 'solid', color: EXTRUSION_SHADE }
  } else if (gradient) {
    paint = { ...gradient, stops: gradient.stops.map((s) => ({ ...s, color: shadedColour(s.color) })) }
  } else {
    paint = { type: 'solid', color: shadedColour(style.color) }
  }
  fillPath(ck, canvas, sides, paint, box, resources)
}

function drawKineticImageFill(
  ck: CanvasKit,
  canvas: Canvas,
  image: TextImagePaint,
  runs: readonly PlacedRun[],
  box: Rect,
  pose: LayerPose,
  resources: Resources,
): void {
  const pass: TextPass = { kind: 'image', image: imageKey(image) }
  const painted = runs.filter((run) => drawsLines(run.style, pass))
  const bounds = kineticBounds(painted, pose, box)
  if (!bounds) return
  if (image.fit === 'fit') drawKineticPastPicture(ck, canvas, image, painted, box, pose, resources)
  fillKineticWith(ck, canvas, image, box, bounds, resources, () =>
    drawKineticPass(ck, canvas, painted, pass, box, pose),
  )
}

function drawKineticPastPicture(
  ck: CanvasKit,
  canvas: Canvas,
  image: TextImagePaint,
  runs: readonly PlacedRun[],
  box: Rect,
  pose: LayerPose,
  resources: Resources,
): void {
  const drawn = resources.images.get(image.assetId)
  if (!drawn) return
  const at = imagePlacement(imageSizeOf(resources, image.assetId, drawn), image, box)
  const glyphPoses = pose.glyphPoses ?? []
  const glyphRanges = pose.glyphRanges ?? []
  canvas.save()
  try {
    canvas.clipRect(ck.XYWHRect(at.x, at.y, at.width, at.height), ck.ClipOp.Difference, true)
    for (const run of runs) {
      const clipLine = pose.clipLines === true
      if (clipLine) {
        canvas.save()
        canvas.clipRect(lineClipRect(ck, run.line, box), ck.ClipOp.Intersect, true)
      }
      const paint = new ck.Paint()
      try {
        paint.setAntiAlias(true)
        paint.setColor(color(ck, run.style.color))
        drawKineticRunGlyphs(ck, canvas, run, paint, glyphRanges, glyphPoses)
        drawKineticRunLines(ck, canvas, run, paint, glyphRanges, glyphPoses)
      } finally {
        paint.delete()
        if (clipLine) canvas.restore()
      }
    }
  } finally {
    canvas.restore()
  }
}

function fillKineticWith(
  ck: CanvasKit,
  canvas: Canvas,
  fill: GradientPaint | TextImagePaint,
  box: Rect,
  bounds: Rect,
  resources: Resources,
  draw: () => void,
): void {
  const image = resources.vector && fill.type === 'image'
  const faded = image && fill.opacity < 1
  const paint = paintFor(ck, faded ? { ...fill, opacity: 1 } : fill, box, resources)
  if (!paint) return
  const rect = ck.XYWHRect(bounds.x, bounds.y, bounds.width, bounds.height)
  let savedImage = false
  let savedFaded = false
  let savedLayer = false
  try {
    if (image) {
      canvas.save()
      savedImage = true
      canvas.clipRect(rect, ck.ClipOp.Intersect, false)
      const drawn = resources.images.get(fill.assetId)
      if (fill.fit === 'fit' && drawn) {
        const at = imagePlacement(imageSizeOf(resources, fill.assetId, drawn), fill, box)
        canvas.clipRect(ck.XYWHRect(at.x, at.y, at.width, at.height), ck.ClipOp.Intersect, true)
      }
    }
    if (faded) {
      const layer = new ck.Paint()
      try {
        layer.setAlphaf(fill.opacity)
        canvas.saveLayer(layer, rect)
        savedFaded = true
      } finally {
        layer.delete()
      }
    }
    canvas.saveLayer(undefined, rect)
    savedLayer = true
    draw()
    paint.setBlendMode(ck.BlendMode.SrcIn)
    canvas.drawRect(rect, paint)
  } finally {
    paint.delete()
    if (savedLayer) canvas.restore()
    if (savedFaded) canvas.restore()
    if (savedImage) canvas.restore()
  }
}

function kineticBounds(runs: readonly PlacedRun[], pose: LayerPose, box: Rect): Rect | null {
  const base = placedBounds(runs)
  if (!base) return null
  const maxFont = Math.max(0, ...runs.map((run) => run.font.getSize()))
  let maxDx = 0
  let maxDy = 0
  let maxScale = 1
  for (const g of pose.glyphPoses ?? []) {
    maxDx = Math.max(maxDx, Math.abs(g.dx))
    maxDy = Math.max(maxDy, Math.abs(g.dy))
    maxScale = Math.max(maxScale, Math.abs(g.scale))
  }
  const reach = Math.max(base.height, maxFont) * maxScale + Math.max(maxDx, maxDy) + maxFont
  const left = Math.min(base.x, box.x) - reach
  const top = Math.min(base.y, box.y) - reach
  const right = Math.max(base.x + base.width, box.x + box.width) + reach
  const bottom = Math.max(base.y + base.height, box.y + box.height) + reach
  return { x: left, y: top, width: right - left, height: bottom - top }
}

function drawKineticPass(
  ck: CanvasKit,
  canvas: Canvas,
  runs: readonly PlacedRun[],
  pass: TextPass,
  box: Rect,
  pose: LayerPose,
): void {
  const glyphPoses = pose.glyphPoses ?? []
  const glyphRanges = pose.glyphRanges ?? []
  for (const run of runs) {
    const paint = passPaint(ck, run.style, pass, box)
    const drawLines = drawsLines(run.style, pass)
    if (!paint && !drawLines) continue

    const clipLine = pose.clipLines === true
    let savedClip = false
    try {
      if (clipLine) {
        canvas.save()
        savedClip = true
        canvas.clipRect(lineClipRect(ck, run.line, box), ck.ClipOp.Intersect, true)
      }
      if (paint) {
        drawKineticRunGlyphs(ck, canvas, run, paint, glyphRanges, glyphPoses)
      }
      if (drawLines) {
        const linePaint = new ck.Paint()
        try {
          linePaint.setAntiAlias(true)
          linePaint.setColor(color(ck, linesColour(run.style, pass)))
          drawKineticRunLines(ck, canvas, run, linePaint, glyphRanges, glyphPoses)
        } finally {
          linePaint.delete()
        }
      }
    } finally {
      paint?.delete()
      if (savedClip) canvas.restore()
    }
  }
}

/**
 * Draws a run's glyphs batched by quantized opacity (0..255) so identical-alpha spans issue one
 * `TextBlob.MakeFromRSXformGlyphs` call while per-glyph transforms compose smoothly.
 */
function drawKineticRunGlyphs(
  ck: CanvasKit,
  canvas: Canvas,
  run: PlacedRun,
  basePaint: Paint,
  ranges: readonly { start: number; end: number }[],
  poses: readonly GlyphPose[],
): void {
  const count = run.glyphs.length
  if (count === 0) return

  const baseAlpha = basePaint.getColor()[3] ?? 1
  const batches = new Map<number, { glyphs: number[]; xforms: number[] }>()

  for (let i = 0; i < count; i++) {
    const offset = run.offsets[i] ?? 0
    const unitIdx = unitIndexForOffset(ranges, offset)
    const gPose = unitIdx >= 0 ? poses[unitIdx] : undefined
    const alpha = gPose ? gPose.opacity : whitespaceAlpha(ranges, poses, offset)
    if (alpha <= ALPHA_EPSILON) continue
    const key = Math.round(alpha * 255)
    let batch = batches.get(key)
    if (!batch) {
      batch = { glyphs: [], xforms: [] }
      batches.set(key, batch)
    }
    batch.glyphs.push(run.glyphs[i] ?? 0)
    const xf = composeGlyphXform(run, i, gPose)
    batch.xforms.push(xf[0], xf[1], xf[2], xf[3])
  }

  let mutatedAlpha = false
  try {
    for (const [key, batch] of batches) {
      if (key !== 255 || mutatedAlpha) {
        basePaint.setAlphaf(key === 255 ? baseAlpha : baseAlpha * (key / 255))
        mutatedAlpha = true
      }
      let blob: TextBlob | null = null
      try {
        blob = ck.TextBlob.MakeFromRSXformGlyphs(
          Uint16Array.from(batch.glyphs),
          Float32Array.from(batch.xforms),
          run.font,
        )
        if (blob) canvas.drawTextBlob(blob, 0, 0, basePaint)
      } finally {
        blob?.delete()
      }
    }
  } finally {
    if (mutatedAlpha) basePaint.setAlphaf(baseAlpha)
  }
}

function drawKineticRunLines(
  ck: CanvasKit,
  canvas: Canvas,
  run: PlacedRun,
  basePaint: Paint,
  ranges: readonly { start: number; end: number }[],
  poses: readonly GlyphPose[],
): void {
  const { style } = run
  if (!style.underline && !style.strikethrough) return
  const metrics = run.font.getMetrics()
  const size = run.font.getSize()
  const positive = (value: number | undefined) => (value !== undefined && value > 0 ? value : null)
  const underThickness = positive(metrics.underlineThickness) ?? size / 14
  const lines: { at: number; thickness: number }[] = []
  if (style.underline)
    lines.push({ at: positive(metrics.underlinePosition) ?? underThickness, thickness: underThickness })
  if (style.strikethrough) {
    const thickness = positive(metrics.strikeoutThickness) ?? underThickness
    lines.push({ at: metrics.strikeoutPosition ?? -size / 4, thickness })
  }

  const baseAlpha = basePaint.getColor()[3] ?? 1
  const builders = new Map<number, PathBuilder>()
  let mutatedAlpha = false
  try {
    for (let i = 0; i < run.glyphs.length; i++) {
      const advance = run.advances[i] ?? 0
      if (advance <= 0) continue
      const offset = run.offsets[i] ?? 0
      const unitIdx = unitIndexForOffset(ranges, offset)
      const gPose = unitIdx >= 0 ? poses[unitIdx] : undefined
      const alpha = gPose ? gPose.opacity : whitespaceAlpha(ranges, poses, offset)
      if (alpha <= ALPHA_EPSILON) continue
      const key = Math.round(alpha * 255)
      let builder = builders.get(key)
      if (!builder) {
        builder = new ck.PathBuilder()
        builders.set(key, builder)
      }
      const xf = composeGlyphXform(run, i, gPose)
      for (const { at, thickness } of lines) {
        const [top, bottom] = [at - thickness / 2, at + thickness / 2]
        const [x0, y0] = placedPoint(xf, 0, top)
        const [x1, y1] = placedPoint(xf, advance, top)
        const [x2, y2] = placedPoint(xf, advance, bottom)
        const [x3, y3] = placedPoint(xf, 0, bottom)
        builder.addPolygon([x0, y0, x1, y1, x2, y2, x3, y3], true)
      }
    }
    for (const [key, builder] of builders) {
      builders.delete(key)
      const path = builder.detachAndDelete()
      try {
        markVolatile(path)
        if (key !== 255 || mutatedAlpha) {
          basePaint.setAlphaf(key === 255 ? baseAlpha : baseAlpha * (key / 255))
          mutatedAlpha = true
        }
        canvas.drawPath(path, basePaint)
      } finally {
        path.delete()
      }
    }
  } finally {
    for (const builder of builders.values()) builder.delete()
    if (mutatedAlpha) basePaint.setAlphaf(baseAlpha)
  }
}

/**
 * Opacity for a skipped whitespace glyph (`unitIdx === -1`): inherits the minimum opacity of its
 * surrounding units (or the adjacent unit at edges, or 0 when no units exist) so underlines never
 * float over invisible words.
 */
function whitespaceAlpha(
  ranges: readonly { start: number; end: number }[],
  poses: readonly GlyphPose[],
  offset: number,
): number {
  if (ranges.length === 0 || poses.length === 0) return 0
  let lo = 0
  let hi = ranges.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if ((ranges[mid]?.end ?? 0) <= offset) lo = mid + 1
    else hi = mid
  }
  const left = lo > 0 ? (poses[lo - 1]?.opacity ?? 0) : null
  const right = lo < ranges.length ? (poses[lo]?.opacity ?? 0) : null
  if (left !== null && right !== null) return Math.min(left, right)
  return left ?? right ?? 0
}

function composeGlyphXform(
  run: PlacedRun,
  index: number,
  gPose: GlyphPose | undefined,
): [number, number, number, number] {
  const b0 = run.xforms[4 * index] ?? 1
  const b1 = run.xforms[4 * index + 1] ?? 0
  const b2 = run.xforms[4 * index + 2] ?? 0
  const b3 = run.xforms[4 * index + 3] ?? 0
  if (!gPose) return [b0, b1, b2, b3]

  const rad = gPose.rotation * DEG_TO_RAD
  const cos = Math.cos(rad) * gPose.scale
  const sin = Math.sin(rad) * gPose.scale
  // Pivot around the glyph's visual center so rotation & scale feel centered on each letter.
  const adv = (run.advances[index] ?? 0) * 0.5
  const midY = -run.line.ascent * 0.35
  const cx = b2 + b0 * adv - b1 * midY
  const cy = b3 + b1 * adv + b0 * midY

  const scos = cos * b0 - sin * b1
  const ssin = sin * b0 + cos * b1
  const tx = cx + gPose.dx - (scos * adv - ssin * midY)
  const ty = cy + gPose.dy - (ssin * adv + scos * midY)
  return [scos, ssin, tx, ty]
}

function lineClipRect(ck: CanvasKit, line: PlacedLine, box: Rect) {
  const top = line.baseline - line.ascent - 4
  const bottom = line.baseline + line.descent + 4
  const padX = Math.max(40, box.width * 0.25)
  return ck.LTRBRect(
    Math.min(-padX, line.left - padX),
    top,
    Math.max(box.width + padX, line.left + line.width + padX),
    bottom,
  )
}
