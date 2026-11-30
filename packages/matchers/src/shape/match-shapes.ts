// Editor-First Shape Matcher (100% pure TS + CPU CanvasKit, 0 KB extra WASM, deterministic browser/Node parity).
//
// Pipeline:
//   0. Fast interior-texture & colour-cube pre-gate (`pre-gate.ts`) rejects photos, cutouts, and noisy/shaded art.
//   1. Analytical Stage-1 primitives (`rect`, `ellipse`, `line`, `polygon`, `star`), flush & inset concentric borders
//      (`borders.ts`), native linear/radial gradients, and editable `dropShadow` effects (`shadow.ts`), followed by a
//      clean single-silhouette Bezier path when no regular primitive fits.
//   2. Crisp Stage-2 multi-region vectorizers: sharp-boundary backdrop peeling (`backdrop-peel.ts`) and flat
//      multi-colour stacked segmentation (`flat-regions.ts`).
//   3. Every candidate must pass BOTH Dazbee's CanvasKit judge (`judging.ts`: far share + detail blobs/halo) AND the
//      unblurred edge & low-frequency shading firewall (`edge-audit.ts`: zero posterized blotches, zero erased thin
//      borders, zero flattened 3D spheres/draped fabrics). Brand-kit snapping is intentionally skipped so matched
//      shapes preserve their exact sampled colours.

import type { CanvasKit } from '@dazbee/canvaskit'
import type { Pixels } from '@dazbee/renderer'
import type { MatchAnswer, MatchJob, MatchKit, Piece, Rgb } from '@dazbee/schema'

import { LOOKS_SAME, shrunk } from '../looks-same/rule.ts'
import { layersAnswer, pictureAnswer } from './answer.ts'
import { tryBackdropPeels } from './backdrop-peel.ts'
import { tryBorderedPrimitives } from './borders.ts'
import { drawGraphics, type ShapeLayer } from './draw-layers.ts'
import { auditEdgesAndFidelity, type EdgeAudit } from './edge-audit.ts'
import { type ShapeFit, shapeLayer } from './fit/fit-shapes.ts'
import { repeatsRound } from './fit/symmetry.ts'
import { type Point, tracedLoops } from './fit/trace.ts'
import { tryFlatMultiRegion } from './flat-regions.ts'
import { fringeOf } from './fringe.ts'
import { judge, type Judged, type Seen } from './judging.ts'
import { layerName } from './layer-names.ts'
import type { Loop } from './outlines.ts'
import { type FloatPicture, shrinkFloats, toFloatPicture } from './parts/float-picture.ts'
import { piecePixels } from './parts/piece-pixels.ts'
import { preGate } from './pre-gate.ts'
import { distanceTo, fitPrimitives, type Primitive } from './primitives.ts'
import {
  buildPathLayer,
  buildPrimitiveLayer,
  extractSilhouetteLoops,
  fitRegionFill,
  isClosePrimitive,
  orderPrimitives,
  paintRepresentativeRgb,
  primBox,
} from './region-helpers.ts'
import { coverageCut, hiddenAt, hiddenOf, inpaintHiddenMask, unmixBehindRim } from './rim.ts'
import { shadowOf } from './shadow.ts'
import {
  extractExactHalfMask,
  extractShadowPeeledPath,
  fitHairline,
  fitRegularPolygonOrStar,
  REGULAR_FIT,
} from './stage1-helpers.ts'

/** What the frame shows around a piece, which decides what of the piece a person sees. */
export interface Around {
  /** Per pixel of the piece, 1 where other layers of the frame cover it: nothing there is seen, so nothing there is matched or judged. */
  hidden?: Uint8Array
  /** The colour the frame shows behind the piece, which a see-through piece is judged over. */
  behind?: Rgb
}

/** The settings of the match. */
export const SHAPES = {
  /** The most pixels a piece is worked at: a larger piece is shrunk proportionally. */
  workPixels: 420 * 420,
  /** The longest side a drop shadow or glow is fitted at. */
  shadowSide: 160,
  /** A shadow is fitted only when a rebuild leaves at most this share of far pixels. */
  shadowFar: 0.3,
  /** The most graphic layers an answer may hold. */
  mostLayers: 16,
} as const

/**
 * The shape matcher's steps: preparation/pre-gate ('patches'), candidate building ('graphics'),
 * and CanvasKit + edge-audit judging ('judging').
 */
export const SHAPE_STEPS = ['patches', 'graphics', 'judging'] as const
export type ShapeStep = (typeof SHAPE_STEPS)[number]

