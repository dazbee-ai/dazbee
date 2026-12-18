// Consolidated cache & colour-pick suite: resourceCache decode/invalidation/pixel parity,
// paragraphCache + layerPictures + sceneMemo zero-rebuild parity (#36), and 1x export colour-picker loupe & click parity.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

import { type TestEditor, testEditor } from '@dazbee/editor/test-editor'
import {
  drawScene,
  layerPictures,
  paragraphCache,
  render,
  renderDesign,
  type ResourceBytes,
  resourceCache,
  sceneMemo,
  textMeasure,
} from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { framesOf, inOrder, parseDesign, type Point } from '@dazbee/schema'

import { loadFixtures } from './fixtures.ts'
import { comparePixels, cpuRender, fixtureResources, type Pixels } from './pixels.ts'

const ck = await loadCanvasKit()
const bytes = fixtureResources()
const sharedCache = resourceCache(ck)
const resources = sharedCache.resources(bytes)
const paragraphs = paragraphCache()
const layers = layerPictures()
const scenes = sceneMemo()
const measure = textMeasure(ck, resources)

afterAll(() => {
  layers.delete()
  paragraphs.delete()
  sharedCache.delete()
})
afterEach(() => vi.restoreAllMocks())

const REPRESENTATIVE = new Set([
  'arabic-ad/sq',
  'english-sale-ad/sq',
  'image-fills/sq',
  'shadows-and-gradients/sq',
  'text-effects/extrusion',
  'stress/sq',
])

const cases = loadFixtures().flatMap(({ name, json }) => {
  const parsed = parseDesign(json)
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  const { design } = parsed
  return inOrder(design.pages).flatMap(([pageId]) =>
    framesOf(design, pageId)
      .filter(([frameId]) => REPRESENTATIVE.has(`${name}/${frameId}`))
      .map(([frameId]) => ({ name, json, design, pageId, frameId, label: `${name} ${frameId}` })),
  )
})

function decodes(run: () => void) {
  const images = vi.spyOn(ck, 'MakeImageFromEncoded')
  const fonts = vi.spyOn(ck.TypefaceFontProvider, 'Make')
  run()
  const counts = { images: images.mock.calls.length, fontSets: fonts.mock.calls.length }
  images.mockRestore()
  fonts.mockRestore()
  return counts
}

function drawCached(scene: ReturnType<typeof render>) {
  const surface = ck.MakeSurface(scene.width, scene.height)
  if (!surface) throw new Error('no surface')
  try {
    drawScene(ck, surface.getCanvas(), scene, { ...resources, paragraphs, layers })
    const image = surface.makeImageSnapshot()
    const pixels = image.readPixels(0, 0, {
      width: scene.width,
      height: scene.height,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB,
    })
    image.delete()
    if (!(pixels instanceof Uint8Array)) throw new Error('no pixels')
    return { width: scene.width, height: scene.height, pixels }
  } finally {
    surface.dispose()
  }
}

describe('resourceCache, paragraphCache, and layerPictures (#36)', () => {
  it.each(cases)(
    '$label matches uncached CPU render and reuses cached paragraphs & layer pictures on second draw',
    ({ json, design, frameId }) => {
      const cached = renderDesign(ck, json, frameId, bytes, sharedCache)
      // Verify uncached vs resourceCache on first & stress frames without decoding every fixture twice.
      if (frameId === 'sq' && (design.meta.name.includes('English') || Object.keys(design.nodes).length >= 300)) {
        const fresh = renderDesign(ck, json, frameId, bytes)
        expect(comparePixels(fresh, cached).differing).toBe(0)
      }
      expect(comparePixels(cached, drawCached(render(design, frameId, scenes, measure))).differing).toBe(0)
      const builds = vi.spyOn(ck.ParagraphBuilder, 'MakeFromFontCollection')
      const recorders = vi.spyOn(ck, 'PictureRecorder')
      expect(comparePixels(cached, drawCached(render(design, frameId, scenes, measure))).differing).toBe(0)
      expect(builds).not.toHaveBeenCalled()
      expect(recorders).not.toHaveBeenCalled()
    },
  )

  it('decodes nothing on repeat renders, re-decodes only changed images/fonts, and recovers from corrupt bytes', () => {
    const [c] = cases
    if (!c) throw new Error('no cases')
    const own = resourceCache(ck)
    try {
      expect(decodes(() => renderDesign(ck, c.json, c.frameId, bytes, own))).toEqual({
        images: Object.keys(bytes.images).length,
        fontSets: 1,
      })
      expect(decodes(() => renderDesign(ck, c.json, c.frameId, bytes, own))).toEqual({ images: 0, fontSets: 0 })

      const [first, ...rest] = Object.keys(bytes.images)
      if (!first) throw new Error('no images')
      const changed: ResourceBytes = {
        ...bytes,
        images: { ...bytes.images, [first]: new Uint8Array(bytes.images[first] as Uint8Array) },
      }
      expect(decodes(() => own.resources(changed))).toEqual({ images: 1, fontSets: 0 })
      const fewer: ResourceBytes = {
        ...bytes,
        images: Object.fromEntries(rest.map((id) => [id, bytes.images[id] as Uint8Array])),
      }
      expect([...own.resources(fewer).images.keys()].sort()).toEqual([...rest].sort())
      own.resources(bytes)

      expect(decodes(() => own.resources({ ...bytes, fonts: [...bytes.fonts] }))).toEqual({ images: 0, fontSets: 0 })
      expect(decodes(() => own.resources({ ...bytes, fonts: bytes.fonts.slice(1) }))).toEqual({
        images: 0,
        fontSets: 1,
      })

      expect(() => own.resources({ ...bytes, images: { broken: new Uint8Array([1, 2, 3]) } })).toThrow('asset "broken"')
      expect(own.resources(bytes).images.size).toBe(Object.keys(bytes.images).length)
    } finally {
      own.delete()
    }
  })
})

