// Zero-dependency pure easing curves, cubic-bezier solver, and closed-form analytical springs (ADR-0027).
import type { EaseSpec, NamedEase } from '@dazbee/schema'

/** One sampled point along an easing curve for UI previews. */
export interface CurveSample {
  x: number
  y: number
}

/** Spring parameters derived from user-friendly duration and bounce knobs. */
export interface SpringParams {
  type: 'spring'
  mass: number
  stiffness: number
  damping: number
}

const BACK_OVERSHOOT = 1.70158
const TWO_PI = Math.PI * 2
const HALF_PI = Math.PI / 2

/**
 * Evaluates any `EaseSpec` at normalized time `t` in `[0, 1]`. Always returns exact `0` at
 * `t <= 0` and exact `1` at `t >= 1` (while allowing overshoot/undershoot in between for back,
 * elastic, spring, and cubic curves).
 */
export function evalEase(spec: EaseSpec, t: number, durationSec = 0.8): number {
  if (!Number.isFinite(t)) return t === Infinity ? 1 : 0
  if (t <= 0) return 0
  if (t >= 1) return 1
  if (typeof spec === 'string') return evalNamedEase(spec, t)
  switch (spec.type) {
    case 'cubic':
      return cubicBezier(spec.p[0], spec.p[1], spec.p[2], spec.p[3], t)
    case 'steps': {
      const count = Math.floor(spec.count)
      if (!Number.isFinite(count) || count <= 0) return 0
      return Math.min(1, Math.floor(t * count) / count)
    }
    case 'back':
      return evalBack(spec.mode, spec.overshoot, t)
    case 'elastic':
      return evalElastic(spec.mode, spec.amplitude, spec.period, t)
    case 'spring':
      return evalSpring(spec.mass, spec.stiffness, spec.damping, t, durationSec)
    case 'rough':
      return evalRough(spec.strength, spec.points, spec.seed, t)
  }
}

/**
 * Solves a CSS/SVG cubic-bezier curve `(0,0) -> (x1,y1) -> (x2,y2) -> (1,1)` for y at x = `t`,
 * using Newton-Raphson with a guaranteed bisection fallback for steep slopes.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number, t: number): number {
  if (!Number.isFinite(t)) return t === Infinity ? 1 : 0
  if (t <= 0) return 0
  if (t >= 1) return 1
  if (x1 === y1 && x2 === y2) return t
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by

  const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u
  const sampleDerivX = (u: number) => (3 * ax * u + 2 * bx) * u + cx
  const sampleY = (u: number) => ((ay * u + by) * u + cy) * u

  let u = t
  for (let i = 0; i < 8; i++) {
    const err = sampleX(u) - t
    if (Math.abs(err) < 1e-6) return sampleY(u)
    const d = sampleDerivX(u)
    if (Math.abs(d) < 1e-6) break
    u -= err / d
    if (u < 0 || u > 1) break
  }

  let lo = 0
  let hi = 1
  u = t
  for (let i = 0; i < 24; i++) {
    const x = sampleX(u)
    if (Math.abs(x - t) < 1e-6) break
    if (t > x) lo = u
    else hi = u
    u = 0.5 * (lo + hi)
  }
  return sampleY(u)
}

/**
 * Closed-form analytical solution to the damped harmonic oscillator `m x'' + c x' + k(x - 1) = 0`
 * starting from rest at `x(0) = 0, x'(0) = 0`. Handles underdamped, critically damped, and
 * overdamped regimes in O(1) for instant random-access scrubbing.
 */
export function evalSpring(mass: number, stiffness: number, damping: number, t: number, durationSec = 0.8): number {
  if (!Number.isFinite(t)) return t === Infinity ? 1 : 0
  if (t <= 0) return 0
  if (t >= 1) return 1
  const dur = Number.isFinite(durationSec) ? Math.max(0.1, durationSec) : 0.8
  const m = Math.max(0.01, Number.isFinite(mass) ? mass : 1)
  const k = Math.max(0.01, Number.isFinite(stiffness) ? stiffness : 200)
  const c = Math.max(0.01, Number.isFinite(damping) ? damping : 20)
  const omega0 = Math.sqrt(k / m)
  const zeta = c / (2 * Math.sqrt(k * m))
  const tau = t * dur
  const raw = rawSpringDisplacement(omega0, zeta, tau)
  // Smoothly remove any tiny residual tail in the final 4% so the spring lands cleanly on 1.0.
  if (t > 0.96) {
    const endResidual = 1 - rawSpringDisplacement(omega0, zeta, dur)
    if (Math.abs(endResidual) > 1e-5) {
      const blend = (t - 0.96) / 0.04
      const smooth = blend * blend * (3 - 2 * blend)
      return raw + endResidual * smooth
    }
  }
  return raw
}

