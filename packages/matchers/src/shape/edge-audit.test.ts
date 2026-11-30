import { describe, expect, it } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'

import { drawGraphics } from './draw-layers.ts'
import { auditEdgesAndFidelity } from './edge-audit.ts'
import { painted } from './test-matching.ts'
import { graphic, rectangle, stroked } from './test-pieces.ts'

const ck = await loadCanvasKit()

describe('auditEdgesAndFidelity', () => {
  it('passes an exact match of a smooth gradient card', () => {
    const smooth = painted(200, 160, (x, y) => {
      const t = (x + y) / 360
      return [Math.round(230 + 20 * t), Math.round(215 + 22 * t), Math.round(195 + 25 * t), 255]
    })
    const audit = auditEdgesAndFidelity(smooth, smooth, { isSingleFullBg: true })
    expect(audit.ok).toBe(true)
    expect(audit.spuriousPx).toBe(0)
    expect(audit.missingMaxBlob).toBe(0)
  })

  it('rejects a posterized blotch (spurious step edge inside a smooth region)', () => {
    // Smooth warm cream gradient from left (230,214,196) to right (248,238,224)
    const smooth = painted(200, 200, (x) => {
      const t = x / 199
      return [Math.round(230 + 18 * t), Math.round(214 + 24 * t), Math.round(196 + 28 * t), 255]
    })
    // Posterized rebuild introducing a sharp step seam down the middle (like a ragged blotch)
    const blotched = painted(200, 200, (x) => (x < 90 ? [226, 208, 188, 255] : [246, 236, 222, 255]))
    const audit = auditEdgesAndFidelity(smooth, blotched)
    expect(audit.ok).toBe(false)
    expect(audit.reason).toContain('spuriousEdge')
  })

  it('rejects a rebuild that erases a crisp thin inset border', () => {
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
    const audit = auditEdgesAndFidelity(cardWithInset, erasedBorder)
    expect(audit.ok).toBe(false)
    expect(audit.reason).toContain('missingEdge')
  })

  it('rejects flattening a 3D shaded sphere backdrop into a plain fill', () => {
    // Smooth Gaussian 3D frosted sphere highlight + soft ground shadow (zero sharp edges -> isolates shadedSurface guard)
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
    const flattened = drawGraphics(
      ck,
      [
        graphic(
          { kind: 'rect', cornerRadius: 0 },
          { x: 0, y: 0, width: 240, height: 240 },
          { fill: { type: 'solid', color: '#C4EEE0FF' } },
        ),
      ],
      240,
      240,
    )
    const audit = auditEdgesAndFidelity(mintSphere, flattened, { isSingleFullBg: true })
    expect(audit.ok).toBe(false)
    expect(audit.reason).toContain('shadedSurface')
  })
})
