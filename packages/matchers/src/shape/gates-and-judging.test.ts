import { describe, expect, it } from 'vitest'

import type { Pixels } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import type { Rgb } from '@dazbee/schema'

import { LOOKS_SAME, shrunk } from '../looks-same/rule.ts'
import { type Detail, detailOf, judgedScale } from './detail-check.ts'
import { drawGraphics, type ShapeLayer } from './draw-layers.ts'
import { auditEdgesAndFidelity } from './edge-audit.ts'
import { judge, JUDGING, type Seen, withoutUnseen } from './judging.ts'
import { preGate } from './pre-gate.ts'
import { busyShare, SHRINK_LOSS, shrunkWithLoss } from './shrink-loss.ts'
import { halftone, HEIGHT, painted, WIDTH } from './test-matching.ts'
import { ellipse, graphic, hiding, noise, rectangle, shadowed, stroked, SUNSET } from './test-pieces.ts'

const ck = await loadCanvasKit()
const BLUE = '#2563EBFF'
const CORAL = '#F2765AFF'
const INK = '#111827FF'
const RED = '#DC2626FF'
const WHITE = '#FFFFFFFF'

const sharedHalftone = halftone()

const panelBox = { x: 20, y: 20, width: 160, height: 100 }
const panel = rectangle(panelBox, BLUE, 12)
const pill = rectangle({ x: 30, y: 40, width: 140, height: 48 }, '#16A34AFF', 24)
const badgeBox = { x: 80, y: 50, width: 40, height: 40 }
const badge = rectangle(badgeBox, INK)
const dot = ellipse({ x: 140, y: 40, width: 12, height: 12 }, INK)
const speck = rectangle({ x: 150, y: 90, width: 2, height: 2 }, '#1D4ED8FF')

const seenOf = (piece: Pixels, around: { hidden?: Uint8Array; behind?: Rgb } = {}): Seen => {
  const scale = Math.min(1, LOOKS_SAME.maxSide / Math.max(piece.width, piece.height))
  const width = Math.max(1, Math.round(piece.width * scale))
  const height = Math.max(1, Math.round(piece.height * scale))
  const small = scale < 1 ? shrunk(piece, width, height) : piece
  return { ck, piece, small, hidden: around.hidden, behind: around.behind }
}

const readDetail = (
  piece: ShapeLayer[],
  rebuild: ShapeLayer[],
  { width = WIDTH, height = HEIGHT, behind }: { width?: number; height?: number; behind?: Rgb } = {},
): Detail => detailOf(drawGraphics(ck, piece, width, height), drawGraphics(ck, rebuild, width, height), behind)