/**
 * Converts perceptual `duration` (seconds) and `bounce` (-0.5..0.6, where 0 = critically damped,
 * positive = bouncy underdamped, negative = smooth overdamped) into exact physics spring params.
 */
export function springFromBounce(duration: number, bounce: number): SpringParams {
  const dur = Math.max(0.15, Math.min(4, duration))
  const b = Math.max(-0.5, Math.min(0.65, bounce))
  const omega0 = TWO_PI / dur
  const mass = 1
  const stiffness = Math.max(10, Math.min(2000, Math.round(omega0 * omega0 * mass)))
  const zeta = b >= 0 ? 1 - b : 1 / (1 + b)
  const damping = Math.max(1, Math.min(200, Math.round(2 * zeta * Math.sqrt(stiffness * mass) * 10) / 10))
  return { type: 'spring', mass, stiffness, damping }
}

/** Samples an `EaseSpec` into `samples + 1` points from `x = 0` to `x = 1` for UI SVG previews. */
export function sampleEaseCurve(spec: EaseSpec, samples = 64, durationSec = 0.8): CurveSample[] {
  const n = Math.max(2, Math.floor(samples))
  const out: CurveSample[] = []
  for (let i = 0; i <= n; i++) {
    const x = i / n
    out.push({ x, y: evalEase(spec, x, durationSec) })
  }
  return out
}

function rawSpringDisplacement(omega0: number, zeta: number, tau: number): number {
  if (Math.abs(zeta - 1) < 1e-4) {
    return 1 - Math.exp(-omega0 * tau) * (1 + omega0 * tau)
  }
  if (zeta < 1) {
    const wd = omega0 * Math.sqrt(1 - zeta * zeta)
    const decay = Math.exp(-zeta * omega0 * tau)
    return 1 - decay * (Math.cos(wd * tau) + ((zeta * omega0) / wd) * Math.sin(wd * tau))
  }
  const alpha = omega0 * Math.sqrt(zeta * zeta - 1)
  const r1 = -zeta * omega0 + alpha
  const r2 = -zeta * omega0 - alpha
  return 1 - (r1 * Math.exp(r2 * tau) - r2 * Math.exp(r1 * tau)) / (r1 - r2)
}

function evalNamedEase(name: NamedEase, t: number): number {
  switch (name) {
    case 'none':
      return t
    case 'power1.in':
      return t * t
    case 'power1.out':
      return 1 - (1 - t) * (1 - t)
    case 'power1.inOut':
      return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)
    case 'power2.in':
      return t * t * t
    case 'power2.out':
      return 1 - (1 - t) ** 3
    case 'power2.inOut':
      return t < 0.5 ? 4 * t * t * t : 1 - 4 * (1 - t) ** 3
    case 'power3.in':
      return t ** 4
    case 'power3.out':
      return 1 - (1 - t) ** 4
    case 'power3.inOut':
      return t < 0.5 ? 8 * t ** 4 : 1 - 8 * (1 - t) ** 4
    case 'power4.in':
      return t ** 5
    case 'power4.out':
      return 1 - (1 - t) ** 5
    case 'power4.inOut':
      return t < 0.5 ? 16 * t ** 5 : 1 - 16 * (1 - t) ** 5
    case 'sine.in':
      return 1 - Math.cos(t * HALF_PI)
    case 'sine.out':
      return Math.sin(t * HALF_PI)
    case 'sine.inOut':
      return 0.5 * (1 - Math.cos(Math.PI * t))
    case 'expo.in':
      return Math.pow(2, 10 * (t - 1))
    case 'expo.out':
      return 1 - Math.pow(2, -10 * t)
    case 'expo.inOut':
      return t < 0.5 ? 0.5 * Math.pow(2, 20 * t - 10) : 1 - 0.5 * Math.pow(2, -20 * t + 10)
    case 'circ.in':
      return 1 - Math.sqrt(Math.max(0, 1 - t * t))
    case 'circ.out':
      return Math.sqrt(Math.max(0, 1 - (t - 1) * (t - 1)))
    case 'circ.inOut':
      return t < 0.5
        ? 0.5 * (1 - Math.sqrt(Math.max(0, 1 - 4 * t * t)))
        : 0.5 * (Math.sqrt(Math.max(0, 1 - (-2 * t + 2) ** 2)) + 1)
    case 'back.in':
      return evalBack('in', BACK_OVERSHOOT, t)
    case 'back.out':
      return evalBack('out', BACK_OVERSHOOT, t)
    case 'back.inOut':
      return evalBack('inOut', BACK_OVERSHOOT, t)
    case 'elastic.in':
      return evalElastic('in', 1, 0.35, t)
    case 'elastic.out':
      return evalElastic('out', 1, 0.35, t)
    case 'elastic.inOut':
      return evalElastic('inOut', 1, 0.45, t)
    case 'bounce.in':
      return 1 - bounceOut(1 - t)
    case 'bounce.out':
      return bounceOut(t)
    case 'bounce.inOut':
      return t < 0.5 ? 0.5 * (1 - bounceOut(1 - 2 * t)) : 0.5 * (1 + bounceOut(2 * t - 1))
    case 'slow':
      return evalSlow(t)
    case 'rough':
      return evalRough(1, 20, 1, t)
  }
}

