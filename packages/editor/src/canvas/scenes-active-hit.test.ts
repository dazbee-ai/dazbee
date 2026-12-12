import { describe, expect, it, vi } from 'vitest'

import { evaluateFrame, type FramePose, makeResources, type Scene } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import type { DesignInput } from '@dazbee/schema'

import { sessionOf } from '../layers/test-boxes.ts'
import type { EditorResources } from '../resources.ts'
import type { Frame } from './frames.ts'
import { findLayer, frameScenes } from './scenes.ts'

const ck = await loadCanvasKit()
const SQ: Frame = { id: 'sq', pageId: 'p', name: 'Square', x: 0, y: 0, width: 1080, height: 1080 }

const CONTAINER_DESIGN: DesignInput = {
  meta: { designId: 'd-hit', name: 'Active Hit Test' },
  pages: { p: { name: 'P', order: 'a0' } },
  frames: {
    sq: {
      pageId: 'p',
      name: 'Square',
      width: 1080,
      height: 1080,
      x: 0,
      y: 0,
      order: 'a0',
      timeline: { duration: 4, fps: 30, loop: false },
    },
  },
  nodes: {
    card: {
      type: 'box',
      parentId: 'sq',
      link: 'card',
      index: 'a0',
      name: 'Card',
      props: {
        x: 100,
        y: 100,
        width: 400,
        height: 300,
        cornerRadius: 24,
        fills: [{ type: 'solid', color: '#3366FFFF' }],
      },
    },
    activeChild: {
      type: 'graphic',
      parentId: 'card',
      link: 'activeChild',
      index: 'a0',
      name: 'Active Child',
      props: {
        x: 120,
        y: 120,
        width: 100,
        height: 100,
        shape: { kind: 'ellipse' },
        fills: [{ type: 'solid', color: '#FF5500FF' }],
      },
    },
    offSpanChild: {
      type: 'graphic',
      parentId: 'card',
      link: 'offSpanChild',
      index: 'a1',
      name: 'Off-Span Child',
      props: {
        x: 120,
        y: 120,
        width: 200,
        height: 200,
        shape: { kind: 'rect' },
        fills: [{ type: 'solid', color: '#00AA55FF' }],
        motion: { trimStart: 2, trimEnd: 4, clips: [] },
      },
    },
  },
}

describe('frameScenes active-layer hit testing', () => {
  it('preserves original SceneLayer identities and LRU outline cache across repeated hit tests when a child is off-span', () => {
    const session = sessionOf(CONTAINER_DESIGN)
    const decoded = makeResources(ck, { fonts: [], fallbackFamilies: [], images: {} })
    const resources = {
      resources: () => decoded,
      bytes: () => ({ variables: {} }),
      alpha: () => undefined,
      onArrive: () => () => {},
    } as unknown as EditorResources
    // Return a fresh evaluated pose Map on every call (matching live playback/hover behavior).
    const poseFor = (_frameId: string, scene: Scene): FramePose =>
      evaluateFrame(scene, session.design().frames.sq?.timeline, 0.5, 'edit')
    const scenes = frameScenes({
      ck,
      resources,
      drawn: () => session.design(),
      changes: () => session.changes(),
      poseFor,
    })

    const sceneCard = findLayer(scenes.shownScene(SQ).layers, 'card')
    const sceneActive = findLayer(scenes.shownScene(SQ).layers, 'activeChild')
    expect(sceneCard).toBeDefined()
    expect(sceneActive).toBeDefined()

    // Point (350, 250) hits the rounded card container itself (offSpanChild is hidden at t=0.5).
    const detachSpy = vi.spyOn(ck.PathBuilder.prototype, 'detachAndDelete')
    const firstCardHit = scenes.hit(SQ, { x: 350, y: 250 })
    expect(firstCardHit).toBe(sceneCard)
    const buildsAfterFirst = detachSpy.mock.calls.length
    expect(buildsAfterFirst).toBeGreaterThan(0)

    // Repeated pointermove hit tests on the container must NOT clone `card` or bust the Skia Path LRU cache.
    for (let i = 0; i < 10; i++) {
      expect(scenes.hit(SQ, { x: 350 + i, y: 250 })).toBe(sceneCard)
    }
    expect(detachSpy.mock.calls.length).toBe(buildsAfterFirst)

    // Point (170, 170) is inside both offSpanChild (front) and activeChild (behind) -> skips offSpanChild!
    const childHit = scenes.hit(SQ, { x: 170, y: 170 })
    expect(childHit).toBe(sceneActive)
    expect(scenes.under(SQ, { x: 170, y: 170 }).map((u) => u.layer.id)).toEqual(['card', 'activeChild'])

    detachSpy.mockRestore()
    scenes.destroy()
  })
})
