import { describe, expect, it } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'

import { drawGraphics } from './draw-layers.ts'
import { matchShapesOf } from './match-shapes.ts'
import { expectBox, expectColour, flatFill, graphicsIn, onlyOne, painted } from './test-matching.ts'
import { graphic, rectangle, stroked } from './test-pieces.ts'

const ck = await loadCanvasKit()

describe('Editor-First regressions', () => {
  it('rebuilds a 3×70 grey vertical hairline as an editable line named "Grey line", never an oval', () => {
    const hairline = painted(3, 70, (x) => (x === 1 ? [140, 140, 140, 210] : [140, 140, 140, 40]))
    const layer = onlyOne(graphicsIn(matchShapesOf(ck, hairline, {})))
    expect(layer.props.shape.kind).toBe('line')
    expect(layer.name).toBe('Grey line')
    expect(layer.props.strokes).toHaveLength(1)
  })

  it('rebuilds a flush-bordered circle as a single stroked primitive with zero rim confetti', () => {
    const circle = drawGraphics(
      ck,
      [stroked({ kind: 'ellipse' }, { x: 10, y: 10, width: 160, height: 160 }, '#F0E4C4FF', 3, '#5C1B21FF')],
      180,
      180,
    )
    const layer = onlyOne(graphicsIn(matchShapesOf(ck, circle, {})))
    expect(layer.props.shape.kind).toBe('ellipse')
    expect(layer.props.strokes).toHaveLength(1)
    expectColour(flatFill(layer).color, '#5C1B21FF')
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
    if (layers[0] && layers[1]) {
      expectBox(layers[0], { x: 6, y: 6, width: 320, height: 128 }, 1.5)
      expectBox(layers[1], { x: 14, y: 14, width: 304, height: 112 }, 2)
    }
  })

  it('keeps a 3D frosted-sphere backdrop as a picture and converts a smooth dark gradient to one gradient rect', () => {
    const mintSphere = painted(260, 260, (x, y) => {
      const dx = (x - 134) / 86
      const dy = (y - 120) / 86
      const r2 = dx * dx + dy * dy
      let r = 248 - (x / 260) * 44 - ((260 - y) / 260) * 14
      let g = 254 - (x / 260) * 6
      let b = 250 - (x / 260) * 20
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
    expect(matchShapesOf(ck, mintSphere, {}).kind).toBe('picture')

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

  it('preserves thin 1 px spokes and keeps opaque thin-stroke outline icons at full opacity', () => {
    const cx = 32.5
    const cy = 32.5
    const spokes = [stroked({ kind: 'ellipse' }, { x: 6, y: 6, width: 53, height: 53 }, '#F4ECD6FF', 4)]
    for (let i = 0; i < 6; i++) {
      spokes.push(
        graphic(
          { kind: 'rect', cornerRadius: 0 },
          { x: cx - 24, y: cy - 0.7, width: 48, height: 1.4, rotation: i * 30 },
          { fill: { type: 'solid', color: '#F4ECD6FF' } },
        ),
      )
    }
    const wheelLayer = onlyOne(graphicsIn(matchShapesOf(ck, drawGraphics(ck, spokes, 65, 65), {})))
    expect(wheelLayer.props.shape.kind).toBe('path')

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
    const outlineLayer = onlyOne(graphicsIn(matchShapesOf(ck, outline, {})))
    expect(outlineLayer.props.shape.kind).toBe('path')
    expect(outlineLayer.props.fills[0]?.opacity ?? 1).toBeGreaterThanOrEqual(0.97)
  })

  it('avoids base-layer bleed under disjoint floating accents and recovers compact 3rd accents', () => {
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
    const rayLayers = graphicsIn(matchShapesOf(ck, graphicWithRays, {}))
    expect(rayLayers.length).toBeGreaterThanOrEqual(3)
    const yellow = rayLayers.find((l) => l.props.fills[0]?.type === 'solid' && l.props.fills[0].color.startsWith('#F'))
    expect(yellow).toBeDefined()
    expect(yellow?.props.x ?? 0).toBeGreaterThan(36)
    expect(yellow?.props.y ?? 0).toBeGreaterThan(30)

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
    expect(graphicsIn(matchShapesOf(ck, chart, {})).length).toBeGreaterThanOrEqual(3)
  })
})
