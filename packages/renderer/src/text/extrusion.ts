// A text's 3D sides (its extrusion): what its letters sweep carried back along one angle to a depth,
// as one path filled by nonzero winding. The letters' outlines are read where they are drawn
// (`GlyphOutlines`), one font at a time, and each font's contours turned so its letters wind the
// same way whichever way the font runs them. Each contour then becomes one closed curve: its parts
// the sides leave the letter from where they are, its other parts carried to the depth, joined by
// lines along the way (the contour's convolution with the sweep, whose winding is positive just
// where the sweep reaches). Overlapping curves add up, and no curve runs back over another, so the
// path draws with no seams.
import type { Canvas, CanvasKit, Font, Paragraph, Path } from '@dazbee/canvaskit'
import type { Point, TextExtrusion, TextProps } from '@dazbee/schema'

import { EVERYWHERE } from '../draw/paths.ts'
import type { TextLayout } from './layout.ts'
import { type PlacedRun, shiftPlaced } from './placed.ts'

/** Growable float buffer passed straight to `ck.Path.MakeFromCmds` without JS-array conversion. */
interface CmdBuffer {
  data: Float32Array
  len: number
}

/** Flat per-contour monotone parts: each part holds its verb, start offset in `pts`, point count, and sweep way. */
interface PartBuffer {
  verbs: number[]
  starts: number[]
  counts: number[]
  ways: number[]
  pts: number[]
}

/** Flat raw contour segments, used only when a font's contours must be reversed. */
interface RawContour {
  verbs: number[]
  starts: number[]
  counts: number[]
  weights: number[]
  pts: number[]
}

/** Shared reusable state for sweeping one outline's contours with zero per-segment allocations. */
interface Sweep {
  ck: CanvasKit
  rx: number
  ry: number
  slack: number
  out: CmdBuffer
  parts: PartBuffer
  raw: RawContour
}

/** The black laid over the letters' own paint for the sides' darker shade: black at 35 %. */
export const EXTRUSION_SHADE = '#00000059'

/** How many lines a conic is swept as; a glyph's outline has none, as fonts draw with quads and cubics. */
const CONIC_LINES = 16
/**
 * How far across the sides' way, in pixels, a part of a contour must go to turn the curve from where
 * it is to the depth or back: a part that goes less, as one cut at a turn often does, stays where the
 * part before it is, so the curve never runs out along the way and straight back.
 */
const ACROSS_SLACK = 1e-3

const WAY_KEEP = 0
const WAY_STILL = 1
const WAY_REACH = 2

/**
 * How far an extrusion's sides reach behind the letters at the base font size `fontSize`: its depth,
 * a percentage of that size, along its angle, clockwise from the right, to thousandths of a pixel;
 * null without an extrusion or with no depth.
 */
export function extrusionReach(extrusion: TextExtrusion | undefined, fontSize: number): Point | null {
  if (!extrusion || extrusion.depth <= 0) return null
  const depth = (extrusion.depth / 100) * fontSize
  const angle = (extrusion.angle * Math.PI) / 180
  const x = thousandths(depth * Math.cos(angle))
  const y = thousandths(depth * Math.sin(angle))
  return x === 0 && y === 0 ? null : { x, y }
}

/**
 * A colour with `EXTRUSION_SHADE` laid over it, as `#RRGGBBAA`: the colour of the sides' darker
 * shade of letters painted in it.
 */
