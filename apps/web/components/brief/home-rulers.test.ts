import { describe, expect, it } from 'vitest'

import { canvasRulerGeometry } from '@/components/library/canvas-rulers.tsx'

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height }) as DOMRect
const host = (box: DOMRect | null) => ({
  getBoundingClientRect: () => rect(248, 0, 1192, 1240),
  querySelector: (selector: string) =>
    box && selector === '#studio-prompt-frame' ? ({ getBoundingClientRect: () => box } as Element) : null,
})

describe('rulerGeometry', () => {
  it('returns null without a prompt box and computes host-relative coordinates and scale once present', () => {
    expect(canvasRulerGeometry(host(null), '#studio-prompt-frame', 13.6)).toBeNull()
    expect(canvasRulerGeometry(host(rect(434.4, 156.4, 697, 156.4)), '#studio-prompt-frame', 13.6)).toEqual({
      hostW: 1192,
      hostH: 1240,
      boxLeft: 186,
      boxTop: 156,
      boxW: 697,
      boxH: 156,
      scale: 0.85,
      slotX: null,
      slotTop: null,
    })
  })
})