/** Rebuilds a job's shape piece as editable graphics that look the same, or says why it stays a picture. */
export function matchShapes(ck: CanvasKit, job: MatchJob, piece: Piece, step?: (step: ShapeStep) => void): MatchAnswer {
  const picture = piecePixels(ck, job.picture, piece.rect)
  const hidden = job.hidden === undefined ? undefined : hiddenOf(job.hidden, job.picture, piece.rect, picture)
  const behind = job.backgrounds?.[0]
  return matchShapesOf(
    ck,
    picture,
    job.kit.colors,
    { ...(hidden ? { hidden } : {}), ...(behind ? { behind } : {}) },
    step,
  )
}

/**
 * Rebuilds a piece's pixels as editable Dazbee graphics that look the same in the frame `around` it,
 * or says why they stay a picture, telling `step` as each phase starts. `_colors` is retained for
 * signature compatibility; brand-kit colour snapping is intentionally skipped.
 */
export function matchShapesOf(
  ck: CanvasKit,
  piece: Pixels,
  _colors: MatchKit['colors'],
  around: Around = {},
  step?: (step: ShapeStep) => void,
): MatchAnswer {
  step?.('patches')
  if (piece.width < 2 && piece.height < 2) return pictureAnswer('looksDifferent')

  const pg = preGate(piece, around.hidden)
  if (pg.rejected) return pictureAnswer('tooManyParts')

  const smallScale = Math.min(1, LOOKS_SAME.maxSide / Math.max(piece.width, piece.height))
  const small =
    smallScale < 1
      ? shrunk(
          piece,
          Math.max(1, Math.round(piece.width * smallScale)),
          Math.max(1, Math.round(piece.height * smallScale)),
        )
      : piece
  const workScale = Math.min(1, Math.sqrt(SHAPES.workPixels / (piece.width * piece.height)))
  const workPx =
    workScale < 1
      ? shrunk(
          piece,
          Math.max(1, Math.round(piece.width * workScale)),
          Math.max(1, Math.round(piece.height * workScale)),
        )
      : piece
  const worked = toFloatPicture(workPx)
  const hiddenWork = hiddenAt(around.hidden, piece, workPx)
  const hiddenSmall = hiddenAt(around.hidden, piece, small)
  const seen: Seen = { ck, piece, small, hidden: hiddenSmall, behind: around.behind }

  const cov = coverageCut(worked, hiddenWork)
  if (cov.covered < 4 || cov.maxAlpha < 0.1) return pictureAnswer('looksDifferent')

  // When `behind` is known, first attempt opaque ground-bleed rim unmixing; if rim pixels were
  // unmixed and that reading fails, retry cleanly without rim unmixing.
  if (around.behind) {
    const unmixed = unmixBehindRim(worked, around.behind, cov.cut, hiddenWork)
    if (unmixed.rim) {
      const first = matchWorked(ck, piece, unmixed.picture, hiddenWork, seen, step)
      if (first.kind === 'layers') return first
      step?.('patches')
      const second = matchWorked(ck, piece, worked, hiddenWork, seen, step)
      return second.kind === 'layers' ? second : first
    }
  }

  return matchWorked(ck, piece, worked, hiddenWork, seen, step)
}