export function shadedColour(hex: string): string {
  const channel = (from: string, at: number) => Number.parseInt(from.slice(at, at + 2), 16) / 255
  const black = channel(EXTRUSION_SHADE, 7)
  const alpha = channel(hex, 7)
  const shown = black + alpha * (1 - black)
  // Each channel as black over it leaves it, its weight its own alpha, out of the alpha shown.
  const shaded = (at: number) => (shown > 0 ? (channel(hex, at) * alpha * (1 - black)) / shown : 0)
  const byte = (value: number) =>
    Math.round(value * 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase()
  return `#${byte(shaded(1))}${byte(shaded(3))}${byte(shaded(5))}${byte(shown)}`
}

/**
 * Grows a laid-out text's box to hold its sides `reach` behind the letters: both ways for an auto
 * width box and a curved text's, which fit their letters, in height only for an auto height box,
 * whose sides reach past it sideways, and not at all for a fixed box. The box keeps its top-left,
 * so sides reaching left or up move the text inside it by their reach. A box that grows is whole
 * pixels, as a curved text's is.
 */
export function holdSides(layout: TextLayout, props: TextProps, reach: Point): void {
  if (props.boxMode === 'fixed' && !props.curve) return
  const across = props.boxMode === 'autoWidth' || props.curve !== undefined
  const left = across ? Math.max(0, -reach.x) : 0
  const top = Math.max(0, -reach.y)
  if (left > 0 || top > 0) shiftText(layout, left, top)
  if (across && reach.x !== 0) layout.width = Math.ceil(layout.width + Math.abs(reach.x))
  if (reach.y !== 0) layout.height = Math.ceil(layout.height + Math.abs(reach.y))
}

/**
 * A laid-out text's sides `reach` behind its letters, in the layer's box: from each run of its
 * letters, each in one font, where they are drawn, and each list marker. The caller deletes it.
 */
export function textSides(ck: CanvasKit, layout: TextLayout, reach: Point): Path {
  const outlines: Path[] = []
  const paint = new ck.Paint()
  try {
    const multiFontBlocks = new Set<number>()
    if (!layout.placed) {
      for (const [i, block] of layout.blocks.entries()) {
        if (hasSingleTypeface(block.paragraph)) {
          outlines.push(
            glyphOutlines(ck, (canvas) => canvas.drawParagraph(block.paragraph, block.x, layout.dy + block.y)),
          )
        } else {
          multiFontBlocks.add(i)
        }
      }
    }
    if (layout.placed || multiFontBlocks.size > 0) {
      const runs = layout.placed ? layout.placed.runs : layout.letters().runs
      const byFont = new Map<Font, PlacedRun[]>()
      for (const run of runs) {
        if (!layout.placed && !multiFontBlocks.has(run.block)) continue
        let bucket = byFont.get(run.font)
        if (!bucket) {
          bucket = []
          byFont.set(run.font, bucket)
        }
        bucket.push(run)
      }
      for (const fontRuns of byFont.values()) {
        const blobs = fontRuns.map((run) => ck.TextBlob.MakeFromRSXformGlyphs(run.glyphs, run.xforms, run.font))
        try {
          outlines.push(
            glyphOutlines(ck, (canvas) => {
              for (const blob of blobs) canvas.drawTextBlob(blob, 0, 0, paint)
            }),
          )
        } finally {
          for (const blob of blobs) blob.delete()
        }
      }
    }
    for (const block of layout.blocks) {
      const { marker } = block
      if (marker)
        outlines.push(
          glyphOutlines(ck, (canvas) =>
            canvas.drawParagraph(marker, block.markerX, layout.dy + block.y + block.markerY),
          ),
        )
    }
    return sweptOutlines(ck, outlines, reach)
  } finally {
    paint.delete()
    for (const outline of outlines) outline.delete()
  }
}

/**
 * What shapes sweep carried back by `reach`, as one path filled by nonzero winding: each of
 * `outlines` the glyphs of one font, whose contours all run one way for the outside of a letter and
 * the other for a counter. Each font's contours are turned, where they run the other way, so its
 * letters wind positive; then each contour is swept (`addSwept`). The caller deletes it.
 */
export function sweptOutlines(ck: CanvasKit, outlines: readonly Path[], reach: Point): Path {
  const rx = reach.x
  const ry = reach.y
  const sweep: Sweep = {
    ck,
    rx,
    ry,
    slack: ACROSS_SLACK * Math.hypot(rx, ry),
    out: { data: new Float32Array(2048), len: 0 },
    parts: { verbs: [], starts: [], counts: [], ways: [], pts: [] },
    raw: { verbs: [], starts: [], counts: [], weights: [], pts: [] },
  }
  for (const outline of outlines) {
    const cmds = outline.toCmds()
    if (cmds.length === 0) continue
    sweepCmds(sweep, cmds, cmdsSignedArea(ck, cmds) < 0)
  }
  const path = ck.Path.MakeFromCmds(sweep.out.data.subarray(0, sweep.out.len))
  if (!path) throw new Error('CanvasKit could not make the 3D sides')
  return path
}

/** A value rounded to thousandths, with no negative zero. */
function thousandths(value: number): number {
  return Math.round(value * 1000) / 1000 + 0
}

/** Moves a laid-out text's letters and list markers right and down, as a box keeping its top-left does. */
function shiftText(layout: TextLayout, dx: number, dy: number) {
  if (layout.placed) {
    shiftPlaced(layout, layout.placed, dx, dy)
    return
  }
  for (const block of layout.blocks) {
    block.x += dx
    block.y += dy
    block.markerX += dx
  }
}

/** Whether every shaped run of a paragraph uses the same typeface (so all contours share one winding convention). */
function hasSingleTypeface(paragraph: Paragraph): boolean {
  let first: ReturnType<Paragraph['getShapedLines']>[number]['runs'][number]['typeface'] | null = null
  let single = true
  try {
    for (const line of paragraph.getShapedLines()) {
      for (const run of line.runs) {
        if (!first) {
          first = run.typeface
        } else {
          if (single && !first.isAliasOf(run.typeface)) single = false
          run.typeface.delete()
        }
      }
    }
  } finally {
    first?.delete()
  }
  return single
}

/** The outlines of the glyphs `draw` draws, placed as drawn. The caller deletes it. */
function glyphOutlines(ck: CanvasKit, draw: (canvas: Canvas) => void): Path {
  const recorder = new ck.PictureRecorder()
  draw(recorder.beginRecording(EVERYWHERE))
  const picture = recorder.finishRecordingAsPicture()
  recorder.delete()
  const outlines = ck.GlyphOutlines(picture)
  picture.delete()
  return outlines
}

/**
 * The signed area enclosed by `cmds` (positive when outer contours wind clockwise on screen with
 * y down), computed directly from the flat command stream with no heap allocations.
 */
function cmdsSignedArea(ck: CanvasKit, cmds: Float32Array): number {
  const { MOVE_VERB: MOVE, LINE_VERB: LINE, QUAD_VERB: QUAD, CONIC_VERB: CONIC, CUBIC_VERB: CUBIC } = ck
  let [area, sx, sy, x, y, hasSeg] = [0, 0, 0, 0, 0, false]
  for (let i = 0; i < cmds.length;) {
    const verb = cmds[i] ?? ck.CLOSE_VERB
    if (verb === MOVE) {
      if (hasSeg && (x !== sx || y !== sy)) area += x * sy - sx * y
      ;[sx, sy, hasSeg] = [cmds[i + 1] ?? 0, cmds[i + 2] ?? 0, false]
      ;[x, y] = [sx, sy]
      i += 3
    } else if (verb === LINE) {
      const [x1, y1] = [cmds[i + 1] ?? 0, cmds[i + 2] ?? 0]
      area += x * y1 - x1 * y
      ;[x, y, hasSeg] = [x1, y1, true]
      i += 3
    } else if (verb === QUAD || verb === CONIC) {
      const [x1, y1, x2, y2] = [cmds[i + 1] ?? 0, cmds[i + 2] ?? 0, cmds[i + 3] ?? 0, cmds[i + 4] ?? 0]
      area += x * y1 - x1 * y + (x1 * y2 - x2 * y1)
      ;[x, y, hasSeg] = [x2, y2, true]
      i += verb === QUAD ? 5 : 6
    } else if (verb === CUBIC) {
      const [x1, y1, x2, y2, x3, y3] = [
        cmds[i + 1] ?? 0,
        cmds[i + 2] ?? 0,
        cmds[i + 3] ?? 0,
        cmds[i + 4] ?? 0,
        cmds[i + 5] ?? 0,
        cmds[i + 6] ?? 0,
      ]
      area += x * y1 - x1 * y + (x1 * y2 - x2 * y1) + (x2 * y3 - x3 * y2)
      ;[x, y, hasSeg] = [x3, y3, true]
      i += 7
    } else {
      if (hasSeg && (x !== sx || y !== sy)) area += x * sy - sx * y
      ;[x, y, hasSeg] = [sx, sy, false]
      i += 1
    }
  }
  if (hasSeg && (x !== sx || y !== sy)) area += x * sy - sx * y
  return area
}

/** Walks every contour of `cmds`, reverses contours when `reverse` is set, and appends swept contours to `sweep.out`. */
function sweepCmds(sweep: Sweep, cmds: Float32Array, reverse: boolean) {
  const { ck, parts, raw } = sweep
  const { MOVE_VERB: MOVE, LINE_VERB: LINE, QUAD_VERB: QUAD, CONIC_VERB: CONIC, CUBIC_VERB: CUBIC } = ck
  let [sx, sy, x, y, hasSeg] = [0, 0, 0, 0, false]

  const flushContour = () => {
    if (!hasSeg) return
    if (x !== sx || y !== sy) {
      if (reverse) pushRaw(raw, LINE, 1, [x, y, sx, sy])
      else pushLinePart(sweep, LINE, x, y, sx, sy)
    }
    if (reverse) {
      const p = raw.pts
      for (let k = raw.verbs.length - 1; k >= 0; k--) {
        const v = raw.verbs[k] ?? LINE
        const o = raw.starts[k] ?? 0
        const [a, b, c, d] = [p[o] ?? 0, p[o + 1] ?? 0, p[o + 2] ?? 0, p[o + 3] ?? 0]
        if (v === LINE) pushLinePart(sweep, LINE, c, d, a, b)
        else if (v === QUAD) pushQuadParts(sweep, QUAD, p[o + 4] ?? 0, p[o + 5] ?? 0, c, d, a, b)
        else if (v === CONIC) pushConicParts(sweep, LINE, p[o + 4] ?? 0, p[o + 5] ?? 0, c, d, a, b, raw.weights[k] ?? 1)
        else if (v === CUBIC)
          pushCubicParts(sweep, CUBIC, [p[o + 6] ?? 0, p[o + 7] ?? 0, p[o + 4] ?? 0, p[o + 5] ?? 0, c, d, a, b])
      }
      raw.verbs.length = raw.starts.length = raw.counts.length = raw.weights.length = raw.pts.length = 0
    }
    emitSweptContour(sweep)
    parts.verbs.length = parts.starts.length = parts.counts.length = parts.ways.length = parts.pts.length = 0
    ;[x, y, hasSeg] = [sx, sy, false]
  }

  for (let i = 0; i < cmds.length;) {
    const verb = cmds[i] ?? ck.CLOSE_VERB
    if (verb === MOVE) {
      flushContour()
      sx = x = cmds[i + 1] ?? 0
      sy = y = cmds[i + 2] ?? 0
      i += 3
    } else if (verb === LINE) {
      const [x1, y1] = [cmds[i + 1] ?? 0, cmds[i + 2] ?? 0]
      if (reverse) pushRaw(raw, LINE, 1, [x, y, x1, y1])
      else pushLinePart(sweep, LINE, x, y, x1, y1)
      ;[x, y, hasSeg] = [x1, y1, true]
      i += 3
    } else if (verb === QUAD) {
      const [x1, y1, x2, y2] = [cmds[i + 1] ?? 0, cmds[i + 2] ?? 0, cmds[i + 3] ?? 0, cmds[i + 4] ?? 0]
      if (reverse) pushRaw(raw, QUAD, 1, [x, y, x1, y1, x2, y2])
      else pushQuadParts(sweep, QUAD, x, y, x1, y1, x2, y2)
      ;[x, y, hasSeg] = [x2, y2, true]
      i += 5
    } else if (verb === CONIC) {
      const [x1, y1, x2, y2, w] = [
        cmds[i + 1] ?? 0,
        cmds[i + 2] ?? 0,
        cmds[i + 3] ?? 0,
        cmds[i + 4] ?? 0,
        cmds[i + 5] ?? 1,
      ]
      if (reverse) pushRaw(raw, CONIC, w, [x, y, x1, y1, x2, y2])
      else pushConicParts(sweep, LINE, x, y, x1, y1, x2, y2, w)
      ;[x, y, hasSeg] = [x2, y2, true]
      i += 6
    } else if (verb === CUBIC) {
      const [x1, y1, x2, y2, x3, y3] = [
        cmds[i + 1] ?? 0,
        cmds[i + 2] ?? 0,
        cmds[i + 3] ?? 0,
        cmds[i + 4] ?? 0,
        cmds[i + 5] ?? 0,
        cmds[i + 6] ?? 0,
      ]
      if (reverse) pushRaw(raw, CUBIC, 1, [x, y, x1, y1, x2, y2, x3, y3])
      else pushCubicParts(sweep, CUBIC, [x, y, x1, y1, x2, y2, x3, y3])
      ;[x, y, hasSeg] = [x3, y3, true]
      i += 7
    } else {
      flushContour()
      i += 1
    }
  }
  flushContour()
}

function pushRaw(raw: RawContour, verb: number, weight: number, coords: readonly number[]) {
  raw.verbs.push(verb)
  raw.starts.push(raw.pts.length)
  raw.counts.push(coords.length)
  raw.weights.push(weight)
  for (let i = 0; i < coords.length; i++) raw.pts.push(coords[i] ?? 0)
}

function wayOf(from: number, to: number, slack: number): number {
  return to < from - slack ? WAY_STILL : to > from + slack ? WAY_REACH : WAY_KEEP
}

function pushPart(s: Sweep, verb: number, coords: readonly number[]) {
  const { parts, rx, ry, slack } = s
  const x0 = coords[0] ?? 0
  const y0 = coords[1] ?? 0
  const xe = coords[coords.length - 2] ?? 0
  const ye = coords[coords.length - 1] ?? 0
  parts.verbs.push(verb)
  parts.starts.push(parts.pts.length)
  parts.counts.push(coords.length)
  parts.ways.push(wayOf(-ry * x0 + rx * y0, -ry * xe + rx * ye, slack))
  for (let i = 0; i < coords.length; i++) parts.pts.push(coords[i] ?? 0)
}

function pushLinePart(s: Sweep, verb: number, x0: number, y0: number, x1: number, y1: number) {
  const { parts, rx, ry, slack } = s
  parts.verbs.push(verb)
  parts.starts.push(parts.pts.length)
  parts.counts.push(4)
  parts.ways.push(wayOf(-ry * x0 + rx * y0, -ry * x1 + rx * y1, slack))
  parts.pts.push(x0, y0, x1, y1)
}

function pushQuadParts(s: Sweep, verb: number, x0: number, y0: number, x1: number, y1: number, x2: number, y2: number) {
  const [s0, s1, s2] = [-s.ry * x0 + s.rx * y0, -s.ry * x1 + s.rx * y1, -s.ry * x2 + s.rx * y2]
  const bend = s0 - 2 * s1 + s2
  const t = bend !== 0 ? (s0 - s1) / bend : -1
  if (t > 1e-9 && t < 1 - 1e-9) {
    const [ax, ay] = [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]
    const [bx, by] = [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]
    const [mx, my] = [ax + (bx - ax) * t, ay + (by - ay) * t]
    pushPart(s, verb, [x0, y0, ax, ay, mx, my])
    pushPart(s, verb, [mx, my, bx, by, x2, y2])
    return
  }
  pushPart(s, verb, [x0, y0, x1, y1, x2, y2])
}

function pushCubicParts(s: Sweep, verb: number, c: readonly number[]) {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = [
    c[0] ?? 0,
    c[1] ?? 0,
    c[2] ?? 0,
    c[3] ?? 0,
    c[4] ?? 0,
    c[5] ?? 0,
    c[6] ?? 0,
    c[7] ?? 0,
  ]
  const [s0, s1, s2, s3] = [
    -s.ry * x0 + s.rx * y0,
    -s.ry * x1 + s.rx * y1,
    -s.ry * x2 + s.rx * y2,
    -s.ry * x3 + s.rx * y3,
  ]
  const [d0, d1, d2] = [s1 - s0, s2 - s1, s3 - s2]
  const [a, b] = [d0 - 2 * d1 + d2, 2 * (d1 - d0)]
  let [t1, t2] = [-1, -1]
  if (Math.abs(a) <= 1e-12 * (Math.abs(b) + Math.abs(d0))) {
    const r = b !== 0 ? -d0 / b : -1
    if (r > 1e-9 && r < 1 - 1e-9) t1 = r
  } else {
    const disc = b * b - 4 * a * d0
    if (disc >= 0) {
      const root = Math.sqrt(disc)
      const [r1, r2] = [(-b - root) / (2 * a), (-b + root) / (2 * a)]
      const [lo, hi] = r1 < r2 ? [r1, r2] : [r2, r1]
      if (lo > 1e-9 && lo < 1 - 1e-9) t1 = lo
      if (hi > 1e-9 && hi < 1 - 1e-9 && hi !== t1) {
        if (t1 < 0) t1 = hi
        else t2 = hi
      }
    }
  }
  let [cx0, cy0, cx1, cy1, cx2, cy2, done] = [x0, y0, x1, y1, x2, y2, 0]
  for (let pass = 0; pass < 2; pass++) {
    const t = pass === 0 ? t1 : t2
    if (t < 0) break
    const u = (t - done) / (1 - done)
    const [p01x, p01y] = [cx0 + (cx1 - cx0) * u, cy0 + (cy1 - cy0) * u]
    const [p12x, p12y] = [cx1 + (cx2 - cx1) * u, cy1 + (cy2 - cy1) * u]
    const [p23x, p23y] = [cx2 + (x3 - cx2) * u, cy2 + (y3 - cy2) * u]
    const [q01x, q01y] = [p01x + (p12x - p01x) * u, p01y + (p12y - p01y) * u]
    const [q12x, q12y] = [p12x + (p23x - p12x) * u, p12y + (p23y - p12y) * u]
    const [mx, my] = [q01x + (q12x - q01x) * u, q01y + (q12y - q01y) * u]
    pushPart(s, verb, [cx0, cy0, p01x, p01y, q01x, q01y, mx, my])
    ;[cx0, cy0, cx1, cy1, cx2, cy2, done] = [mx, my, q12x, q12y, p23x, p23y, t]
  }
  pushPart(s, verb, [cx0, cy0, cx1, cy1, cx2, cy2, x3, y3])
}

function pushConicParts(
  s: Sweep,
  lineVerb: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  weight: number,
) {
  let [px, py] = [x0, y0]
  for (let i = 1; i <= CONIC_LINES; i++) {
    const t = i / CONIC_LINES
    const [a, b, c] = [(1 - t) * (1 - t), 2 * weight * t * (1 - t), t * t]
    const sum = a + b + c
    const [nx, ny] = [(a * x0 + b * x1 + c * x2) / sum, (a * y0 + b * y1 + c * y2) / sum]
    pushLinePart(s, lineVerb, px, py, nx, ny)
    ;[px, py] = [nx, ny]
  }
}

/** Ensures `out` has room for at least `extra` additional floats. */
function growCmds(out: CmdBuffer, extra: number) {
  const need = out.len + extra
  if (need <= out.data.length) return
  let cap = out.data.length
  while (cap < need) cap *= 2
  const next = new Float32Array(cap)
  next.set(out.data.subarray(0, out.len))
  out.data = next
}

/**
 * Emits one monotone-split contour's swept path into `out`: parts the sides leave from stay where
 * they are (`WAY_STILL`), other parts shift by `(rx, ry)` (`WAY_REACH`), joined by lines along the
 * sweep where the way flips.
 */
function emitSweptContour({ ck, out, parts, rx, ry }: Sweep) {
  const n = parts.verbs.length
  if (n === 0) return
  let at = WAY_REACH
  for (let i = n - 1; i >= 0; i--) {
    const w = parts.ways[i] ?? WAY_KEEP
    if (w !== WAY_KEEP) {
      at = w
      break
    }
  }
  const first = at
  const MOVE = ck.MOVE_VERB
  const LINE = ck.LINE_VERB
  // Worst case per part: transition LINE (3) + CUBIC (7) = 10 floats, plus closing LINE + CLOSE (4).
  growCmds(out, n * 10 + 8)
  const data = out.data
  let len = out.len
  const pts = parts.pts
  for (let i = 0; i < n; i++) {
    const start = parts.starts[i] ?? 0
    const count = parts.counts[i] ?? 4
    const way = parts.ways[i] ?? WAY_KEEP
    const by = way === WAY_KEEP ? at : way
    const ox = by === WAY_REACH ? rx : 0
    const oy = by === WAY_REACH ? ry : 0
    const x0 = pts[start] ?? 0
    const y0 = pts[start + 1] ?? 0
    if (i === 0) {
      data[len++] = MOVE
      data[len++] = x0 + ox
      data[len++] = y0 + oy
    } else if (by !== at) {
      data[len++] = LINE
      data[len++] = x0 + ox
      data[len++] = y0 + oy
    }
    data[len++] = parts.verbs[i] ?? LINE
    for (let k = 2; k < count; k += 2) {
      data[len++] = (pts[start + k] ?? 0) + ox
      data[len++] = (pts[start + k + 1] ?? 0) + oy
    }
    at = by
  }
  const firstWay = parts.ways[0] ?? WAY_KEEP
  const startWay = firstWay === WAY_KEEP ? first : firstWay
  if (at !== startWay) {
    const ox = startWay === WAY_REACH ? rx : 0
    const oy = startWay === WAY_REACH ? ry : 0
    data[len++] = LINE
    data[len++] = (pts[0] ?? 0) + ox
    data[len++] = (pts[1] ?? 0) + oy
  }
  data[len++] = ck.CLOSE_VERB
  out.len = len
}
