import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'
import { type MatchAnswer, MatchJob, type Paint, type Rgb } from '@dazbee/schema'

import { looksSame } from '../looks-same/rule.ts'
import { drawGraphics, type ShapeLayer } from './draw-layers.ts'
import { matchShapes, matchShapesOf, SHAPE_STEPS, type ShapeStep } from './match-shapes.ts'
import { hexRgb } from './parts/colour.ts'
import {
  type Box,
  dashes,
  dashesAcross,
  expectBox,
  expectColour,
  flatFill,
  type Graphic,
  graphicsIn,
  halftone,
  HEIGHT,
  matched,
  matchedAsOne,
  onlyOne,
  painted,
  rebuilt,
  rebuiltAsOne,
  rimmed,
  WIDTH,
} from './test-matching.ts'
import {
  decodePng,
  ellipse,
  graphic,
  hiding,
  noise,
  pngBase64,
  rectangle,
  shadowed,
  stroked,
  SUNSET,
} from './test-pieces.ts'

const ck = await loadCanvasKit()
const BLUE = '#2563EBFF'
const CORAL = '#F2765AFF'
const GREEN = '#16A34AFF'
const RED = '#DC2626FF'
const INK = '#111827FF'
const NAVY = '#15224AFF'
const WHITE = '#FFFFFFFF'
const PAINT_RED = [220, 38, 38, 255] as const
const PAINT_BLUE = [37, 99, 235, 255] as const
const CLEAR = [0, 0, 0, 0] as const

const hides = (box: Box): Uint8Array => hiding(box, WIDTH, HEIGHT)

const bitsOf = (hidden: Uint8Array): string => {
  const bits = new Uint8Array(Math.ceil(hidden.length / 8))
  hidden.forEach((covered, i) => {
    if (covered) bits[i >> 3] = (bits[i >> 3] ?? 0) | (128 >> (i & 7))
  })
  return Buffer.from(bits).toString('base64')
}

const expectSquareCorners = (layer: Graphic) => {
  if (layer.props.shape.kind !== 'rect') throw new Error(`a ${layer.props.shape.kind}`)
  expect(layer.props.shape.cornerRadius).toBe(0)
  expect((layer.props.shape.corners ?? []).filter((radius) => radius !== 0)).toEqual([])
}

const panelBox = { x: 20, y: 20, width: 160, height: 100 }
const panel = rectangle(panelBox, BLUE, 12)
const pillBox = { x: 40, y: 40, width: 140, height: 48 }
const pill = rectangle(pillBox, GREEN, 24)
const badgeBox = { x: 80, y: 50, width: 40, height: 40 }
const badge = rectangle(badgeBox, INK)
const glass = [
  graphic({ kind: 'rect', cornerRadius: 12 }, panelBox, { fill: { type: 'solid', color: WHITE, opacity: 0.5 } }),
  ellipse({ x: 140, y: 40, width: 12, height: 12 }, WHITE),
]
const bumpedCard = [
  stroked({ kind: 'rect', cornerRadius: 0 }, { x: 30, y: 40, width: 240, height: 160 }, NAVY, 10, WHITE),
  rectangle({ x: 120, y: 37, width: 30, height: 3 }, NAVY),
]

describe('matchShapes job entry', () => {
  const picture = drawGraphics(
    ck,
    [
      rectangle({ x: 20, y: 20, width: 160, height: 100 }, BLUE, 12),
      ellipse({ x: 240, y: 30, width: 80, height: 80 }, '#F0765EFF'),
    ],
    360,
    140,
  )
  const job = (fields: Partial<MatchJob> = {}): MatchJob =>
    MatchJob.parse({
      picture: pngBase64(ck, picture),
      pieces: [{ kind: 'shape', rect: { x: 220, y: 10, width: 120, height: 120 } }],
      kit: { colors: { accent: CORAL }, fonts: {}, textStyles: [] },
      ...fields,
    })
  const answerOf = (matchJob: MatchJob, step?: (step: ShapeStep) => void): MatchAnswer => {
    const [piece] = matchJob.pieces
    if (!piece) throw new Error('no piece')
    return matchShapes(ck, matchJob, piece, step)
  }

  it('crops piece rect, preserves sampled colour without brand-kit binding, and reports steps in order', () => {
    const steps: ShapeStep[] = []
    const disc = onlyOne(graphicsIn(answerOf(job(), (step) => steps.push(step))))
    expect(disc.props.shape.kind).toBe('ellipse')
    expectBox(disc, { x: 20, y: 20, width: 80, height: 80 })
    expect(disc.bindings).toBeUndefined()
    expectColour(flatFill(disc).color, '#F0765EFF')
    expect(steps).toEqual(['patches', 'graphics', 'judging'])
  })

  it('honours job hidden bitmask and first background colour for transparent pieces', () => {
    const framed = drawGraphics(ck, [panel, badge], WIDTH, HEIGHT)
    const whole = {
      picture: pngBase64(ck, framed),
      pieces: [{ kind: 'shape' as const, rect: { x: 0, y: 0, width: WIDTH, height: HEIGHT } }],
    }
    const only = onlyOne(graphicsIn(answerOf(job({ ...whole, hidden: bitsOf(hides(badgeBox)) }))))
    expectBox(only, panelBox)
    expectColour(flatFill(only).color, BLUE)

    const seen = {
      picture: pngBase64(ck, drawGraphics(ck, glass, WIDTH, HEIGHT)),
      pieces: [{ kind: 'shape' as const, rect: { x: 0, y: 0, width: WIDTH, height: HEIGHT } }],
    }
    expect(answerOf(job(seen))).toMatchObject({ kind: 'picture', why: 'looksDifferent' })
    expect(graphicsIn(answerOf(job({ ...seen, backgrounds: [[255, 255, 255]] })))).toHaveLength(1)
  })
})