describe('colour picker (1x CPU export parity)', () => {
  const POINTS = 16
  const ZOOMS = [0.37, 4] as const
  const STAGE = { width: 1280, height: 760 }
  const MARGIN = 80
  const ALPHA_CUT = 6

  function seeded(name: string, width: number, height: number): [number, number][] {
    let state = [...name].reduce((hash, c) => (hash * 31 + c.charCodeAt(0)) >>> 0, 7)
    const next = () => {
      state = (state + 0x6d2b79f5) >>> 0
      let t = state
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
    }
    return Array.from({ length: POINTS }, () => [Math.floor(next() * width), Math.floor(next() * height)])
  }

  function cell({ width, height, pixels }: Pixels, x: number, y: number): number[] {
    if (x < 0 || y < 0 || x >= width || y >= height) return [0, 0, 0, 0]
    return [...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)]
  }
  function windowOf(frame: Pixels, left: number, top: number, side: number): Uint8Array {
    const out = new Uint8Array(side * side * 4)
    for (let row = 0; row < side; row++)
      for (let col = 0; col < side; col++) out.set(cell(frame, left + col, top + row), (row * side + col) * 4)
    return out
  }
  const hexOf = ([r = 0, g = 0, b = 0]: number[]) =>
    `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`.toUpperCase()

  function reach(e: TestEditor, frameId: string, x: number, y: number): Point {
    const at = e.core.stagePoint(x + 0.5, y + 0.5, frameId)
    if (at.x >= MARGIN && at.y >= MARGIN && at.x <= STAGE.width - MARGIN && at.y <= STAGE.height - MARGIN) return at
    e.core.input.pointer({
      type: 'wheel',
      at: { x: STAGE.width / 2, y: STAGE.height / 2 },
      button: 0,
      detail: 0,
      shiftKey: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      pointerType: 'mouse',
      deltaX: at.x - STAGE.width / 2,
      deltaY: at.y - STAGE.height / 2,
      deltaMode: 0,
    })
    e.core.redraw()
    return e.core.stagePoint(x + 0.5, y + 0.5, frameId)
  }

  const pickCases = cases.filter((c) =>
    ['english-sale-ad sq', 'image-fills sq', 'shadows-and-gradients sq', 'text-effects extrusion'].includes(c.label),
  )

  it.each(pickCases)(
    'shows and picks exact 1x export pixels at 37% and 400% zoom on $label',
    async ({ name, json, design, pageId, frameId }) => {
      const frame = design.frames[frameId]
      if (!frame) throw new Error(`no frame ${frameId}`)
      const e = await testEditor(design, {
        viewport: STAGE,
        sources: { assetBytes: (id) => Promise.resolve(bytes.images[id] ?? new Uint8Array()) },
      })
      try {
        e.core.showPage(pageId)
        const expected = cpuRender(ck, { name, json, frameId }, bytes, sharedCache)
        const points = seeded(`${name}/${frameId}`, frame.width, frame.height)
        for (const zoom of ZOOMS) {
          const picked = e.core.pickColour()
          e.core.zoomTo(zoom)
          for (const [x, y] of points) {
            const stage = reach(e, frameId, x, y)
            e.mouse.move(stage.x, stage.y)
            await vi.waitFor(() => expect(e.modules.colourPick.shown()?.state).not.toBe('drawing'), { timeout: 20_000 })
            const shown = e.modules.colourPick.shown()
            const atPx = cell(expected, x, y)
            const opaque = (atPx[3] ?? 0) >= ALPHA_CUT
            expect(shown?.state, `${frameId} at ${x}, ${y}`).toBe(opaque ? 'colour' : 'clear')
            expect(shown?.hex ?? null).toBe(opaque ? hexOf(atPx) : null)
            const win = shown?.window
            expect(win).toMatchObject({ frameId, x, y })
            const side = win?.size ?? 0
            const half = (side - 1) / 2
            const pixels = win?.pixels ?? new Uint8Array()
            const want = windowOf(expected, x - half, y - half, side)
            expect(
              pixels.findIndex((v, i) => v !== want[i]),
              `${frameId} loupe at ${x},${y}`,
            ).toBe(-1)
          }
          const [x, y] = points.find(([px, py]) => (cell(expected, px, py)[3] ?? 0) >= ALPHA_CUT) ?? [0, 0]
          const stage = reach(e, frameId, x, y)
          e.mouse.click(stage.x, stage.y)
          expect(await picked).toBe(hexOf(cell(expected, x, y)))
        }
      } finally {
        e.end()
      }
    },
  )
})
