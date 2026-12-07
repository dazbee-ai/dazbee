import { describe, expect, it } from 'vitest'

import { settingsBarPlace } from './settings-bar-place.ts'

const bar = { width: 200, height: 40 }
const screen = { width: 1000, height: 800 }

describe('settingsBarPlace', () => {
  it('centres the bar above the item, clear of a name over it', () => {
    const at = settingsBarPlace({ x: 300, y: 400, width: 200, height: 100 }, { x: 0, y: 0, zoom: 1 }, 20, bar, screen)
    expect(at).toEqual({ x: 300, y: 400 - 20 - 12 - 40 })
  })

  it('follows the camera', () => {
    const at = settingsBarPlace(
      { x: 300, y: 400, width: 200, height: 100 },
      { x: 50, y: -200, zoom: 2 },
      0,
      bar,
      screen,
    )
    expect(at).toEqual({ x: 50 + 600 + 200 - 100, y: -200 + 800 - 12 - 40 })
  })

  it('goes below the item when above would go under the top bar, and stays on screen', () => {
    const at = settingsBarPlace({ x: -150, y: 60, width: 200, height: 100 }, { x: 0, y: 0, zoom: 1 }, 0, bar, screen)
    expect(at).toEqual({ x: 104, y: 60 + 100 + 12 })
  })

  it('goes below a sticky note first, and above it when below would leave the screen', () => {
    const camera = { x: 0, y: 0, zoom: 1 }
    const note = { x: 300, y: 400, width: 200, height: 100 }
    expect(settingsBarPlace(note, camera, 0, bar, screen, true)).toEqual({ x: 300, y: 400 + 100 + 12 })
    const low = { ...note, y: 700 }
    expect(settingsBarPlace(low, camera, 0, bar, screen, true)).toEqual({ x: 300, y: 700 - 12 - 40 })
  })

  it('stays clear of the tool rail at the left', () => {
    const at = settingsBarPlace({ x: 0, y: 400, width: 100, height: 100 }, { x: 0, y: 0, zoom: 1 }, 0, bar, screen)
    expect(at?.x).toBe(104)
  })

  it('gives no place while the item is off screen', () => {
    const camera = { x: 0, y: 0, zoom: 1 }
    expect(settingsBarPlace({ x: 1200, y: 400, width: 200, height: 100 }, camera, 0, bar, screen)).toBeNull()
    expect(settingsBarPlace({ x: 300, y: -300, width: 200, height: 100 }, camera, 0, bar, screen)).toBeNull()
  })
})
