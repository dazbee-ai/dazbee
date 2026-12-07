import { describe, expect, it } from 'vitest'

import { canvasRulerGeometry } from './canvas-rulers.tsx'

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height }) as DOMRect

const host = (box: DOMRect | null, slot: DOMRect | null = null) => ({
  getBoundingClientRect: () => rect(0, 56, 1280, 720),
  querySelector: (selector: string) => {
    if (box && (selector === '#brand-start-frame' || selector === '#brands-grid')) {
      return { getBoundingClientRect: () => box } as Element
    }
    if (slot && selector === '#brand-start-slot-logo') {
      return { getBoundingClientRect: () => slot } as Element
    }
    return null
  },
})

describe('canvasRulerGeometry', () => {
  it('returns null without a target and measures host-relative bounds for a grid without a connector', () => {
    expect(canvasRulerGeometry(host(null), '#brands-grid', 13.6)).toBeNull()
    expect(canvasRulerGeometry(host(rect(34, 168, 1212, 224)), '#brands-grid', 13.6)).toEqual({
      hostW: 1280,
      hostH: 720,
      boxLeft: 34,
      boxTop: 112,
      boxW: 1212,
      boxH: 224,
      slotX: null,
      slotTop: null,
      scale: 0.85,
    })
  })

  it('includes the linked slot top-centre anchor when a connector target is given', () => {
    expect(
      canvasRulerGeometry(
        host(rect(317, 360, 646, 65), rect(317, 505, 152, 130)),
        '#brand-start-frame',
        13.6,
        '#brand-start-slot-logo',
      ),
    ).toEqual({
      hostW: 1280,
      hostH: 720,
      boxLeft: 317,
      boxTop: 304,
      boxW: 646,
      boxH: 65,
      slotX: 393,
      slotTop: 449,
      scale: 0.85,
    })
  })
})
