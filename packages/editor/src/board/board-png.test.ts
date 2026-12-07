import { describe, expect, it } from 'vitest'

import { pictureAsPng } from './board-png.ts'

describe('pictureAsPng', () => {
  it('gives a PNG’s own bytes back', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
    expect(await pictureAsPng(png)).toBe(png)
  })
})
