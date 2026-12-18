import { describe, expect, it } from 'vitest'

import { loadFontFiles } from '@dazbee/fonts/node'
import { resourceCache, type Scene, type SceneLayer } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { type Design, type DesignInput, type ImagePaint, parseDesign } from '@dazbee/schema'

import { opacityAt } from './canvas/alpha-map.ts'
import {
  boxSide,
  CopyLost,
  type CopyMaker,
  copyOf,
  copySide,
  displayCopies,
  drawnSide,
  heldBytes,
  imageUses,
  madeCopy,
  SETTLE_MS,
} from './display-copies.ts'
import { NO_FONTS } from './font-loads.ts'
import { editorResources } from './resources.ts'
import { testCatalog } from './test-catalog.ts'
import { asked, halfPng, settle } from './test-display-copies.ts'
import { testEditor } from './test-editor.ts'

const ck = await loadCanvasKit()

describe('resources', () => {
  /** The PNG bytes of an image of a size, its left half opaque and its right half clear. */
  function halfPng(width: number, height: number): Uint8Array {
    const surface = ck.MakeSurface(width, height)
    if (!surface) throw new Error('no surface')
    const canvas = surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    const paint = new ck.Paint()
    paint.setColor(ck.Color(10, 200, 90, 1))
    canvas.drawRect(ck.XYWHRect(0, 0, width / 2, height), paint)
    paint.delete()
    const image = surface.makeImageSnapshot()
    const png = image.encodeToBytes()
    image.delete()
    surface.delete()
    if (!png) throw new Error('could not encode')
    return png
  }

  /** A design whose frame holds a photo layer for each asset id. */
  function designOf(assetIds: string[]): Design {
    const parsed = parseDesign({
      meta: { designId: 'd', name: 'D' },
      pages: { p: { name: 'Page', order: 'a0' } },
      frames: { f: { pageId: 'p', name: 'F', width: 750, height: 500, x: 0, y: 0, order: 'a0' } },
      nodes: Object.fromEntries(
        assetIds.map((assetId, i) => [
          assetId,
          {
            type: 'graphic',
            parentId: 'f',
            link: assetId,
            index: `a${i}`,
            name: assetId,
            props: {
              x: 0,
              y: 0,
              width: 750,
              height: 500,
              shape: { kind: 'rect' },
              fills: [{ type: 'image', assetId, fit: 'fill' }],
            },
          },
        ]),
      ),
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    return parsed.design
  }

  /** A design of two frames on two pages, each with a photo layer: `here` on page p, `there` on page q. */
  function twoPages(): Design {
    const one = designOf(['here'])
    const parsed = parseDesign({
      ...one,
      pages: { ...one.pages, q: { name: 'Other', order: 'a1' } },
      frames: { ...one.frames, g: { ...one.frames.f, pageId: 'q', order: 'a1', x: 2000 } },
      nodes: {
        ...one.nodes,
        there: {
          ...one.nodes.here,
          parentId: 'g',
          link: 'there',
          props: { ...one.nodes.here?.props, fills: [{ type: 'image', assetId: 'there', fit: 'fill' }] },
        },
      },
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    return parsed.design
  }

  /** A design whose one frame holds a line of words in `family`. */
  function wordsIn(family: string): DesignInput {
    return {
      meta: { designId: 'd', name: 'Words' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: { f: { pageId: 'p1', name: 'Square', width: 300, height: 80, x: 0, y: 0, order: 'a0' } },
      nodes: {
        t: {
          type: 'text',
          parentId: 'f',
          link: 't',
          index: 'a0',
          name: 'Words',
          props: {
            ...{ x: 10, y: 10, width: 280, height: 60, text: 'Big sale' },
            style: { fontFamily: family, fontSize: 40, color: '#000000FF' },
          },
        },
      },
    }
  }

  /** Editor resources opened with these images' bytes, counting what is fetched and said. */
  function opened(
    images: Record<string, Uint8Array>,
    copyMaker?: CopyMaker,
    fetchable: Record<string, Uint8Array> = {},
  ) {
    const fetched: string[] = []
    const said: string[] = []
    const done = new AbortController()
    const resources = editorResources({
      ck,
      cache: resourceCache(ck),
      first: { fonts: [], fallbackFamilies: [], images },
      firstFonts: NO_FONTS,
      sources: {
        assetBytes: (assetId) => {
          fetched.push(assetId)
          const bytes = fetchable[assetId]
          return bytes ? Promise.resolve(bytes) : new Promise(() => {})
        },
      },
      connected: () => true,
      status: (line) => said.push(line),
      signal: done.signal,
      ...(copyMaker ? { copyMaker } : {}),
    })
    return { resources, fetched, said, done }
  }

  describe('editorResources', () => {
    it("draws an image from its display copy, with its own size and an alpha map in the image's own pixels", () => {
      const { resources, done } = opened({ photo: halfPng(2400, 1600) })
      const drawn = resources.screen(designOf(['photo']))
      expect(drawn.images.get('photo')?.width()).toBe(1024)
      expect(drawn.imageSizes?.get('photo')).toEqual({ width: 2400, height: 1600 })
      const map = resources.alpha('photo')
      expect([map?.imageWidth, map?.imageHeight]).toEqual([2400, 1600])
      expect(map && opacityAt(map, 1100, 800)).toBe(1)
      expect(map && opacityAt(map, 1300, 800)).toBe(0)
      resources.destroy()
      done.abort()
    })

    it("says once that an image's bytes don't open, draws it clear, and never fetches it again", () => {
      const { resources, fetched, said, done } = opened({ bad: new Uint8Array([1, 2, 3]) })
      const design = designOf(['bad'])
      const drawn = resources.screen(design)
      resources.screen(design)
      expect(drawn.images.get('bad')?.width()).toBe(1)
      expect(fetched).toEqual([])
      expect(said).toEqual(['Error: an image could not be opened'])
      resources.destroy()
      done.abort()
    })

    it('gets an image ready to draw only once the image worker has made its copy, so nothing draws it clear', async () => {
      const jobs: (() => void)[] = []
      const maker: CopyMaker = (bytes, side) =>
        new Promise((resolve) => jobs.push(() => resolve(madeCopy(ck, bytes, side))))
      const { resources, done } = opened({}, maker, { photo: halfPng(2400, 1600) })
      let ready = false
      const preparing = resources.prepareImages(['photo']).then(() => {
        ready = true
      })
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect([ready, jobs.length]).toEqual([false, 1])
      jobs[0]?.()
      await preparing
      expect(
        resources
          .screen(designOf(['photo']))
          .images.get('photo')
          ?.width(),
      ).toBe(1024)
      resources.destroy()
      done.abort()
    })

    it('asks for the brand’s logo where a picture is bound to it, once the brand kit’s values are set', () => {
      const { resources, fetched, done } = opened({})
      const design = designOf(['old-logo'])
      Object.assign(design.nodes['old-logo'] as object, { bindings: { image: 'brand:logo' } })
      resources.screen(design, ['f'])
      expect(fetched).toEqual(['old-logo'])
      resources.setVariables({ 'brand:logo': 'new-logo' })
      resources.screen(design, ['f'])
      expect(fetched).toEqual(['old-logo', 'new-logo'])
      resources.destroy()
      done.abort()
    })

    it("loads an export's images as bytes, decoding none", async () => {
      const photo = halfPng(1200, 800)
      const { resources, fetched, done } = opened({}, undefined, { there: photo })
      resources.load(twoPages(), ['g'])
      await resources.loaded()
      expect(fetched).toEqual(['there'])
      expect(resources.bytes().images.there).toBe(photo)
      expect(resources.resources().images.has('there')).toBe(false)
      resources.destroy()
      done.abort()
    })

    it("draws a text in a shipped family in the brand's upload of that family's name, and in our file for a brand without one", async () => {
      // A file of other letters under the name of a font we ship, and the same file under a name of its own.
      const upload = new Uint8Array(loadFontFiles().find((f) => f.file === 'NotoSans-Bold.ttf')?.bytes ?? [])
      const pixels = async (family: string, faces: Parameters<typeof testCatalog>[0]) => {
        const editor = await testEditor(wordsIn(family), { sources: testCatalog(faces).sources })
        const drawn = editor.core.exportPixels('f')
        editor.end()
        return Buffer.from(drawn)
      }
      const uploaded = await pixels('Noto Naskh Arabic', [{ family: 'Noto Naskh Arabic', bytes: upload }])
      const ownName = await pixels('Own Sans', [{ family: 'Own Sans', bytes: upload }])
      const shipped = await pixels('Noto Naskh Arabic', [])
      expect(uploaded.equals(ownName)).toBe(true)
      expect(shipped.equals(uploaded)).toBe(false)
    })
  })
})

describe('display-copies', () => {
  const PNG_2400 = halfPng(2400, 1600)
  const PNG_600 = halfPng(600, 400)
  const PNG_1200 = halfPng(1200, 800)

  const fill = (assetId: string, more: Partial<ImagePaint> = {}): ImagePaint =>
    ({ type: 'image', assetId, fit: 'fill', opacity: 1, visible: true, ...more }) as ImagePaint
  const layer = (props: Record<string, unknown>, children: SceneLayer[] = []) =>
    ({ id: 'l', type: 'graphic', props, children }) as unknown as SceneLayer
  const scene = (fills: ImagePaint[], layers: SceneLayer[]): Scene => ({
    frameId: 'f',
    width: 1000,
    height: 500,
    fills,
    layers,
  })
  const BIG = { width: 6000, height: 4000 }

  describe('display-copy sizing & usage math', () => {
    it('picks copy step bounds, computes drawnSide across fill/fit/crop/tile, and walks nested scene uses', () => {
      expect([copySide(BIG, 0), copySide(BIG, 1025), copySide(BIG, 4097), copySide(BIG, 4097, 4096)]).toEqual([
        1024, 2048, 6000, 4096,
      ])
      expect(copySide({ width: 800, height: 600 }, 3000)).toBe(800)

      const crop = fill('a', { fit: 'crop', crop: { x: 0, y: 0, width: 600, height: 400 } })
      expect(drawnSide(BIG, [{ fill: crop, box: { width: 100, height: 400 / 6 } }], 1)).toBeCloseTo(1000)
      expect(drawnSide(BIG, [{ fill: fill('a', { fit: 'tile', tileScale: 0.5 }), box: BIG }], 0.5)).toBe(1500)
      expect(boxSide([{ fill: fill('a'), box: { width: 50, height: 400 } }], 2)).toBe(800)

      const uses = imageUses([
        scene(
          [fill('back')],
          [
            layer({ width: 200, height: 100, fills: [fill('photo')] }, [
              layer({ width: 40, height: 20, strokes: [{ paint: fill('photo') }] }),
            ]),
          ],
        ),
      ])
      expect([...uses.keys()].sort()).toEqual(['back', 'photo'])
      expect(uses.get('photo')?.map((u) => u.box)).toEqual([
        { width: 200, height: 100 },
        { width: 40, height: 20 },
      ])
    })

    it('shrinks images via copyOf and madeCopy preserving aspect ratio and alpha, and returns null for bad bytes', () => {
      const image = ck.MakeImageFromEncoded(PNG_2400)
      if (!image) throw new Error('no image')
      const copy = copyOf(ck, image, 1024)
      expect([copy.width(), copy.height()]).toEqual([1024, 683])
      expect(copyOf(ck, image, 4096)).toBe(image)
      copy.delete()
      image.delete()

      const made = madeCopy(ck, PNG_2400, 1024)
      expect([made?.width, made?.height, made?.own]).toEqual([1024, 683, { width: 2400, height: 1600 }])
      expect(made?.pixels[(1000 + 300 * 1024) * 4 + 3]).toBe(0)
      expect(madeCopy(ck, new Uint8Array([1, 2, 3]), 1024)).toBeNull()
    })
  })

  describe('displayCopies', () => {
    const sideOf = (made: ReturnType<typeof displayCopies>, assetId: string) => {
      const image = made.images().get(assetId)
      return image ? Math.max(image.width(), image.height()) : undefined
    }

    it('creates initial step copies, upgrades on settled zoom, cancels on zoom-out, and skips small/corrupt images', () => {
      const waits: { ms: number; run: () => void; cancelled: boolean }[] = []
      let changes = 0
      const failed: string[] = []
      const bytes: Record<string, Uint8Array> = { photo: PNG_2400, small: PNG_600, bad: new Uint8Array([1, 2, 3]) }
      const made = displayCopies({
        ck,
        encoded: (id) => bytes[id],
        changed: () => changes++,
        failed: (id) => failed.push(id),
        after: (ms, run) => {
          const wait = { ms, run, cancelled: false }
          waits.push(wait)
          return () => {
            wait.cancelled = true
          }
        },
      })
      expect(made.make(['photo', 'small', 'bad', 'coming'])).toBe(true)
      expect([sideOf(made, 'photo'), sideOf(made, 'small'), failed]).toEqual([1024, 600, ['bad']])
      expect(made.sizes().get('photo')).toEqual({ width: 2400, height: 1600 })
      expect(made.sizes().has('small')).toBe(false)

      const uses = new Map([['photo', [{ fill: fill('photo'), box: { width: 750, height: 500 } }]]])
      made.show(uses, 2)
      made.show(uses, 1)
      expect(waits[0]?.cancelled).toBe(true)

      made.show(uses, 3)
      expect(waits.at(-1)?.ms).toBe(SETTLE_MS)
      waits.at(-1)?.run()
      expect([sideOf(made, 'photo'), made.sizes().has('photo'), changes]).toEqual([2400, false, 1])
      made.destroy()
    })

    it('handles async maker retries, CopyLost immunity, sync throws, and post-destroy drops', async () => {
      const { made, jobs, failed } = asked({ photo: PNG_2400 })
      made.make(['photo'])
      await settle()
      jobs[0]?.answer(new CopyLost('worker reset'))
      await settle()
      made.make(['photo'])
      await settle()
      jobs[1]?.answer(new Error('decode error'))
      await settle()
      made.make(['photo'])
      await settle()
      expect(failed).toEqual([])
      jobs[2]?.answer(new Error('decode error'))
      await settle()
      expect(failed).toEqual(['photo'])
      made.destroy()

      const dropped = asked({ photo: PNG_2400 })
      dropped.made.make(['photo'])
      dropped.made.destroy()
      dropped.jobs[0]?.answer()
      await settle()
      expect([dropped.changes(), dropped.made.images().size]).toEqual([0, 0])
    })

    it('evicts least-recently-drawn copies past budget while retaining copies drawn on the shown page', () => {
      const one = heldBytes({ width: () => 1024, height: () => 683 } as never)
      expect(one).toBeCloseTo((1024 * 683 * 4 * 7) / 3)
      const drawing = (...assetIds: string[]) =>
        new Map(assetIds.map((assetId) => [assetId, [{ fill: fill(assetId), box: { width: 300, height: 200 } }]]))

      const made = displayCopies({ ck, encoded: () => PNG_1200, changed: () => {}, budget: 2.5 * one })
      for (const id of ['a', 'b', 'c']) {
        made.show(drawing(id), 1)
        made.make([id])
      }
      expect([...made.images().keys()].sort()).toEqual(['b', 'c'])

      const pinned = displayCopies({ ck, encoded: () => PNG_1200, changed: () => {}, budget: one })
      pinned.show(drawing('a', 'b', 'c'), 1)
      pinned.make(['a', 'b', 'c'])
      expect(pinned.images().size).toBe(3)
      pinned.show(drawing('c'), 1)
      expect([...pinned.images().keys()]).toEqual(['c'])
      made.destroy()
      pinned.destroy()
    })
  })
})
