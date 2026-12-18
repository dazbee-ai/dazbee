import { beforeAll, describe, expect, it } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'

import { loadCanvasKit } from '../node.ts'
import type { SceneLayer } from '../scene.ts'
import { after, type ColorMatrix, imageColorMatrix } from './adjust.ts'
import { cornerAt, drawnAtCorner, drawnRadii, oneRadiusLimit, shapePoints } from './corners.ts'
import { boxPath, shapePath } from './paths.ts'

let ck: CanvasKit

beforeAll(async () => {
  ck = await loadCanvasKit()
})

describe('imageColorMatrix and after', () => {
  const none = { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0 }
  const apply = (m: ColorMatrix, [r, g, b]: [number, number, number]) =>
    [0, 1, 2].map(
      (row) =>
        (m[row * 5] ?? 0) * r +
        (m[row * 5 + 1] ?? 0) * g +
        (m[row * 5 + 2] ?? 0) * b +
        (m[row * 5 + 3] ?? 0) +
        (m[row * 5 + 4] ?? 0),
    )

  it('returns null for defaults, applies adjustments in order before filters, and preserves alpha', () => {
    expect(imageColorMatrix(undefined, undefined)).toBeNull()
    expect(imageColorMatrix(none, 'none')).toBeNull()

    const at = (adjust: Partial<typeof none>, c: [number, number, number] = [0.6, 0.4, 0.2]) =>
      apply(imageColorMatrix({ ...none, ...adjust }, undefined) ?? [], c)
    expect(at({ exposure: 100 })).toEqual([1.2, 0.8, 0.4])
    expect(at({ exposure: -100 })[0]).toBeCloseTo(0.3, 10)
    expect(at({ contrast: 100 }, [0.5, 0.5, 0.5])).toEqual([0.5, 0.5, 0.5])
    expect(at({ contrast: -100 }).map((v) => +v.toFixed(10))).toEqual([0.5, 0.5, 0.5])
    const grey = at({ saturation: -100 })
    expect(grey[0]).toBeCloseTo(grey[1] ?? 0, 10)
    expect(grey[0]).toBeCloseTo(0.2126 * 0.6 + 0.7152 * 0.4 + 0.0722 * 0.2, 10)
    expect(at({ temperature: 50 })[0]).toBeGreaterThan(0.6)
    expect(at({ tint: 50 })[1]).toBeLessThan(0.4)

    const exposure = imageColorMatrix({ ...none, exposure: 50 }, undefined) ?? []
    const mono = imageColorMatrix(undefined, 'mono') ?? []
    const both = imageColorMatrix({ ...none, exposure: 50 }, 'mono') ?? []
    expect(both).toEqual(after(mono, exposure))

    for (const filter of ['mono', 'sepia', 'vivid', 'fade', 'warm', 'cool'] as const) {
      expect(
        imageColorMatrix({ exposure: 40, contrast: -20, saturation: 30, temperature: 10, tint: -10 }, filter)?.slice(
          15,
        ),
      ).toEqual([0, 0, 0, 1, 0])
    }
  })
})

