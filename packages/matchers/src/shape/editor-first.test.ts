import { describe, expect, it } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'

import { drawGraphics } from './draw-layers.ts'
import { matchShapesOf } from './match-shapes.ts'
import { expectBox, expectColour, flatFill, graphicsIn, onlyOne, painted } from './test-matching.ts'
import { ellipse, graphic, rectangle, stroked } from './test-pieces.ts'

const ck = await loadCanvasKit()

describe('Editor-First regressions (hairlines, flush & inset borders, crisp backdrops, 3D rejection)', () => {
  it('rebuilds a 3×70 grey vertical hairline as an editable line named "Grey line", never an oval', () => {
    const hairline = painted(3, 70, (x) => (x === 1 ? [140, 140, 140, 210] : [140, 140, 140, 40]))
    const layer = onlyOne(graphicsIn(matchShapesOf(ck, hairline, {})))
    expect(layer.props.shape.kind).toBe('line')
    expect(layer.name).toBe('Grey line')
    expect(layer.props.strokes).toHaveLength(1)
  })

  it('rebuilds a flush-bordered circle and pill as single stroked primitives with zero rim confetti', () => {
    const circle = drawGraphics(
      ck,
      [stroked({ kind: 'ellipse' }, { x: 10, y: 10, width: 160, height: 160 }, '#F0E4C4FF', 3, '#5C1B21FF')],
      180,
      180,
    )
    const cLayer = onlyOne(graphicsIn(matchShapesOf(ck, circle, {})))
    expect(cLayer.props.shape.kind).toBe('ellipse')
    expect(cLayer.props.strokes).toHaveLength(1)
    expectColour(flatFill(cLayer).color, '#5C1B21FF')

    const pill = drawGraphics(
      ck,
      [
        stroked(
          { kind: 'rect', cornerRadius: 32 },
          { x: 10, y: 12, width: 260, height: 64 },
          '#F5E8C8FF',
          3,
          '#5C1B21FF',
        ),
      ],
      280,
      88,
    )
    const pLayer = onlyOne(graphicsIn(matchShapesOf(ck, pill, {})))
    expect(pLayer.props.shape.kind).toBe('rect')
    expect(pLayer.props.strokes).toHaveLength(1)
    expectColour(flatFill(pLayer).color, '#5C1B21FF')
  })

  it('rebuilds an inset-bordered rounded offer panel as 2 editable rounded rectangles (card + inset frame)', () => {
    const card = drawGraphics(
      ck,
      [
        graphic(
          { kind: 'rect', cornerRadius: 48 },
          { x: 6, y: 6, width: 320, height: 128 },
          {
            fill: {
              type: 'radial',
              center: { x: 0.5, y: 0.5 },
              radius: 0.8,
              stops: [
                { offset: 0, color: '#FCF6E2FF' },
                { offset: 1, color: '#F2E8CAFF' },
              ],
            },
          },
        ),
        stroked({ kind: 'rect', cornerRadius: 40 }, { x: 14, y: 14, width: 304, height: 112 }, '#263D25FF', 2),
      ],
      332,
      140,
    )
    const layers = graphicsIn(matchShapesOf(ck, card, {}))
    expect(layers).toHaveLength(2)
    expect(layers.map((l) => l.props.shape.kind)).toEqual(['rect', 'rect'])
    expect(layers[0]?.props.fills).toHaveLength(1)
    expect(layers[1]?.props.fills).toEqual([])
    expect(layers[1]?.props.strokes).toHaveLength(1)
    expect(layers[0]).toBeDefined()
    expect(layers[1]).toBeDefined()
    if (layers[0] && layers[1]) {
      expectBox(layers[0], { x: 6, y: 6, width: 320, height: 128 }, 1.5)
      expectBox(layers[1], { x: 14, y: 14, width: 304, height: 112 }, 2)
    }
  })

  it('peels a crisp circle and accent arc off a solid backdrop as clean editable layers', () => {
    const bg = drawGraphics(
      ck,
      [
        rectangle({ x: 0, y: 0, width: 320, height: 320 }, '#FFE604FF'),
        ellipse({ x: 90, y: 80, width: 150, height: 150 }, '#FFEF69FF'),
        rectangle({ x: 0, y: 200, width: 48, height: 18 }, '#0055CCFF', 8),
      ],
      320,
      320,
    )
    const layers = graphicsIn(matchShapesOf(ck, bg, {}))
    expect(layers.length).toBeGreaterThanOrEqual(3)
    expect(layers.length).toBeLessThanOrEqual(4)
    expect(layers[0]?.props.shape.kind).toBe('rect')
    expect(layers.some((l) => l.props.shape.kind === 'ellipse')).toBe(true)
  })

  it('keeps a 3D frosted-sphere studio backdrop as a picture rather than posterizing or flattening it', () => {
    const mintSphere = painted(260, 260, (x, y) => {
      const dx = (x - 134) / 86
      const dy = (y - 120) / 86
      const r2 = dx * dx + dy * dy
      // Soft studio backdrop gradient (bright bottom-left to mint top-right)
      let r = 248 - (x / 260) * 44 - ((260 - y) / 260) * 14
      let g = 254 - (x / 260) * 6
      let b = 250 - (x / 260) * 20
      // Soft 3D frosted sphere with asymmetric specular lobe + soft blurred contact shadow
      const sphereMask = Math.max(0, Math.min(1, (1.06 - Math.sqrt(r2)) / 0.14))
      if (sphereMask > 0) {
        const z = Math.sqrt(Math.max(0, 1 - Math.min(1, r2)))
        const spec = Math.exp(-(((dx + 0.35) ** 2 + (dy + 0.3) ** 2) / 0.22))
        const rimDark = Math.max(0, dx * 0.6 + dy * 0.5) * (1 - z)
        r += sphereMask * (34 * spec - 28 * rimDark)
        g += sphereMask * (12 * spec - 16 * rimDark)
        b += sphereMask * (18 * spec - 20 * rimDark)
      }
      const shadow = Math.exp(-(((dx - 0.12) / 0.65) ** 2 + ((dy - 0.96) / 0.22) ** 2))
      r -= 44 * shadow
      g -= 24 * shadow
      b -= 28 * shadow
      return [
        Math.max(0, Math.min(255, Math.round(r))),
        Math.max(0, Math.min(255, Math.round(g))),
        Math.max(0, Math.min(255, Math.round(b))),
        255,
      ]
    })
    const answer = matchShapesOf(ck, mintSphere, {})
    expect(answer.kind).toBe('picture')
  })

  it('converts a deep dark smooth burgundy gradient backdrop to a single editable gradient rect', () => {
    const burgundy = painted(200, 300, (x, y) => {
      const dx = (x - 115) / 160
      const dy = (y - 165) / 210
      const t = Math.min(1, Math.hypot(dx, dy))
      return [Math.round(52 + 34 * t), Math.round(3 + 8 * t), Math.round(6 + 10 * t), 255]
    })
    const layer = onlyOne(graphicsIn(matchShapesOf(ck, burgundy, {})))
    expect(layer.props.shape.kind).toBe('rect')
    expect(layer.props.fills[0]?.type).not.toBe('solid')
  })

  it('converts a high-frequency black-and-yellow checkerboard strip into 2 clean editable layers', () => {
    const squares = [rectangle({ x: 0, y: 0, width: 320, height: 48 }, '#0A0A0AFF')]
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 20; col++) {
        if ((row + col) % 2 === 1) {
          squares.push(rectangle({ x: col * 16, y: row * 16, width: 16, height: 16 }, '#FAD408FF'))
        }
      }
    }
    const strip = drawGraphics(ck, squares, 320, 48)
    const layers = graphicsIn(matchShapesOf(ck, strip, {}))
    expect(layers).toHaveLength(2)
    expect(layers[0]?.props.shape.kind).toBe('rect')
    expect(layers[1]?.props.shape.kind).toBe('path')
  })

  it('fits a non-monotonic 3-stop vertical gradient on a top-lit circle peeled off a gradient backdrop', () => {
    const backdrop = drawGraphics(
      ck,
      [
        graphic(
          { kind: 'rect', cornerRadius: 0 },
          { x: 0, y: 0, width: 320, height: 320 },
          {
            fill: {
              type: 'linear',
              from: { x: 0, y: 0 },
              to: { x: 1, y: 1 },
              stops: [
                { offset: 0, color: '#123161FF' },
                { offset: 1, color: '#031D45FF' },
              ],
            },
          },
        ),
        graphic(
          { kind: 'ellipse' },
          { x: 60, y: 60, width: 200, height: 200 },
          {
            fill: {
              type: 'linear',
              from: { x: 0.5, y: 0 },
              to: { x: 0.5, y: 1 },
              stops: [
                { offset: 0, color: '#1A4994FF' },
                { offset: 0.16, color: '#B9DCFEFF' },
                { offset: 1, color: '#6E9BD4FF' },
              ],
            },
          },
        ),
      ],
      320,
      320,
    )
    const layers = graphicsIn(matchShapesOf(ck, backdrop, {}))
    expect(layers).toHaveLength(2)
    expect(layers[0]?.props.shape.kind).toBe('rect')
    expect(layers[1]?.props.shape.kind).toBe('ellipse')
    const discFill = layers[1]?.props.fills[0]
    expect(discFill?.type).toBe('linear')
    if (discFill?.type === 'linear') {
      expect(discFill.stops).toHaveLength(3)
      expect(Math.abs(discFill.to.y - discFill.from.y)).toBeGreaterThan(0.8)
    }
  })

  it('rebuilds a white outlined icon with a tight dark drop shadow as 1 crisp white path + native dropShadow', () => {
    const base = [
      stroked({ kind: 'rect', cornerRadius: 10 }, { x: 10, y: 12, width: 42, height: 56 }, '#FFFFFFFF', 4),
      rectangle({ x: 24, y: 6, width: 14, height: 6 }, '#FFFFFFFF', 1),
    ]
    const shadowedLayers = base.map((l) => ({
      ...l,
      props: {
        ...l.props,
        effects: [{ type: 'dropShadow' as const, x: 0, y: 1, blur: 1.8, spread: 0.5, color: '#000000CC' }],
      },
    }))
    const icon = drawGraphics(ck, shadowedLayers, 62, 80)
    const layer = onlyOne(graphicsIn(matchShapesOf(ck, icon, {})))
    expect(layer.props.shape.kind).toBe('path')
    expect(layer.props.effects?.some((e) => e.type === 'dropShadow')).toBe(true)
  })

  it('converts a black rounded pill with a 1-2 px baked white bottom rim into 2 clean rounded rects without path slivers', () => {
    const pill = drawGraphics(
      ck,
      [
        rectangle({ x: 4, y: 6, width: 252, height: 48 }, '#FFFFFFFF', 24),
        rectangle({ x: 4, y: 4, width: 252, height: 48 }, '#050506FF', 24),
      ],
      260,
      58,
    )
    const standalone = graphicsIn(matchShapesOf(ck, pill, {}))
    expect(standalone).toHaveLength(2)
    expect(standalone.map((l) => l.props.shape.kind)).toEqual(['rect', 'rect'])

    const withBehind = graphicsIn(matchShapesOf(ck, pill, {}, { behind: [255, 255, 255] }))
    expect(withBehind.length).toBeGreaterThanOrEqual(1)
    expect(withBehind.every((l) => l.props.shape.kind === 'rect')).toBe(true)
  })

  it('converts a full-canvas black banner with an asymmetric 5-8 px white border into 2 clean rects', () => {
    const banner = drawGraphics(
      ck,
      [
        rectangle({ x: 0, y: 0, width: 260, height: 72 }, '#E4F1FEFF'),
        rectangle({ x: 7, y: 6, width: 248, height: 60 }, '#050506FF'),
      ],
      260,
      72,
    )
    const layers = graphicsIn(matchShapesOf(ck, banner, {}))
    expect(layers).toHaveLength(2)
    expect(layers.map((l) => l.props.shape.kind)).toEqual(['rect', 'rect'])
  })

  it('preserves thin 1 px spokes on a small multi-hole wheel icon without unsharp-mask bloat', () => {
    const cx = 32.5
    const cy = 32.5
    const spokes = [stroked({ kind: 'ellipse' }, { x: 6, y: 6, width: 53, height: 53 }, '#F4ECD6FF', 4)]
    for (let i = 0; i < 6; i++) {
      const deg = i * 30
      spokes.push(
        graphic(
          { kind: 'rect', cornerRadius: 0 },
          { x: cx - 24, y: cy - 0.7, width: 48, height: 1.4, rotation: deg },
          { fill: { type: 'solid', color: '#F4ECD6FF' } },
        ),
      )
    }
    const wheel = drawGraphics(ck, spokes, 65, 65)
    const layer = onlyOne(graphicsIn(matchShapesOf(ck, wheel, {})))
    expect(layer.props.shape.kind).toBe('path')
  })

  it('keeps an opaque thin-stroke 46x32 outline icon at full opacity without washing out on AA edges', () => {
    const outline = drawGraphics(
      ck,
      [
        stroked(
          {
            kind: 'path',
            d: 'M4 25 L14 14 L18 18 L24 6 L31 19 L35 14 L42 25 Z',
            fillRule: 'nonzero',
            drawnIn: { width: 46, height: 32 },
          },
          { x: 0, y: 0, width: 46, height: 32 },
          '#423026FF',
          2,
        ),
      ],
      46,
      32,
    )
    const layer = onlyOne(graphicsIn(matchShapesOf(ck, outline, {})))
    expect(layer.props.shape.kind).toBe('path')
    expect(layer.props.fills[0]?.opacity ?? 1).toBeGreaterThanOrEqual(0.97)
  })

  it('does not bleed the base layer under disjoint floating accents on a multi-colour graphic', () => {
    const graphicWithRays = drawGraphics(
      ck,
      [
        graphic(
          { kind: 'ellipse' },
          { x: 46, y: 40, width: 68, height: 68 },
          { fill: { type: 'solid', color: '#F5B815FF' } },
        ),
        rectangle({ x: 64, y: 102, width: 32, height: 22 }, '#3B6E9CFF', 6),
        rectangle({ x: 76, y: 8, width: 8, height: 20 }, '#101418FF', 3),
        rectangle({ x: 10, y: 70, width: 20, height: 8 }, '#101418FF', 3),
        rectangle({ x: 130, y: 70, width: 20, height: 8 }, '#101418FF', 3),
      ],
      160,
      136,
    )
    const layers = graphicsIn(matchShapesOf(ck, graphicWithRays, {}))
    expect(layers.length).toBeGreaterThanOrEqual(3)
    const yellow = layers.find((l) => l.props.fills[0]?.type === 'solid' && l.props.fills[0].color.startsWith('#F'))
    expect(yellow).toBeDefined()
    // Yellow base must NOT stretch out to cover the floating left/right/top rays
    expect(yellow?.props.x ?? 0).toBeGreaterThan(36)
    expect(yellow?.props.y ?? 0).toBeGreaterThan(30)
  })

  it('recovers a compact high-contrast 3rd accent on a clean 2-colour flat graphic', () => {
    const chart = drawGraphics(
      ck,
      [
        rectangle({ x: 10, y: 40, width: 28, height: 34 }, '#468DE1FF', 2),
        rectangle({ x: 46, y: 20, width: 28, height: 54 }, '#1963C5FF', 2),
        rectangle({ x: 82, y: 6, width: 28, height: 68 }, '#1963C5FF', 2),
        rectangle({ x: 0, y: 84, width: 6, height: 6 }, '#0C213FFF', 1),
      ],
      120,
      90,
    )
    const layers = graphicsIn(matchShapesOf(ck, chart, {}))
    expect(layers.length).toBeGreaterThanOrEqual(3)
  })
})
