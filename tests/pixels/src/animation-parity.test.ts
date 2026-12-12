// Deterministic renderFrameAt(t) pixel parity tests: verifies pixel-for-pixel reproducibility
// across repeated evaluations at multiple timestamps and exact parity with static renderPixels at rest.
import { describe, expect, it } from 'vitest'

import { renderFrameAt, renderPixels } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { Design } from '@dazbee/schema'

import { comparePixels, fixtureResources } from './pixels.ts'

const ck = await loadCanvasKit()
const resources = fixtureResources()

const ANIMATED_AD = Design.parse({
  meta: { designId: 'anim-parity-1', name: 'Animated Pixel Parity' },
  pages: { p1: { name: 'Page 1', order: 'a0' } },
  frames: {
    sq: {
      pageId: 'p1',
      name: 'Square',
      order: 'a0',
      x: 0,
      y: 0,
      width: 320,
      height: 320,
      fills: [{ type: 'solid', color: '#F8F7F4FF' }],
      timeline: { duration: 4, fps: 30, loop: true },
    },
  },
  nodes: {
    card: {
      type: 'graphic',
      parentId: 'sq',
      name: 'Card',
      link: 'card',
      index: 'a0',
      props: {
        x: 40,
        y: 50,
        width: 240,
        height: 120,
        shape: { kind: 'rect' },
        fills: [{ type: 'solid', color: '#6C47FFFF' }],
        motion: {
          clips: [
            {
              id: 'c-in',
              kind: 'enter',
              style: 'slideIn',
              direction: 'up',
              start: 0,
              duration: 0.8,
              ease: 'power3.out',
            },
            { id: 'c-out', kind: 'exit', style: 'fadeOut', start: 3.2, duration: 0.6, ease: 'power2.in' },
          ],
        },
      },
    },
    headline: {
      type: 'text',
      parentId: 'sq',
      name: 'Headline',
      link: 'headline',
      index: 'a1',
      props: {
        x: 40,
        y: 200,
        width: 240,
        height: 60,
        text: 'Spring Drop',
        style: { fontFamily: 'Noto Sans', fontSize: 32, fontWeight: 700, color: '#111827FF' },
        motion: {
          clips: [
            {
              id: 't-in',
              kind: 'enter',
              style: 'wordRise',
              start: 0.2,
              duration: 0.7,
              ease: 'power3.out',
              split: 'words',
              stagger: { each: 0.08, from: 'start' },
            },
          ],
        },
      },
    },
  },
})

describe('renderFrameAt(t) pixel parity', () => {
  it('produces byte-identical RGBA pixels across repeated renders at every timestamp', () => {
    for (const t of [0, 0.35, 1.5, 3.5, 4.0]) {
      const a = renderFrameAt(ck, ANIMATED_AD, 'sq', t, 'live', resources)
      const b = renderFrameAt(ck, ANIMATED_AD, 'sq', t, 'live', resources)
      const { differing } = comparePixels(a, b)
      expect(differing, `determinism failed at t=${t}`).toBe(0)
    }
  })

  it('matches static renderPixels pixel-for-pixel in edit mode and at resting midpoint, and animates across time', () => {
    const staticRender = renderPixels(ck, ANIMATED_AD, 'sq', resources)
    // Edit mode shows canonical rest state at any timestamp
    expect(comparePixels(renderFrameAt(ck, ANIMATED_AD, 'sq', 0, 'edit', resources), staticRender).differing).toBe(0)
    // At t = 1.5s every enter clip has completed and no exit clip has started → exact match to static design!
    const atRest = renderFrameAt(ck, ANIMATED_AD, 'sq', 1.5, 'live', resources)
    expect(comparePixels(atRest, staticRender).differing).toBe(0)

    // At t = 0s (before slide-in / word-rise finishes) and t = 4.0s (after exit) pixels genuinely differ from rest.
    const atStart = renderFrameAt(ck, ANIMATED_AD, 'sq', 0, 'live', resources)
    const atEnd = renderFrameAt(ck, ANIMATED_AD, 'sq', 4.0, 'live', resources)
    expect(comparePixels(atStart, atRest).differing).toBeGreaterThan(500)
    expect(comparePixels(atEnd, atRest).differing).toBeGreaterThan(500)
  })
})
