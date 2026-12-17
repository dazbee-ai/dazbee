import { describe, expect, it } from 'vitest'

import { heapGrowth, png } from '../test-files.ts'
import { makeThumbnail } from './thumbnails.ts'

describe('makeThumbnail', () => {
  it('frees the memory each thumbnail is drawn in', async () => {
    const photo = png(320, 320, 'photo')
    // A picture's and a sound's thumbnail, each drawn on 320 × 320 × 4 bytes: 200 of each would keep 164 MB if they
    // were not freed.
    const drawn = async () => {
      await makeThumbnail(photo, 'image/png')
      await makeThumbnail(new Uint8Array(), 'audio/mpeg')
    }
    expect(await heapGrowth(drawn, 200)).toBeLessThan(16_000_000)
  })
})
