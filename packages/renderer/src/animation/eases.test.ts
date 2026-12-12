import { describe, expect, it } from 'vitest'

import { NamedEase } from '@dazbee/schema'

import { cubicBezier, evalEase, evalSpring, sampleEaseCurve, springFromBounce } from './eases.ts'

describe('evalEase', () => {
  it('hits exact 0 at t=0 and exact 1 at t=1 for every named ease', () => {
    for (const name of NamedEase.options) {
      expect(evalEase(name, 0)).toBe(0)
      expect(evalEase(name, 1)).toBe(1)
      const mid = evalEase(name, 0.5)
      expect(Number.isFinite(mid)).toBe(true)
    }
  })

  it('produces symmetric power curves and exact steps', () => {
    expect(evalEase('none', 0.37)).toBeCloseTo(0.37, 6)
    expect(evalEase('power2.in', 0.5)).toBeCloseTo(0.125, 6)
    expect(evalEase('power2.out', 0.5)).toBeCloseTo(0.875, 6)
    expect(evalEase('power2.inOut', 0.5)).toBeCloseTo(0.5, 6)
    expect(evalEase({ type: 'steps', count: 4 }, 0.24)).toBe(0)
    expect(evalEase({ type: 'steps', count: 4 }, 0.26)).toBe(0.25)
    expect(evalEase({ type: 'steps', count: 4 }, 0.76)).toBe(0.75)
  })

  it('is deterministic for seeded rough eases', () => {
    const a = sampleEaseCurve({ type: 'rough', strength: 1.5, points: 24, seed: 42 }, 32)
    const b = sampleEaseCurve({ type: 'rough', strength: 1.5, points: 24, seed: 42 }, 32)
    const c = sampleEaseCurve({ type: 'rough', strength: 1.5, points: 24, seed: 99 }, 32)
    expect(a).toEqual(b)
    expect(a).not.toEqual(c)
  })

  it('guards NaN inputs and non-positive step counts', () => {
    expect(evalEase('power2.out', Number.NaN)).toBe(0)
    expect(evalEase('power2.out', Number.NEGATIVE_INFINITY)).toBe(0)
    expect(evalEase('power2.out', Number.POSITIVE_INFINITY)).toBe(1)
    expect(cubicBezier(0.42, 0, 0.58, 1, Number.NaN)).toBe(0)
    expect(evalSpring(1, 280, 16, Number.NaN, 0.8)).toBe(0)
    expect(evalEase({ type: 'steps', count: 0 }, 0.5)).toBe(0)
    expect(evalEase({ type: 'steps', count: -4 }, 0.5)).toBe(0)
  })
})

describe('cubicBezier', () => {
  it('matches known cubic bezier reference points', () => {
    // Linear diagonal
    expect(cubicBezier(0.25, 0.25, 0.75, 0.75, 0.4)).toBeCloseTo(0.4, 5)
    // Standard CSS ease-in-out (0.42, 0, 0.58, 1) passes through (0.5, 0.5)
    expect(cubicBezier(0.42, 0, 0.58, 1, 0.5)).toBeCloseTo(0.5, 5)
    // Back-style overshoot (0.34, 1.56, 0.64, 1) rises above 1 near 0.6
    expect(cubicBezier(0.34, 1.56, 0.64, 1, 0.6)).toBeGreaterThan(1)
  })
})

describe('evalSpring', () => {
  it('handles underdamped (overshoot), critically damped, and overdamped regimes analytically', () => {
    // Underdamped (zeta < 1): overshoots above 1.0 before settling
    const underSamples = Array.from({ length: 40 }, (_, i) => evalSpring(1, 300, 12, i / 40, 1.0))
    expect(Math.max(...underSamples)).toBeGreaterThan(1.05)
    expect(evalSpring(1, 300, 12, 0, 1.0)).toBe(0)
    expect(evalSpring(1, 300, 12, 1, 1.0)).toBe(1)

    // Critically damped (zeta = 1 -> c = 2*sqrt(k*m) = 2*sqrt(225) = 30): monotonic, no overshoot
    const critSamples = Array.from({ length: 40 }, (_, i) => evalSpring(1, 225, 30, i / 40, 1.0))
    expect(Math.max(...critSamples)).toBeLessThanOrEqual(1.0001)
    for (let i = 1; i < critSamples.length; i++) {
      expect(critSamples[i] as number).toBeGreaterThanOrEqual((critSamples[i - 1] as number) - 1e-6)
    }

    // Overdamped (zeta > 1): strictly monotonic and slower than critically damped early on
    const overMid = evalSpring(1, 225, 70, 0.25, 1.0)
    const critMid = evalSpring(1, 225, 30, 0.25, 1.0)
    expect(overMid).toBeGreaterThan(0)
    expect(overMid).toBeLessThan(critMid)
    expect(evalSpring(1, 225, 70, 1, 1.0)).toBe(1)
  })
})

describe('springFromBounce and sampleEaseCurve', () => {
  it('maps perceptual duration/bounce into valid spring parameters and samples curves', () => {
    const bouncy = springFromBounce(0.6, 0.35)
    const smooth = springFromBounce(0.6, 0)
    expect(bouncy.damping).toBeLessThan(smooth.damping)

    const curve = sampleEaseCurve(bouncy, 32, 0.6)
    expect(curve).toHaveLength(33)
    expect(curve[0]).toEqual({ x: 0, y: 0 })
    expect(curve[32]).toEqual({ x: 1, y: 1 })
  })
})