describe('corners and shapePoints', () => {
  it('clamps radii to half shorter side, scales overlapping 4-corner radii, and computes polygon/star corners', () => {
    expect([oneRadiusLimit(200, 120), oneRadiusLimit(150.25, 90.75), oneRadiusLimit(30, 300)]).toEqual([60, 45.375, 15])
    expect(drawnRadii(200, 120, 300)).toEqual([60, 60, 60, 60])
    expect(drawnRadii(200, 120, [300, 0, 0, 0])).toEqual([120, 0, 0, 0])
    const [tl, tr, br, bl] = drawnRadii(200, 120, [30, 300, 30, 30])
    expect(tl).toBeCloseTo(10.909, 3)
    expect(tr).toBeCloseTo(109.091, 3)
    expect([br, bl].map((v) => +v.toFixed(3))).toEqual([10.909, 10.909])

    const tri = shapePoints({ x: 10, y: 20, width: 160, height: 160 }, { kind: 'polygon', sides: 3, cornerRadius: 0 })
    expect(tri.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000])).toEqual([
      [90, 20],
      [170, 180],
      [10, 180],
    ])
    const star = shapePoints(
      { x: 0, y: 0, width: 200, height: 200 },
      { kind: 'star', points: 4, innerRadius: 0.5, cornerRadius: 0 },
    )
    expect(star).toHaveLength(8)
    expect(star[1]?.[0]).toBeCloseTo(100 + 50 * Math.SQRT1_2)

    const { into, half, limit } = cornerAt([0, 100], [0, 0], [60, 0])
    expect(into[0]).toBeCloseTo(Math.SQRT1_2)
    expect(half).toBeCloseTo(Math.PI / 4)
    expect(limit).toBeCloseTo(30)
    expect([drawnAtCorner(20, limit), drawnAtCorner(300, limit), drawnAtCorner(0, limit)]).toEqual([20, limit, 0])
  })
})

