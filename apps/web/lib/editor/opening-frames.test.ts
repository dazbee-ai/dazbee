import { describe, expect, it } from 'vitest'

import { fit, toScreen } from '@dazbee/editor/camera'

import { fitFrames, framesOfPage, keepOpeningFrames, openingFrames, placeFrames } from './opening-frames.ts'

function memory(): Storage {
  const kept = new Map<string, string>()
  return {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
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
  it('persists ordered page frames in storage and falls back to one default frame when missing or corrupt', () => {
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

    expect(openingFrames('d2', storage)).toEqual([{ name: '', width: 1080, height: 1080, x: 0, y: 0 }])
    storage.setItem('dazbee.opening-frames.d3', '{not json')
    expect(openingFrames('d3', storage)).toHaveLength(1)
    expect(openingFrames('d4', null)).toHaveLength(1)
  })

  it('places relative frame boxes and fits stand-ins to the editor camera between chrome insets', () => {
    const { ratio, placed } = placeFrames([
      { name: 'Square', x: 0, y: 0, width: 1000, height: 1000 },
      { name: 'Wide', x: 1000, y: 0, width: 1000, height: 500 },
    ])
    expect(ratio).toBe(2)
    expect(placed[1]).toMatchObject({ left: 0.5, top: 0, across: 0.5, down: 0.5 })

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
