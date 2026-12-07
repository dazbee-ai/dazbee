import { describe, expect, it } from 'vitest'

import { fit, toScreen } from '@dazbee/editor/camera'

import { fitFrames, framesOfPage, keepOpeningFrames, openingFrames, placeFrames } from './opening-frames.ts'

/** A storage held in a map. */
function memory(): Storage {
  const kept = new Map<string, string>()
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
    clear: () => kept.clear(),
    key: () => null,
    get length() {
      return kept.size
    },
  }
}

const frame = (pageId: string, name: string, order: string, x: number, width = 1080, height = 1080) =>
  ({ pageId, name, order, x, y: 0, width, height, fills: [] }) as never

describe('opening frames', () => {
  it('keeps the frames of the page shown, in their order, and reads them back for the next opening', () => {
    const design = {
      frames: {
        b: frame('p1', 'Story', 'b', 1280, 1080, 1920),
        a: frame('p1', 'Square', 'a', 0),
        c: frame('p2', 'Other page', 'a', 0),
      },
    }
    const storage = memory()
    keepOpeningFrames('d1', framesOfPage(design, 'p1'), storage)
    expect(openingFrames('d1', storage).map((f) => f.name)).toEqual(['Square', 'Story'])
  })

  it('opens a design never open here, or one kept wrongly, as one plain frame', () => {
    const storage = memory()
    expect(openingFrames('d2', storage)).toEqual([{ name: '', width: 1080, height: 1080, x: 0, y: 0 }])
    storage.setItem('dazbee.opening-frames.d3', '{not json')
    expect(openingFrames('d3', storage)).toHaveLength(1)
    expect(openingFrames('d4', null)).toHaveLength(1)
  })

  it('places each frame in the room their bounds make, keeping where they sit on the page', () => {
    const { ratio, placed } = placeFrames([
      { name: 'Square', x: 0, y: 0, width: 1000, height: 1000 },
      { name: 'Wide', x: 1000, y: 0, width: 1000, height: 500 },
    ])
    expect(ratio).toBe(2)
    expect(placed[1]).toMatchObject({ left: 0.5, top: 0, across: 0.5, down: 0.5 })
  })

  it('puts each stand-in where the editor fits the frames, between the chrome', () => {
    const frames = [
      { name: 'Square', x: 0, y: 0, width: 1080, height: 1080 },
      { name: 'Story', x: 1180, y: 0, width: 1080, height: 1920 },
    ]
    const stage = { width: 1176, height: 674 }
    const insets = { top: 72, right: 0, bottom: 96, left: 0 }
    const camera = fit({ x: 0, y: 0, width: 2260, height: 1920 }, stage, undefined, insets)
    const story = toScreen(camera, { x: 1180, y: 0 })
    expect(fitFrames(frames, stage, insets)[1]).toMatchObject({
      left: story.x,
      top: story.y,
      across: 1080 * camera.zoom,
      down: 1920 * camera.zoom,
    })
  })
})