describe('matchShapesOf', () => {
  it('rebuilds square, turned, rounded, and pill rectangles accurately with deterministic output', () => {
    const box = { x: 20, y: 20, width: 160, height: 100 }
    const rectPiece = drawGraphics(ck, [rectangle(box, BLUE)], WIDTH, HEIGHT)
    const first = matchShapesOf(ck, rectPiece, {})
    expect(matchShapesOf(ck, rectPiece, {})).toEqual(first)
    const layer = onlyOne(graphicsIn(first))
    expect(layer.props.shape.kind).toBe('rect')
    expectBox(layer, box)
    expect(layer.props.rotation).toBe(0)
    expect(flatFill(layer)).toEqual({ type: 'solid', color: BLUE })
    expect(layer.props.strokes).toEqual([])
    expect(first.scores).toEqual({ far: 0 })

    expectSquareCorners(matchedAsOne(painted(728, 90, () => PAINT_BLUE)))
    expectSquareCorners(rebuiltAsOne([rectangle({ x: 44, y: 50, width: 112, height: 40, rotation: 20 }, BLUE)]))

    const rounded = rebuiltAsOne([rectangle({ x: 30, y: 40, width: 333, height: 211 }, BLUE, 16)], {
      width: 400,
      height: 300,
    })
    if (rounded.props.shape.kind !== 'rect') throw new Error(`a ${rounded.props.shape.kind}`)
    expect(Math.abs(rounded.props.shape.cornerRadius - 16)).toBeLessThanOrEqual(1)
    expect(rounded.props.shape.corners).toBeUndefined()

    const pillLayer = rebuiltAsOne([pill])
    expectBox(pillLayer, pillBox)
    expect(pillLayer.props.shape.kind === 'rect' && Math.abs(pillLayer.props.shape.cornerRadius - 24)).toBeLessThan(1)
    expect(pillLayer.name).toBe('Green pill')
  })

  it('rebuilds each primitive kind (ellipse, turned rect, line, ring, polygon, star, path) and linear gradient', () => {
    const size = { width: 220, height: 200 }
    const box = { x: 25, y: 15, width: 170, height: 170 }
    const fill = { fill: { type: 'solid' as const, color: BLUE } }
    const tick = 'M10 55 L25 40 L42 57 L78 18 L92 32 L42 88 Z'
    const kinds: [string, ShapeLayer][] = [
      ['ellipse', ellipse(box, RED)],
      ['rect', rectangle({ x: 30, y: 55, width: 160, height: 80, rotation: -30 }, BLUE)],
      ['line', rectangle({ x: 15, y: 98, width: 190, height: 4 }, INK)],
      ['ellipse', stroked({ kind: 'ellipse' }, box, BLUE, 8)],
      ['polygon', graphic({ kind: 'polygon', sides: 6, cornerRadius: 0 }, box, fill)],
      ['star', graphic({ kind: 'star', points: 5, innerRadius: 0.382, cornerRadius: 0 }, box, fill)],
      [
        'path',
        graphic({ kind: 'path', d: tick, fillRule: 'nonzero', drawnIn: { width: 100, height: 100 } }, box, fill),
      ],
    ]
    for (const [kind, layer] of kinds) {
      expect(rebuiltAsOne([layer], size).props.shape.kind).toBe(kind)
    }

    const shaded = rebuiltAsOne([graphic({ kind: 'rect', cornerRadius: 0 }, box, { fill: SUNSET })], size)
    expect(shaded.props.fills.map((paint) => paint.type)).toEqual(['linear'])
  })

  it('recovers drop shadow and zero-offset glow effects onto the shape layer', () => {
    const shadowedLayer = rebuiltAsOne([shadowed(pill, { x: 0, y: 8, blur: 16, color: '#00000066' })], {
      width: 220,
      height: 140,
    })
    expectBox(shadowedLayer, pillBox)
    expectColour(flatFill(shadowedLayer).color, GREEN)
    const dropEffect = onlyOne(shadowedLayer.props.effects)
    if (dropEffect.type !== 'dropShadow') throw new Error(`a ${dropEffect.type} effect`)
    expect(Math.abs(dropEffect.x)).toBeLessThan(1.5)
    expect(Math.abs(dropEffect.y - 8)).toBeLessThan(1.5)
    expect(Math.abs(dropEffect.blur - 16)).toBeLessThan(4)
    for (const channel of hexRgb(dropEffect.color)) expect(channel).toBeLessThan(16)

    const glowLayer = rebuiltAsOne([shadowed(pill, { x: 0, y: 0, blur: 18, color: '#F59E0BCC' })], {
      width: 220,
      height: 128,
    })
    const [glowEffect] = glowLayer.props.effects
    if (glowEffect?.type !== 'dropShadow') throw new Error(`a ${glowEffect?.type} effect`)
    expect(Math.abs(glowEffect.x)).toBeLessThan(1)
    expect(Math.abs(glowEffect.y)).toBeLessThan(1)
    const [r, g, b] = hexRgb(glowEffect.color)
    expect(r).toBeGreaterThan(200)
    expect(g).toBeGreaterThan(130)
    expect(b).toBeLessThan(60)
  })

  it('rejects noise/halftone as tooManyParts at patches step and unmatchable/empty pieces as looksDifferent', () => {
    const noisy = matched(noise(), { width: 90, height: 90 })
    expect(noisy.answer).toEqual({ kind: 'picture', why: 'tooManyParts' })
    expect(noisy.steps).toEqual(['patches'])
    expect(matchShapesOf(ck, halftone(), {})).toEqual({ kind: 'picture', why: 'tooManyParts' })

    const hues = ['#FF0000FF', '#FFFF00FF', '#00FF00FF', '#00FFFFFF', '#0000FFFF', '#FF00FFFF', '#FF0000FF']
    const rainbow: Paint = {
      type: 'linear',
      from: { x: 0, y: 0 },
      to: { x: 1, y: 1 },
      stops: hues.map((color, i) => ({ offset: i / 6, color })),
    }
    const { answer: rainbowAnswer } = matched(
      [graphic({ kind: 'rect', cornerRadius: 0 }, { x: 10, y: 10, width: 180, height: 100 }, { fill: rainbow })],
      { height: 120 },
    )
    expect(rainbowAnswer).toMatchObject({ kind: 'picture', why: 'looksDifferent' })
    expect(rainbowAnswer.scores?.far).toBeGreaterThan(0.5)

    for (const empty of [
      painted(1, 1, () => PAINT_RED),
      painted(50, 50, () => CLEAR),
      painted(200, 100, () => [220, 38, 38, 20]),
    ])
      expect(matchShapesOf(ck, empty, {})).toEqual({ kind: 'picture', why: 'looksDifferent' })
  })

  it('handles hidden occlusions (badge, half-hidden disc, small block, and two-shade dashes)', () => {
    expect(rebuilt([panel, badge]).map((layer) => layer.name)).toEqual(['Blue rounded rectangle', 'Black rectangle'])
    const unoccluded = onlyOne(graphicsIn(matched([panel, badge], { around: { hidden: hides(badgeBox) } }).answer))
    expect(unoccluded.props.shape.kind).toBe('rect')
    expectBox(unoccluded, panelBox)
    expect(flatFill(unoccluded)).toEqual({ type: 'solid', color: BLUE })

    const block = { x: 100, y: 0, width: 100, height: HEIGHT }
    const blockHidden = hides(block)
    const { piece: discPiece, answer: discAnswer } = matched(
      [ellipse({ x: 40, y: 20, width: 100, height: 100 }, RED), rectangle(block, INK)],
      { around: { hidden: blockHidden } },
    )
    const discOnly = onlyOne(graphicsIn(discAnswer))
    expect(flatFill(discOnly)).toEqual({ type: 'solid', color: RED })
    const drawn = drawGraphics(ck, [discOnly], WIDTH, HEIGHT)
    const shown = new Uint8Array(drawn.pixels)
    blockHidden.forEach((covered, i) => {
      if (covered) shown.set(discPiece.pixels.subarray(i * 4, i * 4 + 4), i * 4)
    })
    expect(looksSame('shape', discPiece, { width: WIDTH, height: HEIGHT, pixels: shown }).scores.far).toBe(0)

    const blocked = painted(100, 40, (x, y) => (x >= 55 && x < 80 && y >= 12 && y < 28 ? PAINT_BLUE : PAINT_RED))
    const smallOnly = matchedAsOne(blocked, { hidden: hiding({ x: 50, y: 8, width: 35, height: 24 }, 100, 40) })
    expect(smallOnly.props.shape.kind).toBe('rect')
    expectBox(smallOnly, { x: 0, y: 0, width: 100, height: 40 })

    const { piece: dashPiece, hidden: dashHidden, behind, shades } = dashes()
    const dashAnswer = matchShapesOf(ck, dashPiece, {}, { behind, hidden: dashHidden })
    if (dashAnswer.kind !== 'layers') throw new Error(`a picture: ${dashAnswer.why}`)
    expect(dashesAcross(drawGraphics(ck, dashAnswer.layers, dashPiece.width, dashPiece.height))).toBe(
      dashesAcross(dashPiece),
    )
    const dashColours = graphicsIn(dashAnswer).map((layer) => hexRgb(flatFill(layer).color))
    for (const shade of shades)
      expect(dashColours.some((colour) => colour.every((v, i) => Math.abs(v - (shade[i] ?? 0)) <= 6))).toBe(true)
  })

  it('uses behind colour for transparent pieces, rimmed edges, and ground-mixed scalloped badges', () => {
    const overNone = matched(glass)
    expect(overNone.answer).toMatchObject({ kind: 'picture', why: 'looksDifferent' })
    expect(overNone.steps).toEqual(['patches', 'graphics', 'judging', 'graphics', 'judging'])
    expect(overNone.answer.scores?.far).toBeLessThan(0.015)

    const overWhite = onlyOne(graphicsIn(matched(glass, { around: { behind: [255, 255, 255] } }).answer))
    expect(overWhite.props.shape.kind).toBe('rect')
    expect(flatFill(overWhite).opacity).toBeCloseTo(0.5, 1)

    const rimmedOnly = matchedAsOne(rimmed(), { behind: [255, 255, 255] })
    expect(rimmedOnly.props.shape.kind).toBe('rect')
    expect(Math.abs(rimmedOnly.props.width - 200)).toBeLessThanOrEqual(1)
    expect(rimmedOnly.props.height).toBeGreaterThanOrEqual(60)
    expect(rimmedOnly.props.height).toBeLessThanOrEqual(62.5)
    const rimmedAlone = matchShapesOf(ck, rimmed(), {})
    const aloneKinds = rimmedAlone.kind === 'layers' ? graphicsIn(rimmedAlone).map((l) => l.props.shape.kind) : []
    expect(aloneKinds).not.toEqual(['rect'])

    const scalloped = decodePng(
      ck,
      readFileSync(join(import.meta.dirname, '..', '..', 'fixtures', 'shape', 'scalloped-badge.png')),
    )
    const ground: Rgb = [24, 55, 34]
    const scallopedAnswer = matchShapesOf(ck, scalloped, {}, { behind: ground })
    if (scallopedAnswer.kind !== 'layers') throw new Error(`a picture: ${scallopedAnswer.why}`)
    const scallopedLayers = scallopedAnswer.layers as ShapeLayer[]
    expect(scallopedLayers.map((l) => l.props.shape.kind)).toEqual(['path'])
    expect(
      looksSame('shape', scalloped, drawGraphics(ck, scallopedLayers, scalloped.width, scalloped.height)).same,
    ).toBe(true)
  })

  it('traces on second try for bumped borders and never binds brand-kit colours', () => {
    expect(SHAPE_STEPS).toEqual(['patches', 'graphics', 'judging'])
    const { answer, steps } = matched(bumpedCard, { width: 300, height: 240 })
    expect(steps).toEqual(['patches', 'graphics', 'judging', 'graphics', 'judging'])
    expect(answer.kind).toBe('layers')

    const kitLayer = rebuiltAsOne([rectangle(panelBox, '#1D6BEBFF', 12)], { colors: { primary: BLUE, accent: CORAL } })
    expect(kitLayer.bindings).toBeUndefined()
    expectColour(flatFill(kitLayer).color, '#1D6BEBFF')
  })
})