describe('preGate & shrinkLoss', () => {
  it('passes flat fills and two-stop gradients, rejects noise and halftone, and ignores occluded hidden pixels', () => {
    const flat = drawGraphics(ck, [rectangle({ x: 10, y: 10, width: 180, height: 100 }, BLUE, 16)], 200, 120)
    expect(preGate(flat).rejected).toBe(false)
    const grad = drawGraphics(
      ck,
      [graphic({ kind: 'rect', cornerRadius: 0 }, { x: 0, y: 0, width: 240, height: 160 }, { fill: SUNSET })],
      240,
      160,
    )
    expect(preGate(grad).rejected).toBe(false)

    expect(preGate(drawGraphics(ck, noise(), 90, 90)).rejected).toBe(true)
    expect(preGate(sharedHalftone).rejected).toBe(true)

    const occluded = painted(160, 120, (x, y) => {
      if (x >= 40 && x < 120 && y >= 20 && y < 100) {
        return [(x * 73 + y * 29) % 255, (x * 41 + y * 97) % 255, (x * 19 + y * 53) % 255, 255]
      }
      return [37, 99, 235, 255]
    })
    expect(preGate(occluded).rejected).toBe(true)
    expect(preGate(occluded, hiding({ x: 38, y: 18, width: 84, height: 84 }, 160, 120)).rejected).toBe(false)
  })

  it('shrinks identically to looksSame shrunk and measures spread & busyShare with hidden-mask exclusion', () => {
    const piece = drawGraphics(
      ck,
      [
        rectangle({ x: 20, y: 20, width: 220, height: 150 }, BLUE, 30),
        ellipse({ x: 190, y: 90, width: 100, height: 100 }, CORAL),
      ],
      300,
      200,
    )
    const lossy = shrunkWithLoss(piece, 128, 85)
    expect(Array.from(lossy.shrunk.pixels)).toEqual(Array.from(shrunk(piece, 128, 85).pixels))
    expect(lossy.spread).toHaveLength(128 * 85)

    const flat = shrunkWithLoss(
      painted(8, 8, () => [37, 99, 235, 255]),
      4,
      4,
    )
    expect(Math.max(...flat.spread)).toBe(0)
    const checks = shrunkWithLoss(
      painted(8, 8, (x, y) => ((x + y) % 2 ? [0, 0, 0, 255] : [255, 255, 255, 255])),
      4,
      4,
    )
    expect(Array.from(checks.shrunk.pixels.subarray(0, 4))).toEqual([128, 128, 128, 255])
    expect(Math.min(...checks.spread)).toBeGreaterThan(SHRINK_LOSS.busy)

    const { shrunk: smallHalftone, spread: halftoneSpread } = shrunkWithLoss(sharedHalftone, 512, 512)
    expect(busyShare(smallHalftone, halftoneSpread)).toBeGreaterThan(SHRINK_LOSS.mostBusy)

    const card = drawGraphics(
      ck,
      [
        rectangle({ x: 60, y: 60, width: 960, height: 960 }, BLUE, 80),
        ellipse({ x: 340, y: 340, width: 400, height: 400 }, CORAL),
      ],
      1080,
      1080,
    )
    const { shrunk: smallCard, spread: cardSpread } = shrunkWithLoss(card, 512, 512)
    expect(cardSpread.some((lost) => lost > SHRINK_LOSS.busy)).toBe(true)
    expect(busyShare(smallCard, cardSpread)).toBe(0)

    const halfDotted = painted(1080, 1080, (x, y) =>
      x >= 540 ? [37, 99, 235, 255] : x % 4 < 2 && y % 4 < 2 ? [20, 20, 20, 255] : [255, 255, 255, 255],
    )
    const { shrunk: smallHalf, spread: halfSpread } = shrunkWithLoss(halfDotted, 512, 512)
    expect(busyShare(smallHalf, halfSpread)).toBeGreaterThan(SHRINK_LOSS.mostBusy)
    expect(busyShare(smallHalf, halfSpread, hiding({ x: 0, y: 0, width: 256, height: 512 }, 512, 512))).toBe(0)
  })
})

describe('auditEdgesAndFidelity', () => {
  it('passes exact smooth gradients and rejects posterized blotches, erased borders, and flattened 3D spheres', () => {
    const smooth = painted(200, 160, (x, y) => {
      const t = (x + y) / 360
      return [Math.round(230 + 20 * t), Math.round(215 + 22 * t), Math.round(195 + 25 * t), 255]
    })
    expect(auditEdgesAndFidelity(smooth, smooth, { isSingleFullBg: true })).toMatchObject({
      ok: true,
      spuriousPx: 0,
      missingMaxBlob: 0,
    })

    const smoothX = painted(200, 200, (x) => {
      const t = x / 199
      return [Math.round(230 + 18 * t), Math.round(214 + 24 * t), Math.round(196 + 28 * t), 255]
    })
    const blotched = painted(200, 200, (x) => (x < 90 ? [226, 208, 188, 255] : [246, 236, 222, 255]))
    const blotchAudit = auditEdgesAndFidelity(smoothX, blotched)
    expect(blotchAudit.ok).toBe(false)
    expect(blotchAudit.reason).toContain('spuriousEdge')

    const cardWithInset = drawGraphics(
      ck,
      [
        rectangle({ x: 4, y: 4, width: 192, height: 152 }, '#F6ECD8FF', 12),
        stroked({ kind: 'rect', cornerRadius: 6 }, { x: 12, y: 12, width: 176, height: 136 }, '#8F621DFF', 2),
      ],
      200,
      160,
    )
    const erasedBorder = drawGraphics(
      ck,
      [rectangle({ x: 4, y: 4, width: 192, height: 152 }, '#F6ECD8FF', 12)],
      200,
      160,
    )
    const borderAudit = auditEdgesAndFidelity(cardWithInset, erasedBorder)
    expect(borderAudit.ok).toBe(false)
    expect(borderAudit.reason).toContain('missingEdge')

    const mintSphere = painted(240, 240, (x, y) => {
      const dx = (x - 115) / 72
      const dy = (y - 108) / 72
      const glow = Math.exp(-(dx * dx + dy * dy))
      const sx = (x - 135) / 85
      const sy = (y - 195) / 36
      const shadow = Math.exp(-(sx * sx + sy * sy))
      const dr = 42 * glow - 34 * shadow
      const dg = 18 * glow - 22 * shadow
      const db = 22 * glow - 24 * shadow
      return [
        Math.max(0, Math.min(255, Math.round(196 + dr))),
        Math.max(0, Math.min(255, Math.round(238 + dg))),
        Math.max(0, Math.min(255, Math.round(224 + db))),
        255,
      ]
    })
    const flattened = drawGraphics(ck, [rectangle({ x: 0, y: 0, width: 240, height: 240 }, '#C4EEE0FF')], 240, 240)
    const sphereAudit = auditEdgesAndFidelity(mintSphere, flattened, { isSingleFullBg: true })
    expect(sphereAudit.ok).toBe(false)
    expect(sphereAudit.reason).toContain('shadedSurface')
  })
})

