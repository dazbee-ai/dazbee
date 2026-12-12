import { describe, expect, it, vi } from 'vitest'

import type { Editor } from '@dazbee/editor'

import { armsOnClick, type Placeable, placeAsset } from './place-asset.ts'

const PHOTO: Placeable = { id: 'p', name: 'Photo', width: 400, height: 200, contentType: 'image/png' }
const LOGO: Placeable = { ...PHOTO, id: 'l', name: 'Logo', contentType: 'image/svg+xml' }
const AUDIO: Placeable = {
  id: 'a',
  name: 'Theme',
  width: 0,
  height: 0,
  contentType: 'audio/mpeg',
  mediaKind: 'audio',
  durationMs: 2500,
}

describe('armsOnClick', () => {
  it('arms an image clicked with a mouse or a pen, to place with the next click or drag on a frame', () => {
    expect(armsOnClick(PHOTO, 'mouse', 1)).toBe(true)
    expect(armsOnClick(PHOTO, 'pen', 1)).toBe(true)
  })

  it('places at once from a key, which clicks with no pointer, a tap, or an SVG file', () => {
    expect(armsOnClick(PHOTO, 'mouse', 0)).toBe(false)
    expect(armsOnClick(PHOTO, null, 0)).toBe(false)
    expect(armsOnClick(PHOTO, 'touch', 1)).toBe(false)
    expect(armsOnClick(LOGO, 'mouse', 1)).toBe(false)
    expect(armsOnClick(AUDIO, 'mouse', 1)).toBe(false)
  })
})

describe('placeAsset', () => {
  it('assigns distinct clip ids when placing audio clips within the same millisecond', () => {
    const run = vi.fn()
    const editor = {
      playback: {
        activeFrameId: () => 'f1',
        time: () => 0,
        setTimelineOpen: vi.fn(),
      },
      frames: () => [{ id: 'f1' }],
      design: () => ({ frames: { f1: { width: 1080, height: 1080, timeline: { duration: 5, audio: [] } } } }),
      session: { run },
    } as unknown as Editor
    placeAsset(editor, 'w1', 'b1', AUDIO)
    placeAsset(editor, 'w1', 'b1', AUDIO)
    expect(run).toHaveBeenCalledTimes(2)
    const first = run.mock.calls[0]?.[1]?.clip?.id
    const second = run.mock.calls[1]?.[1]?.clip?.id
    expect(typeof first).toBe('string')
    expect(first).not.toBe(second)
  })
})
