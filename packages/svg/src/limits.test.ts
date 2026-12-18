import { beforeAll, describe, expect, it } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import { loadCanvasKit } from '@dazbee/renderer/node'

import { SvgError, svgToLayers } from './convert.ts'
import {
  MAX_ALL_CLIP_SHAPES,
  MAX_ALL_STOPS,
  MAX_CHARACTERS,
  MAX_CLIP_SHAPES,
  MAX_DASH_LENGTHS,
  MAX_DEPTH,
  MAX_EFFECT_AREA,
  MAX_EFFECT_DEPTH,
  MAX_EFFECTS,
  MAX_LAYER_EFFECTS,
  MAX_LAYERS,
  MAX_PATH_POINTS,
  MAX_POINTS,
  MAX_STOPS,
} from './limits.ts'
import { growth, MAX_GROWTH, timesAsLong } from './test-growth.ts'
import { hugePath, NESTED_BLURS } from './test-hostile-files.ts'

let ck: CanvasKit

beforeAll(async () => {
  ck = await loadCanvasKit()
})

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">${body}</svg>`
const square = '<rect width="9" height="9"/>'
const times = (count: number, text: string) => text.repeat(count)
const path = (count: number, y = 0) =>
  `<path d="M0 ${y}${Array.from({ length: count - 1 }, (_, i) => `L${(i % 99) + 1} ${y + (i % 2)}`).join('')}"/>`

const problem = (text: string) => {
  try {
    svgToLayers(ck, text)
  } catch (error) {
    return error instanceof SvgError ? error.problem : String(error)
  }
  return 'none'
}

const refusal = (text: string): string => {
  try {
    svgToLayers(ck, text)
  } catch (error) {
    if (error instanceof SvgError && error.problem === 'too-big') return error.detail ?? ''
    throw error
  }
  return 'read'
}

function copiesAndJoins(text: string) {
  const made = { copies: 0, joins: 0 }
  const Path = new Proxy(ck.Path, {
    get: (target, key) =>
      key === 'MakeFromOp'
        ? (...args: Parameters<typeof target.MakeFromOp>) => {
            made.joins++
            return target.MakeFromOp(...args)
          }
        : Reflect.get(target, key),
  })
  const PathBuilder = new Proxy(ck.PathBuilder, {
    construct: (target, args) => {
      made.copies++
      return Reflect.construct(target, args)
    },
  })
  const counting = new Proxy(ck, {
    get: (target, key) => (key === 'Path' ? Path : key === 'PathBuilder' ? PathBuilder : Reflect.get(target, key)),
  })
  try {
    svgToLayers(counting, text)
  } catch (error) {
    if (error instanceof SvgError && error.problem === 'too-big') return { said: error.detail ?? '', ...made }
    throw error
  }
  return { said: 'read', ...made }
}