describe('judgedScale & detailOf', () => {
  it('computes judgedScale across normal, small (4x cap), thin, and large (>512px) dimensions', () => {
    expect(judgedScale({ width: 200, height: 140 })).toBe(1)
    expect(judgedScale({ width: 512, height: 300 })).toBe(1)
    expect(judgedScale({ width: 96, height: 60 })).toBe(2)
    expect(judgedScale({ width: 20, height: 20 })).toBe(4)
    expect(judgedScale({ width: 300, height: 60 })).toBe(1)
    expect(judgedScale({ width: 300, height: 6 })).toBeCloseTo(512 / 300, 10)
    expect(judgedScale({ width: 200, height: 8 })).toBe(1.5)
    expect(judgedScale({ width: 1024, height: 300 })).toBe(0.5)
    expect(judgedScale({ width: 300, height: 2048 })).toBe(0.25)
  })

  it('tolerates 1px/soft edge shifts and flags 3px shifts, missing dots, filled holes, and recolours as blobs', () => {
    const identical = readDetail([panel], [panel])
    expect(identical).toMatchObject({ seen: 0, blob: 0, blobs: 0, halo: 0, width: WIDTH, height: HEIGHT })
    expect(readDetail([panel], [panel])).toEqual(identical)

    expect(readDetail([panel], [rectangle({ x: 21, y: 20, width: 160, height: 100 }, BLUE, 12)])).toMatchObject({
      blob: 0,
      halo: 0,
    })
    expect(readDetail([panel], [rectangle({ x: 19.5, y: 19.5, width: 161, height: 101 }, BLUE, 12.5)])).toMatchObject({
      blob: 0,
      halo: 0,
    })
    expect(readDetail([panel], [rectangle({ x: 23, y: 20, width: 160, height: 100 }, BLUE, 12)]).blob).toBeGreaterThan(
      100,
    )

    const smallDot = ellipse({ x: 140, y: 40, width: 10, height: 10 }, WHITE)
    const dotPixels = Math.PI * 5 * 5
    const missing = readDetail([panel, smallDot], [panel])
    expect(missing.blob).toBeGreaterThan(dotPixels * 0.75)
    expect(missing.blob).toBeLessThan(dotPixels * 2)
    expect(missing.halo).toBe(0)
    expect(missing.different[45 * WIDTH + 145]).toBe(1)
    expect(readDetail([panel], [panel, smallDot]).blob).toBe(missing.blob)

    const holed = graphic(
      {
        kind: 'path',
        d: 'M0 0 H100 V100 H0 Z M40 40 V60 H60 V40 Z',
        fillRule: 'evenodd',
        drawnIn: { width: 100, height: 100 },
      },
      { x: 50, y: 20, width: 100, height: 100 },
      { fill: { type: 'solid', color: BLUE } },
    )
    const holeDetail = readDetail([holed], [rectangle({ x: 50, y: 20, width: 100, height: 100 }, BLUE)])
    expect(holeDetail.blob).toBeGreaterThan(20 * 20 * 0.75)
    expect(holeDetail.blob).toBeLessThan(20 * 20 * 1.5)

    const recoloured = readDetail([panel], [rectangle({ x: 20, y: 20, width: 160, height: 100 }, '#7446B2FF', 12)])
    expect(recoloured).toMatchObject({ seen: 1, blobs: 1 })
  })

  it('classifies missing shadows/glows as halo (cancelled by matching behind colour) and enlarges small pieces', () => {
    const shadow = shadowed(pill, { x: 0, y: 8, blur: 16, color: '#00000066' })
    const lost = readDetail([shadow], [pill])
    expect(lost.halo).toBeGreaterThan(500)
    expect(lost.blob).toBe(0)
    expect(readDetail([shadow], [pill], { behind: [0, 0, 0] }).halo).toBe(0)
    expect(readDetail([shadow], [pill], { behind: [255, 255, 255] }).halo).toBeGreaterThan(500)
    expect(readDetail([shadowed(pill, { x: 0, y: 0, blur: 18, color: '#F59E0BCC' })], [pill]).halo).toBeGreaterThan(500)

    const disc = ellipse({ x: 4, y: 4, width: 32, height: 32 }, RED)
    const tinyDot = ellipse({ x: 18, y: 18, width: 4, height: 4 }, WHITE)
    expect(readDetail([disc, tinyDot], [disc], { width: 40, height: 40 }).blob).toBeGreaterThan(100)

    const scales: number[] = []
    const callbackDetail = detailOf(drawGraphics(ck, [disc], 40, 40), (scale) => {
      scales.push(scale)
      return drawGraphics(ck, [disc], 40, 40, scale)
    })
    expect(scales).toEqual([4])
    expect(callbackDetail).toMatchObject({ blob: 0, halo: 0, width: 160, height: 160 })
  })
})

