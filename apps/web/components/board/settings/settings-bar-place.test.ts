import { describe, expect, it } from 'vitest'

import { settingsBarPlace } from './settings-bar-place.ts'

const bar = { width: 200, height: 40 }
const screen = { width: 1000, height: 800 }
const cam = { x: 0, y: 0, zoom: 1 }

describe('settingsBarPlace', () => {
  it('places above (or below for notes), follows camera, flips/clamps within chrome, and returns null off-screen', () => {
    const box = { x: 300, y: 400, width: 200, height: 100 }
    expect(settingsBarPlace(box, cam, 20, bar, screen)).toEqual({ x: 300, y: 328 })
    expect(settingsBarPlace(box, { x: 50, y: -200, zoom: 2 }, 0, bar, screen)).toEqual({ x: 750, y: 548 })
    expect(settingsBarPlace({ x: -150, y: 60, width: 200, height: 100 }, cam, 0, bar, screen)).toEqual({
      x: 104,
      y: 172,
    })
    expect(settingsBarPlace({ x: 0, y: 400, width: 100, height: 100 }, cam, 0, bar, screen)?.x).toBe(104)

    expect(settingsBarPlace(box, cam, 0, bar, screen, true)).toEqual({ x: 300, y: 512 })
    expect(settingsBarPlace({ ...box, y: 700 }, cam, 0, bar, screen, true)).toEqual({ x: 300, y: 648 })
    expect(settingsBarPlace({ ...box, x: 1200 }, cam, 0, bar, screen)).toBeNull()
    expect(settingsBarPlace({ ...box, y: -300 }, cam, 0, bar, screen)).toBeNull()
  })
})