function evalBack(mode: 'in' | 'out' | 'inOut', s: number, t: number): number {
  if (mode === 'in') return t * t * ((s + 1) * t - s)
  if (mode === 'out') {
    const u = t - 1
    return u * u * ((s + 1) * u + s) + 1
  }
  const s2 = s * 1.525
  const u = t * 2
  if (u < 1) return 0.5 * (u * u * ((s2 + 1) * u - s2))
  const v = u - 2
  return 0.5 * (v * v * ((s2 + 1) * v + s2) + 2)
}

function evalElastic(mode: 'in' | 'out' | 'inOut', amplitude: number, period: number, t: number): number {
  const a = Math.max(1, amplitude)
  const p = Math.max(0.05, period)
  const s = (p / TWO_PI) * Math.asin(1 / a)
  if (mode === 'in') {
    const u = t - 1
    return -(a * Math.pow(2, 10 * u) * Math.sin(((u - s) * TWO_PI) / p))
  }
  if (mode === 'out') {
    return a * Math.pow(2, -10 * t) * Math.sin(((t - s) * TWO_PI) / p) + 1
  }
  const u = t * 2 - 1
  if (u < 0) return -0.5 * (a * Math.pow(2, 10 * u) * Math.sin(((u - s) * TWO_PI) / p))
  return 0.5 * a * Math.pow(2, -10 * u) * Math.sin(((u - s) * TWO_PI) / p) + 1
}

function bounceOut(t: number): number {
  if (t < 1 / 2.75) return 7.5625 * t * t
  if (t < 2 / 2.75) {
    const u = t - 1.5 / 2.75
    return 7.5625 * u * u + 0.75
  }
  if (t < 2.5 / 2.75) {
    const u = t - 2.25 / 2.75
    return 7.5625 * u * u + 0.9375
  }
  const u = t - 2.625 / 2.75
  return 7.5625 * u * u + 0.984375
}

/** GSAP SlowMo-style curve: fast entry, slow linear middle (0.15..0.85), fast exit. */
function evalSlow(t: number): number {
  const r = t + (0.5 - t) * 0.7
  if (t < 0.15) {
    const u = 1 - t / 0.15
    return r - u * u * u * u * r
  }
  if (t > 0.85) {
    const u = (t - 0.85) / 0.15
    return r + (1 - r) * u * u * u * u
  }
  return r
}

/** Deterministic seeded jagged ease (exact 0 at t=0, exact 1 at t=1) for glitch & flicker motion. */
function evalRough(strength: number, points: number, seed: number, t: number): number {
  const n = Math.max(4, Math.floor(points))
  const scaled = t * n
  const idx = Math.min(n - 1, Math.floor(scaled))
  const frac = scaled - idx
  const y0 = roughSample(idx, n, strength, seed)
  const y1 = roughSample(idx + 1, n, strength, seed)
  return y0 + (y1 - y0) * frac
}

function roughSample(index: number, total: number, strength: number, seed: number): number {
  if (index <= 0) return 0
  if (index >= total) return 1
  const base = index / total
  // Envelope tapers to 0 at endpoints so jitter never snaps at start/end.
  const envelope = Math.sin(base * Math.PI)
  const jitter = (hashUnit(index, seed) * 2 - 1) * 0.18 * strength * envelope
  return Math.max(0, Math.min(1, base + jitter))
}

function hashUnit(index: number, seed: number): number {
  let x = (Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(seed + 0x517cc1b7, 0x85ebca6b)) >>> 0
  x ^= x >>> 15
  x = Math.imul(x, 0x2c1b3c6d) >>> 0
  x ^= x >>> 12
  x = Math.imul(x, 0x297a2d39) >>> 0
  x ^= x >>> 15
  return x / 0xffffffff
}
