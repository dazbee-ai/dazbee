import { describe, expect, it } from 'vitest'

import { countBrushMarks, markBadgePositions, type RefineStroke } from './refine-marks.ts'

describe('refine-marks', () => {
  it('counts only brush marks and assigns sequential 1-based badge positions', () => {
    const strokes: RefineStroke[] = [
      {
        id: 's1',
        mode: 'brush',
        radiusFraction: 0.05,
        points: [
          { x: 0.2, y: 0.3 },
          { x: 0.4, y: 0.3 },
        ],
      },
      { id: 's2', mode: 'eraser', radiusFraction: 0.05, points: [{ x: 0.25, y: 0.3 }] },
      { id: 's3', mode: 'brush', radiusFraction: 0.08, points: [{ x: 0.7, y: 0.8 }] },
    ]
    expect(countBrushMarks(strokes)).toBe(2)
    expect(markBadgePositions(strokes)).toEqual([
      { number: 1, x: 0.2, y: 0.3 },
      { number: 2, x: 0.7, y: 0.8 },
    ])
  })
})
