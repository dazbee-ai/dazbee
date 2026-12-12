// Opacity-batched RSXform kinetic typography renderer over cached PlacedRun[] (ADR-0021, ADR-0027).
import type { Canvas, CanvasKit, Paint } from '@dazbee/canvaskit'
import type { Rect, TextProps } from '@dazbee/schema'

import type { GlyphPose, LayerPose } from '../animation/pose.ts'
import { unitIndexForOffset } from '../animation/stagger.ts'
import { color } from '../color.ts'
import type { Resources } from '../resources.ts'
import type { SceneLayer } from '../scene.ts'
import { laidOut } from '../text/cache.ts'
import { EXTRUSION_SHADE, shadedColour } from '../text/extrusion.ts'
import { type PlacedLine, placedPoint, type PlacedRun } from '../text/placed.ts'
import { drawsLines, linesColour, passPaint, type TextPass } from '../text/text-paint.ts'
import { flipMatrix } from './flip.ts'
import { fillPath } from './paint.ts'

type TextLayer = Extract<SceneLayer, { type: 'text' }>

const DEG_TO_RAD = Math.PI / 180
const ALPHA_EPSILON = 0.002

/**
 * Draws a text layer with per-unit kinetic `glyphPoses`, reusing cached `PlacedRun[]` without
 * re-shaping paragraphs. Groups consecutive glyphs of matching quantized alpha into single
 * `TextBlob.MakeFromRSXformGlyphs` draw calls. Supports curved/bounced text, RTL reading order,
 * line-clipped Word Rise, and smooth 3D extrusion fade-in.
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
  const { props } = layer
  const placement = placed ?? letters()
  const flip = flipMatrix(ck, props)

  canvas.save()
  if (flip) canvas.concat(flip)
  canvas.translate(props.x, props.y)
  const box: Rect = { x: 0, y: 0, width: props.width, height: props.height }

  // 3D extrusion: fade cached sides smoothly by average glyph opacity once letters settle (keeps 60fps).
  const drawnSides = sides()
  if (drawnSides) {
    const avgAlpha = glyphPoses.length > 0 ? glyphPoses.reduce((sum, g) => sum + g.opacity, 0) / glyphPoses.length : 1
    if (avgAlpha > 0.05) {
      const fadePaint = new ck.Paint()
      fadePaint.setAlphaf(avgAlpha)
      canvas.saveLayer(fadePaint, drawnSides.getBounds())
      fadePaint.delete()
      drawKineticSides(ck, canvas, props, drawnSides, box, resources)
      canvas.restore()
    }
  }

  const runsOf = (block: number) => placement.runs.filter((r) => r.block === block)
  for (const [i, b] of blocks.entries()) {
    if (b.outlineUnder) {
      drawKineticPass(ck, canvas, runsOf(i), { kind: 'outline', under: true }, box, pose)
    }
  }
  for (const [i, b] of blocks.entries()) {
    const runs = runsOf(i)
    drawKineticPass(ck, canvas, runs, { kind: 'fill' }, box, pose)
    if (b.outline) {
      drawKineticPass(ck, canvas, runs, { kind: 'outline', under: false }, box, pose)
    }
    if (b.marker) canvas.drawParagraph(b.marker, b.markerX, dy + b.y + b.markerY)
  }

  canvas.restore()
  done()
}

function drawKineticSides(
  ck: CanvasKit,
  canvas: Canvas,
  props: TextProps,
  sides: ReturnType<ReturnType<typeof laidOut>['sides']> & object,
  box: Rect,
  resources: Resources,
): void {
  const chosen = props.extrusion?.color
  if (chosen) {
    fillPath(ck, canvas, sides, { type: 'solid', color: chosen }, box, resources)
    return
  }
  const paint = props.style.gradient
    ? {
        ...props.style.gradient,
        stops: props.style.gradient.stops.map((s) => ({ ...s, color: shadedColour(s.color) })),
      }
    : { type: 'solid' as const, color: shadedColour(props.style.color) }
  fillPath(ck, canvas, sides, paint, box, resources)
  if (props.style.image) fillPath(ck, canvas, sides, { type: 'solid', color: EXTRUSION_SHADE }, box, resources)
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
    if (clipLine) {
      canvas.save()
      canvas.clipRect(lineClipRect(ck, run.line, box), ck.ClipOp.Intersect, true)
    }

    if (paint) {
      drawKineticRunGlyphs(ck, canvas, run, paint, glyphRanges, glyphPoses)
      paint.delete()
    }
    if (drawLines) {
      const linePaint = new ck.Paint()
      linePaint.setAntiAlias(true)
      linePaint.setColor(color(ck, linesColour(run.style, pass)))
      drawKineticRunLines(ck, canvas, run, linePaint, glyphRanges, glyphPoses)
      linePaint.delete()
    }

    if (clipLine) canvas.restore()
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
    const alpha = gPose ? gPose.opacity : 1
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

  for (const [key, batch] of batches) {
    const paint = key === 255 ? basePaint : basePaint.copy()
    if (key !== 255) paint.setAlphaf(baseAlpha * (key / 255))
    const blob = ck.TextBlob.MakeFromRSXformGlyphs(
      Uint16Array.from(batch.glyphs),
      Float32Array.from(batch.xforms),
      run.font,
    )
    try {
      canvas.drawTextBlob(blob, 0, 0, paint)
    } finally {
      blob.delete()
      if (paint !== basePaint) paint.delete()
    }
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
  for (let i = 0; i < run.glyphs.length; i++) {
    const advance = run.advances[i] ?? 0
    if (advance <= 0) continue
    const unitIdx = unitIndexForOffset(ranges, run.offsets[i] ?? 0)
    const gPose = unitIdx >= 0 ? poses[unitIdx] : undefined
    const alpha = gPose ? gPose.opacity : 1
    if (alpha <= ALPHA_EPSILON) continue
    const xf = composeGlyphXform(run, i, gPose)
    const builder = new ck.PathBuilder()
    for (const { at, thickness } of lines) {
      const [top, bottom] = [at - thickness / 2, at + thickness / 2]
      const corners = [0, top, advance, top, advance, bottom, 0, bottom]
      const points: number[] = []
      for (let c = 0; c < 8; c += 2) points.push(...placedPoint(xf, corners[c] ?? 0, corners[c + 1] ?? 0))
      builder.addPolygon(points, true)
    }
    const path = builder.detachAndDelete()
    const paint = alpha >= 0.999 ? basePaint : basePaint.copy()
    if (paint !== basePaint) paint.setAlphaf(baseAlpha * alpha)
    try {
      canvas.drawPath(path, paint)
    } finally {
      path.delete()
      if (paint !== basePaint) paint.delete()
    }
  }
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
