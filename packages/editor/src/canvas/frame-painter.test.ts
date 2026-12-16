import { describe, expect, it } from 'vitest'

import { openSession } from '@dazbee/doc'
import { openTestStore } from '@dazbee/doc/test-store'
import { resourceCache } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { parseDesign } from '@dazbee/schema'

import { NO_FONTS } from '../font-loads.ts'
import { editorResources } from '../resources.ts'
import { fitFrameSize, framePainter, MAX_PAINT_SIDE } from './frame-painter.ts'
import { frameScenes } from './scenes.ts'
import { heapGrowth } from './test-images.ts'

const ck = await loadCanvasKit()

function opened() {
  const parsed = parseDesign({
    meta: { designId: 'd', name: 'D' },
    pages: { p: { name: 'Page', order: 'a0' } },
    frames: {
      sq: { pageId: 'p', name: 'Square', width: 1000, height: 1000, x: 0, y: 0, order: 'a0' },
      story: { pageId: 'p', name: 'Story', width: 1080, height: 1920, x: 1100, y: 0, order: 'a1' },
    },
    nodes: {
      box: {
        type: 'graphic',
        parentId: 'sq',
        link: 'box',
        index: 'a0',
        name: 'Box',
        bindings: { fill: 'var:accent' },
        props: {
          x: 0,
          y: 0,
          width: 1000,
          height: 1000,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#FF0000FF' }],
        },
      },
      tall: {
        type: 'graphic',
        parentId: 'story',
        link: 'tall',
        index: 'a0',
        name: 'Tall',
        props: {
          x: 0,
          y: 0,
          width: 1080,
          height: 1920,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#00AA55FF' }],
        },
      },
    },
  })
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  const session = openSession(openTestStore(parsed.design))
  const done = new AbortController()
  const resources = editorResources({
    ck,
    cache: resourceCache(ck),
    first: { fonts: [], fallbackFamilies: [], images: {} },
    firstFonts: NO_FONTS,
    sources: {},
    connected: () => true,
    status: () => {},
    signal: done.signal,
  })
  const design = () => session.design()
  const scenes = frameScenes({ ck, resources, drawn: design, changes: () => session.changes() })
  const painter = framePainter({
    ck,
    resources,
    measure: scenes.measure,
    current: design,
    changes: session.changes,
  })
  return { session, painter, cleanup: () => (painter.destroy(), scenes.destroy(), done.abort()) }
}

/** RGBA tuple of the center pixel. */
function centerPixel(result: { width: number; height: number; pixels: Uint8ClampedArray }) {
  const x = Math.floor(result.width / 2)
  const y = Math.floor(result.height / 2)
  const i = (y * result.width + x) * 4
  return [result.pixels[i], result.pixels[i + 1], result.pixels[i + 2], result.pixels[i + 3]]
}

describe('fitFrameSize', () => {
  it('preserves aspect ratio inside the bounding box and clamps to MAX_PAINT_SIDE', () => {
    expect(fitFrameSize(1080, 1920, 400, 400)).toEqual({ width: 225, height: 400 })
    expect(fitFrameSize(1000, 1000, 5000, 5000)).toEqual({ width: MAX_PAINT_SIDE, height: MAX_PAINT_SIDE })
    expect(fitFrameSize(1000, 1000, 0, 200)).toBeNull()
  })
})

describe('framePainter', () => {
  it('renders a frame with explicit variables and reuses cached pixels across repeated calls', () => {
    const { painter, cleanup } = opened()
    try {
      const green = painter.renderPixels({
        frameId: 'sq',
        width: 120,
        height: 120,
        variables: { 'var:accent': '#00FF00FF' },
      })
      if (!green) throw new Error('no pixels for green')
      expect([green.width, green.height]).toEqual([120, 120])
      expect(centerPixel(green)).toEqual([0, 255, 0, 255])

      // Identical request returns the exact cached pixel buffer.
      const again = painter.renderPixels({
        frameId: 'sq',
        width: 120,
        height: 120,
        variables: { 'var:accent': '#00FF00FF' },
      })
      expect(again).toBe(green)

      // Different variables render a distinct image without mutating the document.
      const blue = painter.renderPixels({
        frameId: 'sq',
        width: 120,
        height: 120,
        variables: { 'var:accent': '#0000FFFF' },
      })
      if (!blue) throw new Error('no pixels for blue')
      expect(centerPixel(blue)).toEqual([0, 0, 255, 255])
    } finally {
      cleanup()
    }
  })

  it('invalidates cached pixels when the design changes and handles varying aspect ratios on one surface', () => {
    const { session, painter, cleanup } = opened()
    try {
      const story = painter.renderPixels({ frameId: 'story', width: 200, height: 200 })
      if (!story) throw new Error('no pixels for story')
      expect([story.width, story.height]).toEqual([113, 200])
      expect(centerPixel(story)).toEqual([0, 170, 85, 255])

      // Mutate the layer colour; cache must invalidate and reflect the new fill.
      session.run('node.update', {
        ids: ['tall'],
        patch: { fills: [{ type: 'solid', color: '#334455FF' }] },
      })
      const updated = painter.renderPixels({ frameId: 'story', width: 200, height: 200 })
      if (!updated) throw new Error('no pixels for updated')
      expect(updated).not.toBe(story)
      expect(centerPixel(updated)).toEqual([51, 68, 85, 255])
    } finally {
      cleanup()
    }
  })

  it('frees the memory of the surface it outgrows, and of its last when destroyed', async () => {
    // A painter that draws at 1000 px, then at 1100 px on a new surface, and is destroyed: 20 painters would keep
    // 177 MB if their surfaces were not freed.
    const painted = () => {
      const { painter, cleanup } = opened()
      painter.renderPixels({ frameId: 'sq', width: 1000, height: 1000 })
      painter.renderPixels({ frameId: 'sq', width: 1100, height: 1100 })
      cleanup()
    }
    expect(await heapGrowth(painted, 20)).toBeLessThan(16_000_000)
  })

  it('returns null for missing frames or after destroy', () => {
    const { painter, cleanup } = opened()
    expect(painter.renderPixels({ frameId: 'missing', width: 100, height: 100 })).toBeNull()
    cleanup()
    expect(painter.renderPixels({ frameId: 'sq', width: 100, height: 100 })).toBeNull()
  })
})
