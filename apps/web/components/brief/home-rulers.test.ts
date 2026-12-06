import { describe, expect, it } from 'vitest'

import { rulerGeometry } from './home-rulers.tsx'

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height }) as DOMRect

/** A host whose prompt box is `box`, or which holds none yet. */
const host = (box: DOMRect | null) => ({
  getBoundingClientRect: () => rect(248, 0, 1192, 1240),
  querySelector: (selector: string) =>
    box && selector === '#studio-prompt-frame' ? ({ getBoundingClientRect: () => box } as Element) : null,
})

describe('rulerGeometry', () => {
  it('measures nothing while the host holds no prompt box yet', () => {
    expect(rulerGeometry(host(null), 13.6)).toBeNull()
  })

  it('places the prompt box in its host once it is there, with the density as screen px per mock px', () => {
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
