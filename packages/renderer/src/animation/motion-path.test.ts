import { describe, expect, it } from 'vitest'

import { MotionPath } from '@dazbee/schema'

import { buildPathLut, samplePath, splitCubicSegment } from './motion-path.ts'

describe('buildPathLut and samplePath', () => {
  it('samples arc-length uniformly on straight and curved paths and computes tangent headings', () => {
    const straight = MotionPath.parse({
      points: [
        { x: 0, y: 0 },
        { x: 300, y: 400 },
      ],
    })
    const lut = buildPathLut(straight)
    expect(lut.totalLength).toBeCloseTo(500, 2)
    expect(buildPathLut(straight)).toBe(lut) // WeakMap cache hit

    const mid = samplePath(lut, 0.5)
    expect(mid.dx).toBeCloseTo(150, 1)
    expect(mid.dy).toBeCloseTo(200, 1)
    expect(mid.angleDeg).toBeCloseTo(Math.atan2(400, 300) * (180 / Math.PI), 1)
  })

  it('closes loops when closed=true and returns to origin at progress=1', () => {
    const loop = MotionPath.parse({
      closed: true,
      points: [
        { x: 0, y: 0, outX: 100, outY: 0 },
        { x: 200, y: 100, inX: 0, inY: -100, outX: 0, outY: 100 },
        { x: 0, y: 200, inX: 100, inY: 0 },
      ],
    })
    const lut = buildPathLut(loop)
    expect(lut.segmentCount).toBe(3)
    const start = samplePath(lut, 0)
    const end = samplePath(lut, 1)
    expect(end.dx).toBeCloseTo(start.dx, 2)
    expect(end.dy).toBeCloseTo(start.dy, 2)
  })

  it('guards NaN progress and uses second-derivative tangent fallback for collapsed Bezier handles', () => {
    // Collapsed out-handle at p0 (p1 = p0), p2 directly above p0 -> initial tangent points straight up (-90 deg).
    const startCollapsed = MotionPath.parse({
      points: [
        { x: 0, y: 0, outX: 0, outY: 0 },
        { x: 100, y: 0, inX: -100, inY: -100 },
      ],
    })
    const lutStart = buildPathLut(startCollapsed)
    expect(samplePath(lutStart, 0).angleDeg).toBeCloseTo(-90, 2)
    expect(samplePath(lutStart, Number.NaN)).toEqual(samplePath(lutStart, 0))

    // Collapsed in-handle at p3 (p2 = p3), p1 directly above p3 -> arrival tangent points straight down (+90 deg).
    const endCollapsed = MotionPath.parse({
      points: [
        { x: 0, y: 0, outX: 100, outY: -100 },
        { x: 100, y: 0, inX: 0, inY: 0 },
      ],
    })
    const lutEnd = buildPathLut(endCollapsed)
    expect(samplePath(lutEnd, 1).angleDeg).toBeCloseTo(90, 2)
  })
})

describe('splitCubicSegment', () => {
  it('splits a cubic Bezier via De Casteljau while preserving curve geometry', () => {
    const a = { x: 0, y: 0, inX: 0, inY: 0, outX: 80, outY: -120 }
    const b = { x: 240, y: 0, inX: -80, inY: -120, outX: 0, outY: 0 }
    const { a: a2, mid, b: b2 } = splitCubicSegment(a, b, 0.5)

    const orig = buildPathLut(MotionPath.parse({ points: [a, b] }))
    const split = buildPathLut(MotionPath.parse({ points: [a2, mid, b2] }))
    expect(split.totalLength).toBeCloseTo(orig.totalLength, 1)
    const pOrig = samplePath(orig, 0.5)
    const pSplit = samplePath(split, 0.5)
    expect(pSplit.dx).toBeCloseTo(pOrig.dx, 1)
    expect(pSplit.dy).toBeCloseTo(pOrig.dy, 1)
  })
})
