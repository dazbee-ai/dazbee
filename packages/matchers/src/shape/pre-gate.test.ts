import { describe, expect, it } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'

import { drawGraphics } from './draw-layers.ts'
import { preGate } from './pre-gate.ts'
import { halftone, painted } from './test-matching.ts'
import { graphic, hiding, noise, rectangle, SUNSET } from './test-pieces.ts'

const ck = await loadCanvasKit()

describe('preGate', () => {
  it('passes flat fills and smooth two-stop gradients', () => {
    const flat = drawGraphics(ck, [rectangle({ x: 10, y: 10, width: 180, height: 100 }, '#2563EBFF', 16)], 200, 120)
    expect(preGate(flat).rejected).toBe(false)

    const grad = drawGraphics(
      ck,
      [graphic({ kind: 'rect', cornerRadius: 0 }, { x: 0, y: 0, width: 240, height: 160 }, { fill: SUNSET })],
      240,
      160,
    )
    expect(preGate(grad).rejected).toBe(false)
  })

  it('rejects random noise and high-frequency halftone patterns before tracing', () => {
    const noisy = drawGraphics(ck, noise(), 90, 90)
    expect(preGate(noisy).rejected).toBe(true)

    expect(preGate(halftone()).rejected).toBe(true)
  })

  it('ignores occluded hidden pixels when counting colour bins and texture', () => {
    // Clean blue card with a noisy patch hidden under another layer
    const piece = painted(160, 120, (x, y) => {
      if (x >= 40 && x < 120 && y >= 20 && y < 100) {
        return [(x * 73 + y * 29) % 255, (x * 41 + y * 97) % 255, (x * 19 + y * 53) % 255, 255]
      }
      return [37, 99, 235, 255]
    })
    expect(preGate(piece).rejected).toBe(true)
    const hidden = hiding({ x: 38, y: 18, width: 84, height: 84 }, 160, 120)
    expect(preGate(piece, hidden).rejected).toBe(false)
  })
})
