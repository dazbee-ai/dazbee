import { describe, expect, it, vi } from 'vitest'

import { loadCanvasKit } from '@dazbee/renderer/node'

import { heapGrowth } from '../canvas/test-images.ts'
import { pictureAsPng } from './board-png.ts'

// The Board loads CanvasKit from the app's files; in Node, from the package's.
vi.mock('../vendor.ts', () => ({ loadCanvasKit }))

const ck = await loadCanvasKit()

describe('pictureAsPng', () => {
  it('gives a PNG’s own bytes back', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
    expect(await pictureAsPng(png)).toBe(png)
  })

  it('frees the memory each picture is drawn in', async () => {
    const surface = ck.MakeSurface(1024, 1024)
    if (!surface) throw new Error('no surface')
    surface.getCanvas().clear(ck.Color(200, 40, 40, 1))
    const snapshot = surface.makeImageSnapshot()
    const jpeg = snapshot.encodeToBytes(ck.ImageFormat.JPEG, 90)
    snapshot.delete()
    surface.dispose()
    if (!jpeg) throw new Error('no JPEG')
    // Each picture is drawn on 1024 × 1024 × 4 bytes: 40 pictures would keep 168 MB if they were not freed.
    expect(await heapGrowth(() => pictureAsPng(jpeg), 40)).toBeLessThan(16_000_000)
  })
})
