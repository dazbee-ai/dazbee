import { describe, expect, it } from 'vitest'

import { rulerGeometry } from './home-rulers.tsx'

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height }) as DOMRect
const host = (box: DOMRect | null) => ({
  getBoundingClientRect: () => rect(248, 0, 1192, 1240),
  querySelector: (selector: string) =>
    box && selector === '#studio-prompt-frame' ? ({ getBoundingClientRect: () => box } as Element) : null,
})

describe('rulerGeometry', () => {
  it('returns null without a prompt box and computes host-relative coordinates and scale once present', () => {
    expect(rulerGeometry(host(null), 13.6)).toBeNull()
    expect(rulerGeometry(host(rect(434.4, 156.4, 697, 156.4)), 13.6)).toEqual({
      hostW: 1192,
      hostH: 1240,
      boxLeft: 186,
      boxTop: 156,
      boxW: 697,
      boxH: 156,
      scale: 0.85,
    })
  })
})
