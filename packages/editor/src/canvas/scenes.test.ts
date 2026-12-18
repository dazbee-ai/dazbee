import { resolveObjectURL } from 'node:buffer'

import { describe, expect, it } from 'vitest'

import { openSession, type Session } from '@dazbee/doc'
import { openTestStore } from '@dazbee/doc/test-store'
import { makeResources, outlineOf, resourceCache, type Scene, type SceneLayer } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { type Design, parseDesign, type Variables } from '@dazbee/schema'

import { NO_FONTS } from '../font-loads.ts'
import { sessionOf } from '../layers/test-boxes.ts'
import { type EditorResources, editorResources } from '../resources.ts'
import { fitFrameSize, framePainter, MAX_PAINT_SIDE } from './frame-painter.ts'
import type { Frame } from './frames.ts'
import { findLayer, frameScenes, outlinePathOf } from './scenes.ts'
import { layer, RED } from './test-layers.ts'
import { GHOST_SIDE, thumbnailCache } from './thumbnails.ts'

const ck = await loadCanvasKit()

describe('scenes', () => {
  /** A layer's outline path data, its outline made as the hit test's is. */
  const pathOf = (layer: SceneLayer) => outlinePathOf(layer, (l) => outlineOf(ck, l))

  const NO_VARIABLES: Variables = {}
  const SQ: Frame = { id: 'sq', pageId: 'p', name: 'Square', x: 0, y: 0, width: 1080, height: 1080 }
  /** A square frame holding an ellipse and a second frame holding a box. */
  const TWO_FRAMES = {
    meta: { designId: 'd', name: 'D' },
    pages: { p: { name: 'P', order: 'a0' } },
    frames: {
      sq: { pageId: 'p', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
      other: { pageId: 'p', name: 'Other', width: 1080, height: 1080, x: 1280, y: 0, order: 'a1' },
    },
    nodes: {
      oval: {
        type: 'graphic' as const,
        parentId: 'sq',
        link: 'oval',
        index: 'a0',
        name: 'Oval',
        props: { x: 100, y: 100, width: 200, height: 100, shape: { kind: 'ellipse' as const } },
      },
      box: {
        type: 'graphic' as const,
        parentId: 'other',
        link: 'box',
        index: 'a0',
        name: 'Box',
        props: { x: 100, y: 100, width: 200, height: 100, shape: { kind: 'rect' as const } },
      },
    },
  }

  /** The commands of path data, in order, without their numbers. */
  const commands = (d: string) => d.replace(/[^A-Za-z]/g, '')

  /**
   * The scenes over a session's design, as `drawn` gives it, with no fonts and the brand kit's
   * variables `variables` gives; `arrive` tells them fonts or images arrived.
   */
  function scenesOver(
    session: Session,
    drawn: () => Design = () => session.design(),
    variables: () => Variables = () => NO_VARIABLES,
    hiddenShown: () => boolean = () => false,
  ) {
    const listeners = new Set<(fonts: boolean) => void>()
    const decoded = makeResources(ck, { fonts: [], fallbackFamilies: [], images: {} })
    const resources = {
      resources: () => decoded,
      bytes: () => ({ variables: variables() }),
      alpha: () => undefined,
      onArrive: (listener: (fonts: boolean) => void) => (listeners.add(listener), () => listeners.delete(listener)),
    } as unknown as EditorResources
    const arrive = (fonts: boolean) => {
      for (const listener of listeners) listener(fonts)
    }
    return {
      scenes: frameScenes({ ck, resources, drawn, changes: () => session.changes(), hiddenShown }),
      arrive,
      screen: decoded,
    }
  }

  describe('frameScenes', () => {
    describe('scene', () => {
      it("answers again without reading the design's layers while the design and the variables are as they were", () => {
        const session = sessionOf(TWO_FRAMES)
        let reads = 0
        const design = new Proxy(session.design(), {
          get: (target, key, receiver) => {
            if (key === 'nodes') reads++
            return Reflect.get(target, key, receiver) as unknown
          },
        })
        const { scenes } = scenesOver(session, () => design)
        const first = scenes.scene(SQ)
        reads = 0
        for (let i = 0; i < 5; i++) expect(scenes.scene(SQ)).toBe(first)
        expect(scenes.outlinePath(SQ, 'oval')).not.toBeNull()
        expect(reads).toBe(0)
      })

      it('keeps the scene when another frame changes, and makes it again when a layer, the variables or the fonts change', () => {
        const session = sessionOf(TWO_FRAMES)
        let variables: Variables = {}
        const { scenes, arrive } = scenesOver(
          session,
          () => session.design(),
          () => variables,
        )
        const first = scenes.scene(SQ)
        session.run('node.update', { ids: ['box'], patch: { x: 120 } })
        expect(scenes.scene(SQ)).toBe(first)
        session.run('node.update', { ids: ['oval'], patch: { x: 120 } })
        const moved = scenes.scene(SQ)
        expect(moved).not.toBe(first)
        expect(scenes.outlinePath(SQ, 'oval')?.box.x).toBe(120)
        arrive(false)
        expect(scenes.scene(SQ)).toBe(moved)
        variables = { accent: '#FF0000FF' }
        const kit = scenes.scene(SQ)
        expect(kit).not.toBe(moved)
        arrive(true)
        expect(scenes.scene(SQ)).not.toBe(kit)
      })

      it('shows a move made inside a batch to a scene asked for there, and after the batch answers at once again', () => {
        const session = sessionOf(TWO_FRAMES)
        const { scenes } = scenesOver(session)
        const first = scenes.scene(SQ)
        let inside: Scene | null = null
        session.batch(() => {
          session.run('node.update', { ids: ['oval'], patch: { x: 120 } })
          inside = scenes.scene(SQ)
        })
        expect(inside).not.toBe(first)
        expect(inside && findLayer((inside as Scene).layers, 'oval')?.props.x).toBe(120)
        const after = scenes.scene(SQ)
        expect(findLayer(after.layers, 'oval')?.props.x).toBe(120)
        expect(scenes.scene(SQ)).toBe(after)
      })
    })

    describe('shownScene', () => {
      it('while hidden layers are shown, draws and hits them faded, and the scene the thumbnails read leaves them out', () => {
        const session = sessionOf({
          ...TWO_FRAMES,
          nodes: {
            ...TWO_FRAMES.nodes,
            faded: {
              type: 'graphic' as const,
              parentId: 'sq',
              link: 'faded',
              index: 'a1',
              name: 'Faded',
              props: { x: 500, y: 500, width: 200, height: 100, visible: false, shape: { kind: 'rect' as const } },
            },
          },
        })
        let shown = false
        const { scenes, screen } = scenesOver(session, undefined, undefined, () => shown)
        const at = { x: 600, y: 550 }
        expect(scenes.pictures([SQ], [SQ], screen).recorded).toBe(1)
        expect(scenes.hit(SQ, at)).toBeNull()
        expect(scenes.shownScene(SQ)).toBe(scenes.scene(SQ))
        shown = true
        expect(scenes.hit(SQ, at)?.id).toBe('faded')
        expect(scenes.under(SQ, at).map(({ layer }) => layer.id)).toEqual(['faded'])
        expect(findLayer(scenes.shownScene(SQ).layers, 'faded')?.props).toMatchObject({ visible: false, opacity: 0.25 })
        expect(findLayer(scenes.scene(SQ).layers, 'faded')).toBeUndefined()
        expect(scenes.pictures([SQ], [SQ], screen).recorded).toBe(1)
        expect(scenes.pictures([SQ], [SQ], screen).recorded).toBe(0)
        // Turned off, the frame's own picture, kept, is drawn again.
        shown = false
        expect(scenes.hit(SQ, at)).toBeNull()
        expect(scenes.pictures([SQ], [SQ], screen).recorded).toBe(0)
      })
    })
  })

  describe('outlinePathOf', () => {
    it("follows a boolean's result", () => {
      const left = layer('l', 'graphic', { x: 0, y: 0, width: 60, height: 60, shape: { kind: 'rect' } })
      const right = layer('r', 'graphic', { x: 40, y: 0, width: 60, height: 60, shape: { kind: 'rect' } })
      const union = layer('u', 'boolean', { x: 0, y: 0, width: 100, height: 60, op: 'union', fills: [RED] }, [
        left,
        right,
      ])
      // The two squares' union: one outline round both, with no line where they overlap.
      const d = pathOf(union)?.d ?? ''
      expect(commands(d)).toBe('MLLLLZ')
      expect(d).toContain('100 60')
      expect(d).not.toContain('40 ')
    })
  })
})

describe('frame-painter', () => {
  function opened() {
    const parsed = parseDesign({
      meta: { designId: 'd', name: 'D' },
      pages: { p: { name: 'Page', order: 'a0' } },
      frames: {
        sq: { pageId: 'p', name: 'Square', width: 1000, height: 1000, x: 0, y: 0, order: 'a0' },
        story: { pageId: 'p', name: 'Story', width: 1080, height: 1920, x: 1100, y: 0, order: 'a1' },
      },
      nodes: {
        box: {
          type: 'graphic',
          parentId: 'sq',
          link: 'box',
          index: 'a0',
          name: 'Box',
          bindings: { fill: 'var:accent' },
          props: {
            x: 0,
            y: 0,
            width: 1000,
            height: 1000,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#FF0000FF' }],
          },
        },
        tall: {
          type: 'graphic',
          parentId: 'story',
          link: 'tall',
          index: 'a0',
          name: 'Tall',
          props: {
            x: 0,
            y: 0,
            width: 1080,
            height: 1920,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#00AA55FF' }],
          },
        },
      },
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const session = openSession(openTestStore(parsed.design))
    const done = new AbortController()
    const resources = editorResources({
      ck,
      cache: resourceCache(ck),
      first: { fonts: [], fallbackFamilies: [], images: {} },
      firstFonts: NO_FONTS,
      sources: {},
      connected: () => true,
      status: () => {},
      signal: done.signal,
    })
    const design = () => session.design()
    const scenes = frameScenes({ ck, resources, drawn: design, changes: () => session.changes() })
    const painter = framePainter({
      ck,
      resources,
      measure: scenes.measure,
      current: design,
      changes: session.changes,
    })
    return { session, painter, cleanup: () => (painter.destroy(), scenes.destroy(), done.abort()) }
  }

  /** RGBA tuple of the center pixel. */
  function centerPixel(result: { width: number; height: number; pixels: Uint8ClampedArray }) {
    const x = Math.floor(result.width / 2)
    const y = Math.floor(result.height / 2)
    const i = (y * result.width + x) * 4
    return [result.pixels[i], result.pixels[i + 1], result.pixels[i + 2], result.pixels[i + 3]]
  }

  describe('fitFrameSize', () => {
    it('preserves aspect ratio inside the bounding box and clamps to MAX_PAINT_SIDE', () => {
      expect(fitFrameSize(1080, 1920, 400, 400)).toEqual({ width: 225, height: 400 })
      expect(fitFrameSize(1000, 1000, 5000, 5000)).toEqual({ width: MAX_PAINT_SIDE, height: MAX_PAINT_SIDE })
      expect(fitFrameSize(1000, 1000, 0, 200)).toBeNull()
    })
  })

  describe('framePainter', () => {
    it('renders a frame with explicit variables and reuses cached pixels across repeated calls', () => {
      const { painter, cleanup } = opened()
      try {
        const green = painter.renderPixels({
          frameId: 'sq',
          width: 120,
          height: 120,
          variables: { 'var:accent': '#00FF00FF' },
        })
        if (!green) throw new Error('no pixels for green')
        expect([green.width, green.height]).toEqual([120, 120])
        expect(centerPixel(green)).toEqual([0, 255, 0, 255])

        // Identical request returns the exact cached pixel buffer.
        const again = painter.renderPixels({
          frameId: 'sq',
          width: 120,
          height: 120,
          variables: { 'var:accent': '#00FF00FF' },
        })
        expect(again).toBe(green)

        // Different variables render a distinct image without mutating the document.
        const blue = painter.renderPixels({
          frameId: 'sq',
          width: 120,
          height: 120,
          variables: { 'var:accent': '#0000FFFF' },
        })
        if (!blue) throw new Error('no pixels for blue')
        expect(centerPixel(blue)).toEqual([0, 0, 255, 255])
      } finally {
        cleanup()
      }
    })

    it('invalidates cached pixels when the design changes and handles varying aspect ratios on one surface', () => {
      const { session, painter, cleanup } = opened()
      try {
        const story = painter.renderPixels({ frameId: 'story', width: 200, height: 200 })
        if (!story) throw new Error('no pixels for story')
        expect([story.width, story.height]).toEqual([113, 200])
        expect(centerPixel(story)).toEqual([0, 170, 85, 255])

        // Mutate the layer colour; cache must invalidate and reflect the new fill.
        session.run('node.update', {
          ids: ['tall'],
          patch: { fills: [{ type: 'solid', color: '#334455FF' }] },
        })
        const updated = painter.renderPixels({ frameId: 'story', width: 200, height: 200 })
        if (!updated) throw new Error('no pixels for updated')
        expect(updated).not.toBe(story)
        expect(centerPixel(updated)).toEqual([51, 68, 85, 255])
      } finally {
        cleanup()
      }
    })

    it('returns null for missing frames or after destroy', () => {
      const { painter, cleanup } = opened()
      expect(painter.renderPixels({ frameId: 'missing', width: 100, height: 100 })).toBeNull()
      cleanup()
      expect(painter.renderPixels({ frameId: 'sq', width: 100, height: 100 })).toBeNull()
    })
  })
})

describe('thumbnails', () => {
  /** A session on a square frame holding a red square near its right edge. */
  function opened() {
    const parsed = parseDesign({
      meta: { designId: 'd', name: 'D' },
      pages: { p: { name: 'Page', order: 'a0' } },
      frames: { sq: { pageId: 'p', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
      nodes: {
        red: {
          type: 'graphic',
          parentId: 'sq',
          link: 'red',
          index: 'a0',
          name: 'Red',
          props: {
            x: 700,
            y: 100,
            width: 200,
            height: 200,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#FF0000FF' }],
          },
        },
      },
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const session = openSession(openTestStore(parsed.design))
    const done = new AbortController()
    const resources = editorResources({
      ck,
      cache: resourceCache(ck),
      first: { fonts: [], fallbackFamilies: [], images: {} },
      firstFonts: NO_FONTS,
      sources: {},
      connected: () => true,
      status: () => {},
      signal: done.signal,
    })
    const design = () => session.design()
    /** A thumbnail cache over scenes of its own, its caches as new. */
    const thumbnails = () => {
      const scenes = frameScenes({ ck, resources, drawn: design, changes: () => session.changes() })
      return thumbnailCache({ ck, scenes, resources, current: design, drawn: design })
    }
    return { session, thumbnails }
  }

  /** The PNG bytes a thumbnail's object URL holds, null for none. */
  async function bytesOf(url: string | null) {
    return url === null ? null : new Uint8Array(await (resolveObjectURL(url) as Blob).arrayBuffer())
  }

  describe('thumbnailCache', () => {
    it("draws a layer's thumbnail again when its frame's size changes how the frame shows it", async () => {
      const { session, thumbnails } = opened()
      const kept = thumbnails()
      expect(await bytesOf(kept.layer('red'))).not.toBeNull()
      // The frame's edge now runs through the square, which the frame shows only in part.
      session.run('frame.update', { frameId: 'sq', width: 800 })
      expect(await bytesOf(kept.layer('red'))).toEqual(await bytesOf(thumbnails().layer('red')))
      expect(await bytesOf(kept.page('p'))).not.toBeNull()
      kept.destroy()
    })
  })

  describe('ghost', () => {
    it("gives an image's faint picture at most GHOST_SIDE long, the same URL for its asset as its copy grows", async () => {
      const { thumbnails } = opened()
      const kept = thumbnails()
      const image = (width: number, height: number) => {
        const surface = ck.MakeSurface(width, height)
        if (!surface) throw new Error('no surface')
        surface.getCanvas().clear(ck.Color(200, 40, 40, 1))
        const made = surface.makeImageSnapshot()
        surface.delete()
        return made
      }
      const url = kept.ghost('photo', image(3000, 2000))
      const png = ck.MakeImageFromEncoded((await bytesOf(url)) ?? new Uint8Array())
      expect([png?.width(), png?.height()]).toEqual([GHOST_SIDE, 683])
      expect(kept.ghost('photo', image(4096, 2731))).toBe(url)
      expect(kept.ghost('other', image(300, 200))).not.toBe(url)
      png?.delete()
    })
  })
})
