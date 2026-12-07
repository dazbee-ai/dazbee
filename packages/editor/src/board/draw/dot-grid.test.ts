import { describe, expect, it } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'

import { dotGridPainter } from './dot-grid.ts'

const ck = await loadCanvasKit()

describe('dotGridPainter', () => {
  it('draws a dot at each grid point and nothing between them', () => {
    const painter = dotGridPainter(ck)
    if (!painter) throw new Error('no dot grid shader')
    const surface = ck.MakeSurface(60, 40)
    if (!surface) throw new Error('no surface')
    const c = surface.getCanvas()
    c.clear(ck.TRANSPARENT)
    painter.draw(c, { step: 20, x: 5.5, y: 5.5 }, ck.Color(255, 0, 0, 1), 1, 60, 40)
    const image = surface.makeImageSnapshot()
    const info = {
      width: 1,
      height: 1,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB,
    }
    const at = (x: number, y: number) => [...(image.readPixels(x, y, info) ?? [])]
    expect(at(5, 5)).toEqual([255, 0, 0, 255])
    expect(at(25, 25)).toEqual([255, 0, 0, 255])
    expect(at(45, 5)).toEqual([255, 0, 0, 255])
    expect(at(15, 15)[3]).toBe(0)
    expect(at(10, 5)[3]).toBe(0)
    image.delete()
    surface.delete()
    painter.delete()
  })
})