function matchWorked(
  ck: CanvasKit,
  piece: Pixels,
  worked: FloatPicture,
  hidden: Uint8Array | undefined,
  seen: Seen,
  step?: (step: ShapeStep) => void,
): MatchAnswer {
  const grow = piece.width / worked.width
  const n = worked.width * worked.height

  let lastJudged: Judged | null = null
  let lastAudit: EdgeAudit | null = null
  let stage1Signaled = false
  let stage1JudgedSignaled = false
  let stage2Signaled = false
  let stage2JudgedSignaled = false

  const signalStage = (stage: 1 | 2, phase: 'graphics' | 'judging') => {
    if (stage === 1) {
      if (phase === 'graphics' && !stage1Signaled) {
        stage1Signaled = true
        step?.('graphics')
      } else if (phase === 'judging' && !stage1JudgedSignaled) {
        if (!stage1Signaled) {
          stage1Signaled = true
          step?.('graphics')
        }
        stage1JudgedSignaled = true
        step?.('judging')
      }
    } else {
      if (phase === 'graphics' && !stage2Signaled) {
        stage2Signaled = true
        step?.('graphics')
      } else if (phase === 'judging' && !stage2JudgedSignaled) {
        if (!stage2Signaled) {
          stage2Signaled = true
          step?.('graphics')
        }
        stage2JudgedSignaled = true
        step?.('judging')
      }
    }
  }

  const verify = (
    layers: ShapeLayer[],
    stage: 1 | 2,
    allowShadow = true,
    maxLayers = SHAPES.mostLayers,
  ): { layers: ShapeLayer[]; judged: Judged; audit: EdgeAudit } | null => {
    if (layers.length === 0 || layers.length > maxLayers) return null
    signalStage(stage, 'judging')

    const evalOne = (cand: ShapeLayer[]): { layers: ShapeLayer[]; judged: Judged; audit: EdgeAudit } | null => {
      const judged = judge(seen, cand)
      lastJudged = judged
      if (!judged.same) return null
      const thin = Math.min(seen.small.width, seen.small.height) < 8
      const drawn = thin
        ? shrunk(drawGraphics(ck, cand, piece.width, piece.height, 1), seen.small.width, seen.small.height)
        : drawGraphics(ck, cand, piece.width, piece.height, seen.small.width / piece.width)
      const first = cand[0]
      const isSingleFullBg =
        cand.length === 1 &&
        first !== undefined &&
        first.props.strokes.length === 0 &&
        first.props.width >= piece.width * 0.96 &&
        first.props.height >= piece.height * 0.96
      const audit = auditEdgesAndFidelity(seen.small, drawn, {
        isSingleFullBg,
        ...(seen.hidden ? { hidden: seen.hidden } : {}),
        ...(seen.behind ? { behind: seen.behind } : {}),
      })
      lastAudit = audit
      return audit.ok ? { layers: cand, judged, audit } : null
    }

    const direct = evalOne(layers)
    if (direct) return direct

    if (allowShadow && lastJudged && lastJudged.scores.far <= SHAPES.shadowFar && layers.length >= 1) {
      const shadowScale = Math.min(1, SHAPES.shadowSide / Math.max(piece.width, piece.height))
      const made = toFloatPicture(drawGraphics(ck, layers, piece.width, piece.height, shadowScale))
      const shadow = shadowOf(shrinkFloats(worked, made.width, made.height), made, shadowScale)
      if (shadow) {
        const shadowed = layers.map((layer, idx) =>
          idx === 0 ? { ...layer, props: { ...layer.props, effects: [shadow] } } : layer,
        )
        const withShadow = evalOne(shadowed)
        if (withShadow) return withShadow
      }
    }
    return null
  }

  signalStage(1, 'graphics')

  // Stage 1A: Thin hairline divider <line>
  const thinDim = Math.min(piece.width, piece.height)
  const longDim = Math.max(piece.width, piece.height)
  if (thinDim <= 10 && longDim >= 5 * thinDim) {
    const lineLayer = fitHairline(piece, hidden ? hiddenAt(hidden, worked, piece) : undefined)
    if (lineLayer) {
      const ok = verify([lineLayer], 1, false)
      if (ok) return layersAnswer(ok.layers, ok.judged.scores)
    }
  }

  // Stage 1B: Full-canvas opaque rectangle (plain, gradient, flush-bordered, or inset-bordered)
  let visibleCount = 0
  let opaqueCount = 0
  let semiCount = 0
  for (let i = 0; i < n; i++) {
    if (hidden?.[i]) continue
    visibleCount++
    const a = worked.data[i * 4 + 3] ?? 0
    if (a >= 0.95) opaqueCount++
    else if (a >= 0.04) semiCount++
  }
  const fullOpaque = visibleCount > 0 && opaqueCount >= 0.98 * visibleCount
  const nearlyOpaque = visibleCount > 0 && opaqueCount >= 0.92 * visibleCount

  if (fullOpaque) {
    const fullBox = { x: 0, y: 0, width: piece.width, height: piece.height }
    const fullMask = new Uint8Array(n).fill(1)
    const fullPrim: Primitive = {
      kind: 'rect',
      cx: worked.width / 2,
      cy: worked.height / 2,
      width: worked.width,
      height: worked.height,
      rotation: 0,
      corners: [0, 0, 0, 0],
      mean: 0,
      p95: 0,
      max: 0,
    }

    const bgPaint = fitRegionFill(worked, () => true, fullBox, grow, 1.2, hidden)
    if (bgPaint) {
      const rectLayer = buildPrimitiveLayer(fullPrim, grow, [bgPaint], [])
      const ok = verify([rectLayer], 1, false)
      if (ok) return layersAnswer(ok.layers, ok.judged.scores)
    }

    for (const bordered of tryBorderedPrimitives(worked, fullMask, fullPrim, grow, hidden)) {
      const ok = verify(bordered.layers, 1, false)
      if (ok) return layersAnswer(ok.layers, ok.judged.scores)
    }
  }

  // Stage 1C: Silhouette primitive (rect / ellipse / line / polygon / star) + borders + dropShadow
  const semiShare = visibleCount > 0 ? semiCount / visibleCount : 0
  const { cut: cutBase } = coverageCut(worked, hidden)
  const normBase = 1 / (2 * cutBase)
  const fringe = fringeOf(worked, cutBase, normBase)

  const maskVariants: { mask: Uint8Array; norm: number; useFringe: boolean }[] = []
  {
    const raw = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
      if ((worked.data[i * 4 + 3] ?? 0) >= cutBase && !fringe[i]) raw[i] = 1
    }
    maskVariants.push({
      mask: inpaintHiddenMask(raw, hidden, worked.width, worked.height),
      norm: normBase,
      useFringe: true,
    })
  }
  if (!fullOpaque && semiShare >= 0.08) {
    const rawTight = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
      if ((worked.data[i * 4 + 3] ?? 0) >= 0.88) rawTight[i] = 1
    }
    maskVariants.push({
      mask: inpaintHiddenMask(rawTight, hidden, worked.width, worked.height),
      norm: 1,
      useFringe: false,
    })
  }

  let primaryLoops: {
    outer: Loop[]
    holes: Loop[]
    mask: Uint8Array
    area: number
    box: { x0: number; y0: number; x1: number; y1: number }
  } | null = null

  for (const mv of maskVariants) {
    const extracted = extractSilhouetteLoops(worked, mv.mask, mv.useFringe ? fringe : null, mv.norm, hidden)
    if (!extracted) continue
    if (!primaryLoops) primaryLoops = { ...extracted, mask: mv.mask }

    const mainLoop = extracted.outer[0]
    if (extracted.outer.length === 1 && extracted.holes.length <= 1 && mainLoop) {
      const firstHole = extracted.holes[0]
      const fitted = fitPrimitives(mainLoop.points)
        .filter((p) => isClosePrimitive(p))
        .sort((a, b) => orderPrimitives(a, b))

      for (const prim of fitted) {
        if (firstHole) {
          const inner = fitPrimitives(firstHole.points)
            .filter((p) => p.kind === prim.kind && isClosePrimitive(p))
            .sort((a, b) => orderPrimitives(a, b))[0]
          if (inner) {
            const across = (prim.width - inner.width) / 2
            const down = (prim.height - inner.height) / 2
            const sw = (across + down) / 2
            if (
              sw > 0.5 &&
              Math.abs(across - down) <= Math.max(1.5, 0.25 * sw) &&
              Math.hypot(prim.cx - inner.cx, prim.cy - inner.cy) <= Math.max(1.5, 0.25 * sw)
            ) {
              const paint = fitRegionFill(
                worked,
                (x, y) => mv.mask[y * worked.width + x] === 1,
                primBox(prim, grow),
                grow,
                2.0,
                hidden,
              )
              if (paint) {
                const layer = buildPrimitiveLayer(prim, grow, [], [{ paint, width: sw * grow, align: 'inside' }])
                const ok = verify([layer], 1, true)
                if (ok) return layersAnswer(ok.layers, ok.judged.scores)
              }
            }
          }
          continue
        }

        const box = primBox(prim, grow)
        const fillInset = Math.min(1.5, Math.min(prim.width, prim.height) * 0.25)
        const fill = fitRegionFill(
          worked,
          (x, y) => mv.mask[y * worked.width + x] === 1 && distanceTo(prim, x + 0.5, y + 0.5) <= -fillInset,
          box,
          grow,
          1.2,
          hidden,
        )
        if (fill) {
          const layer = buildPrimitiveLayer(prim, grow, [fill], [])
          const ok = verify([layer], 1, true)
          if (ok) return layersAnswer(ok.layers, ok.judged.scores)
        }

        for (const bordered of tryBorderedPrimitives(worked, mv.mask, prim, grow, hidden)) {
          const ok = verify(bordered.layers, 1, true)
          if (ok) return layersAnswer(ok.layers, ok.judged.scores)
        }
      }

      if (!firstHole && extracted.area >= REGULAR_FIT.minPixels && repeatsRound(mainLoop.points)) {
        const reg = fitRegularPolygonOrStar(ck, mv.mask, extracted.box, worked.width)
        if (reg) {
          const regBox = {
            x: (reg.cx - reg.width / 2) * grow,
            y: (reg.cy - reg.height / 2) * grow,
            width: reg.width * grow,
            height: reg.height * grow,
          }
          const fill = fitRegionFill(worked, (x, y) => mv.mask[y * worked.width + x] === 1, regBox, grow, 1.5, hidden)
          if (fill) {
            const scaledFit: ShapeFit = {
              ...reg,
              cx: reg.cx * grow,
              cy: reg.cy * grow,
              width: reg.width * grow,
              height: reg.height * grow,
              radius: reg.radius * grow,
              stroke: 0,
              strokeOnly: false,
            }
            const ok = verify(
              [shapeLayer(scaledFit, fill, layerName(paintRepresentativeRgb(fill), scaledFit))],
              1,
              true,
            )
            if (ok) return layersAnswer(ok.layers, ok.judged.scores)
          }
        }
      }
    }
  }

  // Stage 1D: Single-silhouette clean Bezier path (also covers multi-dash outlines & dotted patterns)
  if (!fullOpaque && primaryLoops && primaryLoops.outer.length >= 1 && primaryLoops.outer.length <= 64) {
    const smallIcon =
      Math.max(piece.width, piece.height) <= 120 && (primaryLoops.holes.length >= 1 || primaryLoops.area < 1500)
    const exactHalf = smallIcon ? extractExactHalfMask(worked, hidden) : null
    const pathCandidates = exactHalf ? [exactHalf, primaryLoops] : [primaryLoops]
    const pathStage: 1 | 2 = stage1JudgedSignaled ? 2 : 1
    if (pathStage === 2) signalStage(2, 'graphics')

    for (const cand of pathCandidates) {
      const loops: Point[][] = [...cand.outer, ...cand.holes].map((loop) => {
        const pts: Point[] = []
        for (let k = 0; k < loop.points.length; k += 2) {
          pts.push([(loop.points[k] ?? 0) * grow, (loop.points[k + 1] ?? 0) * grow])
        }
        return pts
      })
      const traced = tracedLoops(loops, cand === exactHalf ? 0.35 : 0.45)
      if (!traced) continue

      const alphaModes: readonly ('mean' | 'p90')[] = cand === exactHalf ? ['p90', 'mean'] : ['mean']
      for (const alphaMode of alphaModes) {
        const paint = fitRegionFill(
          worked,
          (x, y) => cand.mask[y * worked.width + x] === 1,
          traced.box,
          grow,
          1.6,
          hidden,
          alphaMode,
        )
        if (paint) {
          const ok = verify([buildPathLayer(traced, paint)], pathStage, true)
          if (ok) return layersAnswer(ok.layers, ok.judged.scores)
        }
      }
    }
    const peeledShadow = extractShadowPeeledPath(worked, grow, hidden)
    if (peeledShadow) {
      const ok = verify([peeledShadow], pathStage, true)
      if (ok) return layersAnswer(ok.layers, ok.judged.scores)
    }
  }

  // Stage 2A: Sharp-boundary backdrop peeling
  if (nearlyOpaque) {
    signalStage(2, 'graphics')
    for (const peel of tryBackdropPeels(ck, worked, grow, hidden)) {
      const ok = verify(peel.layers, 2, false)
      if (ok) return layersAnswer(ok.layers, ok.judged.scores)
    }
  }

  // Stage 2B: Crisp multi-color flat vectorizer (primitives first, then pure traced fallback)
  const rawBaseMask = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    if ((worked.data[i * 4 + 3] ?? 0) >= cutBase && !fringe[i]) rawBaseMask[i] = 1
  }
  const multiMask = fullOpaque ? new Uint8Array(n).fill(1) : rawBaseMask
  signalStage(2, 'graphics')

  const multi = tryFlatMultiRegion(worked, multiMask, fullOpaque, grow, hidden, { promotePrimitives: true })
  if (multi) {
    const ok = verify(multi.layers, 2, !fullOpaque)
    if (ok) return layersAnswer(ok.layers, ok.judged.scores)

    const multiTraced = tryFlatMultiRegion(worked, multiMask, fullOpaque, grow, hidden, { promotePrimitives: false })
    if (multiTraced) {
      const okTraced = verify(multiTraced.layers, 2, !fullOpaque)
      if (okTraced) return layersAnswer(okTraced.layers, okTraced.judged.scores)
    }
  }

  if (lastJudged) return pictureAnswer('looksDifferent', lastJudged.scores)
  return pictureAnswer(lastAudit ? 'looksDifferent' : 'tooManyParts')
}