describe('boxPath and shapePath', () => {
  type GraphicLayer = Extract<SceneLayer, { type: 'graphic' }>
  type Radii = [number, number, number, number]
  type Place = { x?: number; y?: number; width: number; height: number }
  type Flips = { flipX?: boolean; flipY?: boolean }
  interface Swept {
    x: number
    y: number
    width: number
    height: number
    corners: Radii
  }

  const TOLERANCE = 0.001
  const ARGS = [2, 2, 4, 5, 6, 0]
  const cmdsOf = (path: { toCmds(): Float32Array; delete(): void }) => {
    const cmds = [...path.toCmds()]
    path.delete()
    return cmds
  }
  const shapeCmds = (box: Place, shape: GraphicLayer['props']['shape'], flips: Flips = {}) =>
    cmdsOf(shapePath(ck, { id: 'a', type: 'graphic', props: { x: 0, y: 0, ...box, ...flips, shape } } as GraphicLayer))
  const boxCmds = (box: Place, cornerRadius: number | Radii, flips: Flips = {}) =>
    cmdsOf(boxPath(ck, { x: 0, y: 0, ...box, ...flips, cornerRadius }))
  const skiaCmds = ({ x, y, width, height, corners: [a, b, c, d] }: Swept) =>
    cmdsOf(
      new ck.PathBuilder()
        .addRRect(Float32Array.of(x, y, x + width, y + height, a, a, b, b, c, c, d, d))
        .detachAndDelete(),
    )
  const near = (a: number[], b: number[]) =>
    a.length === b.length && a.every((n, i) => Math.abs(n - (b[i] ?? NaN)) <= TOLERANCE)

  const arcsOf = (cmds: number[]) => {
    const arcs: number[][] = []
    for (let i = 0; i < cmds.length;) {
      const verb = cmds[i] ?? 0
      if (verb === ck.CONIC_VERB) arcs.push(cmds.slice(i + 1, i + 5))
      i += 1 + (ARGS[verb] ?? 0)
    }
    return arcs.sort((p, q) => (p[0] ?? 0) - (q[0] ?? 0) || (p[1] ?? 0) - (q[1] ?? 0))
  }

  const mirroredCmds = (cmds: number[], { x = 0, y = 0, width, height }: Place, { flipX, flipY }: Flips) => {
    const out = [...cmds]
    for (let i = 0; i < out.length;) {
      const verb = out[i] ?? 0
      const args = ARGS[verb] ?? 0
      const points = verb === ck.CONIC_VERB ? 4 : args
      for (let k = 0; k < points; k += 2) {
        const at = i + 1 + k
        if (flipX) out[at] = 2 * x + width - (out[at] ?? 0)
        if (flipY) out[at + 1] = 2 * y + height - (out[at + 1] ?? 0)
      }
      i += 1 + args
    }
    return out
  }

  const swept = (count: number, seed: number): Swept[] => {
    let state = seed >>> 0
    const next = () => {
      state = (state + 0x6d2b79f5) >>> 0
      let t = state
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const pick = (from: number, to: number) => Math.round((from + next() * (to - from)) * 100) / 100
    return Array.from({ length: count }, () => {
      const place = { x: pick(-500, 1500), y: pick(-500, 1500), width: pick(1, 1200), height: pick(1, 1200) }
      const radius = () => (next() < 0.15 ? 0 : pick(0, Math.max(place.width, place.height) * 1.2))
      return { ...place, corners: [radius(), radius(), radius(), radius()] }
    })
  }
  const SWEPT = swept(60, 619)

  it('matches Skia radius scaling across swept boxes/rects and clamps single radii', () => {
    const size = { width: 200, height: 120 }
    expect(boxCmds(size, 600)).toEqual(boxCmds(size, 60))
    expect(boxCmds(size, 59)).not.toEqual(boxCmds(size, 60))
    expect(shapeCmds(size, { kind: 'rect', cornerRadius: 600 })).toEqual(
      shapeCmds(size, { kind: 'rect', cornerRadius: 60 }),
    )

    const badBox = SWEPT.filter(({ corners }) => corners.some((r) => r > 0)).filter((layer) => {
      const box = arcsOf(boxCmds(layer, layer.corners))
      const rect = arcsOf(skiaCmds(layer))
      return !(box.length === 4 && rect.length === 4 && box.every((arc, i) => near(arc, rect[i] ?? [])))
    })
    expect(badBox).toEqual([])

    const badRect = SWEPT.filter(
      ({ width, height, corners: [first, ...rest] }) =>
        !(width === height && first * 2 >= width && rest.every((r) => r === first)),
    ).filter(
      (layer) => !near(shapeCmds(layer, { kind: 'rect', cornerRadius: 0, corners: layer.corners }), skiaCmds(layer)),
    )
    expect(badRect).toEqual([])
  })

  it('clamps polygon/star corner radii at corner limits and mirrors flipped boxes and shapes', () => {
    for (const [size, shape, largest, top] of [
      [{ width: 100, height: 200 }, { kind: 'polygon', sides: 3, cornerRadius: 0 }, 39.04, 25.77],
      [{ width: 200, height: 200 }, { kind: 'star', points: 5, innerRadius: 0.382, cornerRadius: 0 }, 55.75, 12.36],
    ] as const) {
      const pts = shapePoints({ x: 0, y: 0, ...size }, shape)
      const limits = pts.map((at, i) => cornerAt(pts.at(i - 1) ?? at, at, pts[(i + 1) % pts.length] ?? at).limit)
      const most = Math.max(...limits)
      expect(most).toBeCloseTo(largest, 2)
      expect(limits[0]).toBeCloseTo(top, 2)
      expect(shapeCmds(size, { ...shape, cornerRadius: most * 10 })).toEqual(
        shapeCmds(size, { ...shape, cornerRadius: most }),
      )
      expect(shapeCmds(size, { ...shape, cornerRadius: limits[0] ?? 0 })).not.toEqual(
        shapeCmds(size, { ...shape, cornerRadius: most }),
      )
    }

    const place = { x: 40, y: 20, width: 200, height: 120 }
    const corners: Radii = [0, 10, 30, 60]
    for (const flips of [{ flipX: true }, { flipY: true }, { flipX: true, flipY: true }]) {
      expect(near(boxCmds(place, corners, flips), mirroredCmds(boxCmds(place, corners), place, flips))).toBe(true)
      for (const shape of [
        { kind: 'rect', cornerRadius: 0, corners },
        { kind: 'star', points: 5, innerRadius: 0.382, cornerRadius: 6 },
        { kind: 'path', d: 'M0 0 L60 20 L10 90 Z', fillRule: 'evenodd', drawnIn: { width: 100, height: 100 } },
      ] as GraphicLayer['props']['shape'][]) {
        expect(near(shapeCmds(place, shape, flips), mirroredCmds(shapeCmds(place, shape), place, flips))).toBe(true)
      }
    }
  })
})
