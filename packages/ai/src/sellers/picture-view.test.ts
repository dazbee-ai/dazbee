import { describe, expect, it } from 'vitest'

import { readImageHeader } from '@dazbee/schema'

import { canvasKitGrowth, pngOf } from '../test-ai.ts'
import { fittedSize, viewedPicture } from './picture-view.ts'

describe('fittedSize', () => {
  it('shrinks the longer side to the view’s side and keeps the ratio', () => {
    expect(fittedSize({ width: 2048, height: 1024 }, 512)).toEqual({ width: 512, height: 256 })
    expect(fittedSize({ width: 1080, height: 1350 }, 1024)).toEqual({ width: 819, height: 1024 })
  })

  it('leaves a picture that already fits as it is', () => {
    expect(fittedSize({ width: 400, height: 300 }, 512)).toEqual({ width: 400, height: 300 })
  })
})

describe('viewedPicture', () => {
  it('sends a picture that fits, or one it can’t read, as the bytes it is', async () => {
    const small = await pngOf(400, 300, [200, 120, 40, 255])
    expect(await viewedPicture(small, { side: 512, detail: 'low' })).toBe(small)
    const unread = new Uint8Array([1, 2, 3])
    expect(await viewedPicture(unread, { side: 512, detail: 'low' })).toBe(unread)
  })

  it('sends a bigger picture as a JPEG copy that fits the side', async () => {
    const big = await pngOf(2048, 1024, [200, 120, 40, 255], { quarter: true })
    const header = readImageHeader(await viewedPicture(big, { side: 1024, detail: 'high' }))
    expect(header).toMatchObject({ contentType: 'image/jpeg', width: 1024, height: 512 })
  })

  it('frees the memory each copy is drawn in', async () => {
    const big = await pngOf(2048, 2048, [200, 120, 40, 255])
    expect(await canvasKitGrowth(() => viewedPicture(big, { side: 1024, detail: 'high' }), 30)).toBeLessThan(16_000_000)
  })
})