describe('SVG complexity limits and linear-time guarantees', () => {
  it('enforces exact tally limits: path points (zero-copy hugePath), dashes, gradient stops, clip shapes (zero-join) and text chars', () => {
    const huge = copiesAndJoins(hugePath())
    expect(huge.said).toBe('one of its paths has more than 250,000 points')
    expect(huge.copies).toBe(0)

    // Reuse one MAX_PATH_POINTS string to verify exact single-path cap and combined clip+shape total-points cap.
    const maxPath = path(MAX_PATH_POINTS)
    expect(refusal(svg(maxPath.replace('"/>', 'L1 1"/>')))).toBe('one of its paths has more than 250,000 points')
    expect(refusal(svg(`<clipPath id="c">${maxPath}</clipPath><g clip-path="url(#c)">${maxPath}${square}</g>`))).toBe(
      'its paths have more than 500,000 points in all',
    )

    expect(refusal(svg('<line x2="1000" stroke="red" stroke-dasharray="0.02"/>'))).toBe('read')
    expect(refusal(svg('<line x2="1000" stroke="red" stroke-dasharray="0.005"/>'))).toBe(
      'its dashed strokes draw more than 100,000 dashes',
    )
    expect(
      refusal(svg(`<line x2="100" stroke="red" stroke-dasharray="${times(MAX_DASH_LENGTHS + 1, '1 ').trim()}"/>`)),
    ).toBe(`one of its dash patterns lists more than ${MAX_DASH_LENGTHS} lengths`)

    const gradient = (count: number) =>
      `<linearGradient id="g">${Array.from({ length: count }, (_, i) => `<stop offset="${i / count}" stop-color="#${String((i % 9) + 1).repeat(6)}"/>`).join('')}</linearGradient>`
    expect(refusal(svg(`${gradient(MAX_STOPS + 1)}<rect fill="url(#g)" width="9" height="9"/>`))).toBe(
      `one of its gradients has more than ${MAX_STOPS} stops`,
    )
    expect(
      refusal(svg(gradient(200) + times(MAX_ALL_STOPS / 200 + 1, '<rect fill="url(#g)" width="9" height="9"/>'))),
    ).toBe('its gradients have more than 20,000 stops in all')

    const shapes = (count: number) =>
      Array.from(
        { length: count },
        (_, i) => `<rect x="${(i % 50) * 2}" y="${Math.floor(i / 50) * 2}" width="1" height="1"/>`,
      ).join('')
    const clipped = (count: number, uses = 1) =>
      svg(`<clipPath id="c">${shapes(count)}</clipPath>${times(uses, `<g clip-path="url(#c)">${square}</g>`)}`)
    const tooManyClips = copiesAndJoins(clipped(MAX_CLIP_SHAPES + 1))
    expect(tooManyClips.said).toBe(`one of its clip paths joins more than ${MAX_CLIP_SHAPES} shapes`)
    expect(tooManyClips.joins).toBe(0)
    expect(refusal(clipped(50, MAX_ALL_CLIP_SHAPES / 50 + 1))).toBe('its clip paths join more than 1,000 shapes in all')

    expect(refusal(svg(`<text y="20">${'a'.repeat(MAX_CHARACTERS + 1)}</text>`))).toBe(
      'its texts have more than 100,000 characters',
    )
    expect(MAX_POINTS).toBe(MAX_PATH_POINTS * 2)
  })

  it('enforces layer/effect depth, per-layer/total effects, offscreen effect area, and total layer count limits', () => {
    const blur = '<filter id="b"><feGaussianBlur stdDeviation="2"/></filter>'
    const started = performance.now()
    expect(refusal(NESTED_BLURS)).toBe(`its blurs and shadows nest more than ${MAX_EFFECT_DEPTH} deep`)
    expect(performance.now() - started).toBeLessThan(1000)

    const nestedBlur = (d: number) => svg(`${blur}${'<g filter="url(#b)">'.repeat(d)}${square}${'</g>'.repeat(d)}`)
    expect(refusal(nestedBlur(MAX_EFFECT_DEPTH))).toBe('read')
    expect(refusal(nestedBlur(MAX_EFFECT_DEPTH + 1))).toBe(
      `its blurs and shadows nest more than ${MAX_EFFECT_DEPTH} deep`,
    )

    const nestedGroups = (d: number) => svg(`${'<g>'.repeat(d - 1)}${square}${'</g>'.repeat(d - 1)}`)
    expect(refusal(nestedGroups(MAX_DEPTH))).toBe('read')
    expect(refusal(nestedGroups(MAX_DEPTH + 1))).toBe(`its layers nest more than ${MAX_DEPTH} deep`)

    const shadows = (count: number) =>
      `<filter id="s">${Array.from({ length: count }, (_, i) => `<feOffset in="SourceAlpha" dy="${i + 1}" result="r${i}"/>`).join('')}<feMerge>${Array.from({ length: count }, (_, i) => `<feMergeNode in="r${i}"/>`).join('')}<feMergeNode in="SourceGraphic"/></feMerge></filter>`
    expect(refusal(svg(`${shadows(MAX_LAYER_EFFECTS + 1)}<rect filter="url(#s)" width="9" height="9"/>`))).toBe(
      `one of its layers has more than ${MAX_LAYER_EFFECTS} blurs and shadows`,
    )
    expect(refusal(svg(`${blur}${times(MAX_EFFECTS + 1, '<rect filter="url(#b)" width="9" height="9"/>')}`))).toBe(
      `it has more than ${MAX_EFFECTS} blurs and shadows`,
    )

    const wide = '<filter id="w"><feGaussianBlur stdDeviation="50"/></filter>'
    expect(
      refusal(svg(wide + times(MAX_EFFECT_AREA / 16 + 1, '<rect filter="url(#w)" width="100" height="100"/>'))),
    ).toBe(`its blurs and shadows draw more than ${MAX_EFFECT_AREA} times its own area`)

    expect(refusal(svg(times(MAX_LAYERS, square)))).toBe('it has more than 5,000 layers')
  })

  it('handles comment/CSS floods and fanned styleOf lookups in linear time without quadratic blowup', () => {
    for (const flood of [
      { name: 'comments', file: (n: number) => `${'<!--a-->'.repeat(n)}x`, tenth: 500, problem: 'unreadable' },
      {
        name: 'no braces',
        file: (n: number) => svg(`<style>${'a'.repeat(n)}</style><rect width="5" height="5"/>`),
        tenth: 10_000,
        problem: 'none',
      },
      {
        name: 'open comments',
        file: (n: number) => svg(`<style>${'/*'.repeat(n)}</style><rect width="5" height="5"/>`),
        tenth: 5_000,
        problem: 'none',
      },
    ]) {
      const grown = growth(problem, flood.file(flood.tenth), flood.file(flood.tenth * 10))
      expect(grown.result, flood.name).toBe(flood.problem)
      expect(grown.times, flood.name).toBeLessThan(MAX_GROWTH)
    }

    const fanned = (head: string, body: string) =>
      svg(
        `${head}<defs>${body}<g id="f1">${times(24, '<use href="#t"/>')}</g><g id="f2">${times(24, '<use href="#f1"/>')}</g></defs>${times(24, '<use href="#f2"/>')}${square}`,
      )
    const safeRead = (text: string) => {
      try {
        svgToLayers(ck, text)
      } catch (error) {
        if (!(error instanceof SvgError)) throw error
      }
    }
    const attrs = Array.from({ length: 1000 }, (_, i) => `a${i}=""`).join(' ')
    expect(
      timesAsLong(
        () => safeRead(fanned('', `<g id="t" ${attrs}/>`)),
        () => safeRead(fanned('', '<g id="t"/>')),
      ).times,
    ).toBeLessThan(3)
    const rules = Array.from({ length: 250 }, (_, i) => `.c${i}{fill:red}`).join('')
    const body = `<g id="t" class="${Array.from({ length: 30 }, (_, i) => `k${i}`).join(' ')}"/>`
    expect(
      timesAsLong(
        () => safeRead(fanned(`<style>${rules}</style>`, body)),
        () => safeRead(fanned('', body)),
      ).times,
    ).toBeLessThan(3)
  })
})
