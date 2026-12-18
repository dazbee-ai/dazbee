import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import { childrenOf, readDesign } from '@dazbee/doc'
import { openTestStore } from '@dazbee/doc/test-store'
import { renderDesign, resourceCache } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { framesOf, inOrder, parseDesign } from '@dazbee/schema'

import { FIXTURES_DIR, loadFixtures } from './fixtures.ts'
import {
  at,
  comparePixels,
  decodePng,
  encodePng,
  fixtureResources,
  OUTPUT_DIR,
  REFERENCE_DIR,
  rgbaAt,
} from './pixels.ts'

/** Representative golden frames covering distinct rendering features (scripts, layout, fills, flips, images, masks, gradients, shadows, booleans, strokes, text effects/paint/styles). */
const CHECKED = new Set([
  'arabic-ad/sq',
  'auto-layout/sq',
  'english-sale-ad/sq',
  'fill-stacks/sq',
  'flips/plain',
  'flips/flipped-x',
  'hindi-ad/sq',
  'image-fills/sq',
  'shadows-and-gradients/sq',
  'shapes-and-booleans/sq',
  'strokes-and-effects/sq',
  'text-effects/shapes',
  'text-effects/extrusion',
  'text-paint/pt',
  'text-styles/pt',
])

/** Set to rewrite the reference images from the current renderer, after checking the output by eye. */
const UPDATE = process.env.UPDATE_REFERENCES === '1'
if (UPDATE && process.env.CI) throw new Error('UPDATE_REFERENCES rewrites the references, so CI must never set it')

const ck = await loadCanvasKit()
const resources = fixtureResources()
const cache = resourceCache(ck)
afterAll(() => cache.delete())

const fixtures = loadFixtures()
const cases = fixtures.flatMap(({ name, json }) => {
  const parsed = parseDesign(json)
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  const { design } = parsed
  return inOrder(design.pages).flatMap(([pageId]) =>
    framesOf(design, pageId)
      .filter(([frameId]) => CHECKED.has(`${name}/${frameId}`))
      .map(([frameId]) => ({ name, json, frameId })),
  )
})

describe('Node CPU render', () => {
  it.each(cases)('$name $frameId matches its reference image', ({ name, json, frameId }) => {
    const file = `${frameId}.png`
    const reference = join(REFERENCE_DIR, name, file)
    const out = join(OUTPUT_DIR, name)
    rmSync(join(out, file.replace('.png', '.actual.png')), { force: true })
    rmSync(join(out, file.replace('.png', '.diff.png')), { force: true })

    const rendered = renderDesign(ck, json, frameId, resources, cache)
    if (UPDATE) {
      mkdirSync(join(REFERENCE_DIR, name), { recursive: true })
      writeFileSync(reference, rendered.png)
      return
    }
    if (!existsSync(reference))
      throw new Error(`no reference image ${reference}; run with UPDATE_REFERENCES=1 and check it by eye`)

    const { differing, diff } = comparePixels(decodePng(ck, new Uint8Array(readFileSync(reference))), rendered)
    if (differing > 0) {
      mkdirSync(out, { recursive: true })
      writeFileSync(join(out, file.replace('.png', '.actual.png')), rendered.png)
      writeFileSync(join(out, file.replace('.png', '.diff.png')), encodePng(ck, diff))
    }
    expect(differing, `differing pixels; see ${out}`).toBe(0)
  })

  it('renders the same pixels twice in a row', () => {
    const [first] = cases
    if (!first) throw new Error('no cases')
    const a = renderDesign(ck, first.json, first.frameId, resources, cache)
    const b = renderDesign(ck, first.json, first.frameId, resources, cache)
    expect(comparePixels(a, b).differing).toBe(0)
  })
})

describe('pixel fixtures and helpers', () => {
  it('validates all fixtures, round-trips key designs through a document store, and rejects invalid fixtures', () => {
    expect(cases).toHaveLength(CHECKED.size)
    for (const { name, json } of fixtures) {
      const result = parseDesign(json)
      expect(result.success ? [] : result.errors, name).toEqual([])
      if (result.success && (name === 'carousel' || name === 'english-sale-ad' || name === 'stress')) {
        expect(readDesign(openTestStore(result.design)), name).toEqual(result.design)
      }
      if (result.success && name === 'carousel') {
        expect(inOrder(result.design.pages).map(([pageId]) => pageId)).toEqual(['p1', 'p2', 'p3'])
        const [square = [], portrait = []] = framesOf(result.design, 'p1').map(([frameId]) =>
          childrenOf(result.design, frameId),
        )
        expect(portrait.map(([, layer]) => layer.link)).toEqual(square.map(([, layer]) => layer.link))
        expect(portrait.map(([, layer]) => layer.props.y)).not.toEqual(square.map(([, layer]) => layer.props.y))
      }
      if (result.success && name === 'stress') expect(Object.keys(result.design.nodes)).toHaveLength(300)
    }

    const invalid = JSON.parse(readFileSync(join(FIXTURES_DIR, 'invalid', 'broken-parent-and-colour.json'), 'utf8'))
    expect(parseDesign(invalid)).toEqual({
      success: false,
      errors: [
        'nodes.box.props.fills.0.color: colours are #RRGGBBAA',
        'nodes.box.parentId: parent "missing-page" is neither a frame nor a layer',
      ],
    })
  })

  it('comparePixels, at, and rgbaAt read and diff pixels accurately', () => {
    const px = (...values: number[]) => ({ width: values.length / 4, height: 1, pixels: new Uint8Array(values) })
    const res = comparePixels(px(1, 2, 3, 255, 0, 0, 0, 255), px(1, 2, 3, 254, 0, 0, 0, 255))
    expect(res.differing).toBe(1)
    expect([...res.diff.pixels.subarray(0, 4)]).toEqual([255, 0, 255, 255])
    expect(() => comparePixels(px(0, 0, 0, 0), px(0, 0, 0, 0, 0, 0, 0, 0))).toThrow('differs from the reference')
    const square = {
      width: 2,
      height: 2,
      pixels: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 128]),
    }
    expect(at(square, 1, 0)).toEqual([0, 255, 0])
    expect(rgbaAt(square, 1, 1)).toEqual([255, 255, 255, 128])
  })
})