describe('judge & withoutUnseen', () => {
  it('judges exact matches, large far/small blob misses, and hidden occlusions including enlarged small pieces', () => {
    const pieceWithBadge = drawGraphics(ck, [panel, badge], WIDTH, HEIGHT)
    const exact = judge(seenOf(pieceWithBadge), [panel, badge])
    expect(exact).toMatchObject({ same: true, scores: { far: 0 } })
    expect(exact.detail.blob).toBe(0)

    const largeMiss = judge(seenOf(pieceWithBadge), [panel])
    expect(largeMiss.same).toBe(false)
    expect(largeMiss.scores.far).toBeGreaterThan(LOOKS_SAME.shape.far)

    const smallMiss = judge(seenOf(drawGraphics(ck, [panel, dot], WIDTH, HEIGHT)), [panel])
    expect(smallMiss.same).toBe(false)
    expect(smallMiss.scores.far).toBeLessThanOrEqual(LOOKS_SAME.shape.far)
    expect(smallMiss.detail.blob).toBeGreaterThan(JUDGING.mostBlob)

    expect(judge(seenOf(pieceWithBadge, { hidden: hiding(badgeBox, WIDTH, HEIGHT) }), [panel])).toMatchObject({
      same: true,
      scores: { far: 0 },
    })

    const blocked = painted(100, 40, (x, y) =>
      x >= 55 && x < 80 && y >= 12 && y < 28 ? [37, 99, 235, 255] : [220, 38, 38, 255],
    )
    const red = rectangle({ x: 0, y: 0, width: 100, height: 40 }, RED)
    expect(judge(seenOf(blocked), [red]).same).toBe(false)
    expect(
      judge(seenOf(blocked, { hidden: hiding({ x: 50, y: 8, width: 35, height: 24 }, 100, 40) }), [red]).same,
    ).toBe(true)
  })

  it('judges shrunk hairlines and transparent pieces over their behind colour', () => {
    const hairline = painted(2000, 1, () => [220, 38, 38, 255])
    expect(judge(seenOf(hairline), [rectangle({ x: 0, y: 0, width: 2000, height: 1 }, RED)])).toMatchObject({
      same: true,
      scores: { far: 0 },
    })

    const glassPanel = graphic({ kind: 'rect', cornerRadius: 12 }, panelBox, {
      fill: { type: 'solid', color: WHITE, opacity: 0.5 },
    })
    const glass = drawGraphics(
      ck,
      [glassPanel, ellipse({ x: 140, y: 40, width: 12, height: 12 }, WHITE)],
      WIDTH,
      HEIGHT,
    )
    expect(judge(seenOf(glass), [glassPanel]).same).toBe(false)
    expect(judge(seenOf(glass, { behind: [255, 255, 255] }), [glassPanel]).same).toBe(true)
  })

  it('drops imperceptible specks via withoutUnseen while preserving visible small or large layers', () => {
    const specked = seenOf(drawGraphics(ck, [panel, speck], WIDTH, HEIGHT))
    const pruned = withoutUnseen(specked, [panel, speck], [16_000, 4], undefined)
    expect(pruned?.layers).toEqual([panel])
    expect(pruned?.judged.same).toBe(true)

    const large = seenOf(drawGraphics(ck, [panel, badge], WIDTH, HEIGHT))
    expect(withoutUnseen(large, [panel, badge], [14_400, 1600], undefined)).toBeNull()

    const mark = ellipse({ x: 140, y: 40, width: 8, height: 8 }, INK)
    const marked = seenOf(drawGraphics(ck, [panel, mark], WIDTH, HEIGHT))
    expect(withoutUnseen(marked, [panel, mark], [16_000, 50], undefined)).toBeNull()
  })
})
