// Consolidated editor integration suite: draw-cache & preview walks (D7),
// canvas gesture matrix across representative container archetypes in both linked frames,
// and ADR-0014 welcome open-time/size guards (bigCarousel, canvasTools, fiveBriefs).
import { resolveObjectURL } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterAll, describe, expect, it, vi } from 'vitest'

import type { SkPicture } from '@dazbee/canvaskit'
import { childrenOf, ScratchRejected, type Session } from '@dazbee/doc'
import { kindsDesign } from '@dazbee/doc/test-design'
import { holdOf } from '@dazbee/doc/test-holds'
import { twoTabs } from '@dazbee/doc/test-store'
import {
  openTab,
  seeded,
  SESSION_STEPS,
  type Tab,
  takeSessionStep,
  type Walk,
  walk,
  walkSeeds,
  walkSteps,
} from '@dazbee/doc/test-walk'
import { type Frame, pageFrames } from '@dazbee/editor/frames'
import { type EditorResources, editorResources } from '@dazbee/editor/resources'
import { type FrameScenes, frameScenes } from '@dazbee/editor/scenes'
import { matrixParts, matrixRows, runMatrix } from '@dazbee/editor/test-matrix'
import { type ThumbnailCache, thumbnailCache } from '@dazbee/editor/thumbnails'
import { type EditorView, editorView } from '@dazbee/editor/view'
import { FONT_FACES } from '@dazbee/fonts'
import { resourceCache } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import {
  briefDesignOf,
  connectorsOf,
  type Design,
  type DesignInput,
  framesInSection,
  framesOf as schemaFramesOf,
  parseDesign,
  pictureLayerOf,
  sectionsByPlace,
} from '@dazbee/schema'

import { bigCarousel } from './big-carousel.ts'
import { canvasTools } from './canvas-tools.ts'
import { nodeDriver } from './gesture-matrix-driver.ts'
import { ASSETS_DIR, comparePixels, decodePng, fixtureResources, type Pixels } from './pixels.ts'
import { openWelcomed, welcomeText } from './welcomed.ts'

vi.mock('nanoid', () => import('@dazbee/doc/test-ids'))

const ck = await loadCanvasKit()
const cache = resourceCache(ck)
afterAll(() => cache.delete())

// ---------------------------------------------------------------------------
// 1. Draw-cache walk & remote preview walk (D7)
// ---------------------------------------------------------------------------
describe('the draw-cache walk', () => {
  interface Drawn {
    tab: Tab
    resources: EditorResources
    scenes: FrameScenes
    thumbnails: ThumbnailCache
    done: AbortController
  }
  interface Previewed {
    a: Tab
    b: Tab & { store: { preview(): void } }
    sync: () => void
    open: { end(): void } | null
    view: EditorView
    resources: EditorResources
    scenes: FrameScenes
    done: AbortController
  }

  const SCALE = 0.25
  const THUMBNAILS_COMPARED = 2
  const WALK_TIMEOUT = 120_000
  const FAMILIES = [...new Set(FONT_FACES.map((face) => face.family))]
  const allFrames = (design: Design) => Object.keys(design.pages).flatMap((pageId) => pageFrames(design, pageId).frames)

  function pixelsOf(picture: SkPicture, frame: Frame): Pixels {
    const width = Math.max(1, Math.ceil(frame.width * SCALE))
    const height = Math.max(1, Math.ceil(frame.height * SCALE))
    const surface = ck.MakeSurface(width, height)
    if (!surface) throw new Error('no surface')
    try {
      const canvas = surface.getCanvas()
      canvas.scale(SCALE, SCALE)
      canvas.drawPicture(picture)
      const image = surface.makeImageSnapshot()
      const pixels = image.readPixels(0, 0, {
        width,
        height,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB,
      })
      image.delete()
      if (!(pixels instanceof Uint8Array)) throw new Error('no pixels')
      return { width, height, pixels }
    } finally {
      surface.dispose()
    }
  }

  async function thumbnailPixels(url: string | null): Promise<Pixels | null> {
    if (url === null) return null
    const blob = resolveObjectURL(url)
    if (!blob) throw new Error(`no thumbnail at ${url}`)
    return decodePng(ck, new Uint8Array(await blob.arrayBuffer()))
  }

  function walkResources(signal: AbortSignal, variables: Record<string, string> = {}) {
    return editorResources({
      ck,
      cache,
      first: { ...fixtureResources(), variables },
      firstFonts: { families: [], faces: [], files: [] },
      sources: {},
      connected: () => true,
      status: () => {},
      signal,
    })
  }

  async function expectSameDraw({ tab, resources, scenes, thumbnails }: Drawn, random: () => number) {
    const design = tab.session.design()
    const frames = allFrames(design)
    const screen = resources.screen(design)
    const fresh = frameScenes({ ck, resources, drawn: () => design, changes: () => tab.session.changes() })
    const freshThumbnails = thumbnailCache({ ck, scenes: fresh, resources, current: () => design, drawn: () => design })
    try {
      const kept = scenes.pictures(frames, frames, screen).pictures
      const empty = fresh.pictures(frames, frames, screen).pictures
      for (const [i, { frame, picture }] of kept.entries()) {
        const { differing } = comparePixels(pixelsOf(empty[i]?.picture as SkPicture, frame), pixelsOf(picture, frame))
        if (differing > 0) throw new Error(`frame "${frame.id}" drawn from the caches differs in ${differing} pixels`)
        for (let x = 0.1; x < 1; x += 0.2)
          for (let y = 0.1; y < 1; y += 0.2) {
            const point = { x: frame.width * x, y: frame.height * y }
            const [hit, expected] = [scenes.hit(frame, point)?.id, fresh.hit(frame, point)?.id]
            if (hit !== expected)
              throw new Error(`a click at ${point.x}, ${point.y} in frame "${frame.id}" hits ${hit}, not ${expected}`)
          }
      }
      const layers = Object.keys(design.nodes)
      const urls = layers.map((id) => thumbnails.layer(id))
      for (let n = 0; n < THUMBNAILS_COMPARED && layers.length > 0; n++) {
        const at = Math.floor(random() * layers.length)
        const [mine, expected] = await Promise.all([
          thumbnailPixels(urls[at] ?? null),
          thumbnailPixels(freshThumbnails.layer(layers[at] as string)),
        ])
        const differing = mine && expected ? comparePixels(expected, mine).differing : mine === expected ? 0 : 1
        if (differing > 0) throw new Error(`the thumbnail of layer "${layers[at]}" differs in ${differing} pixels`)
      }
      for (const pageId of Object.keys(design.pages)) {
        const [mine, expected] = await Promise.all([
          thumbnailPixels(thumbnails.page(pageId)),
          thumbnailPixels(freshThumbnails.page(pageId)),
        ])
        const differing = mine && expected ? comparePixels(expected, mine).differing : mine === expected ? 0 : 1
        if (differing > 0) throw new Error(`the thumbnail of page "${pageId}" differs in ${differing} pixels`)
      }
    } finally {
      freshThumbnails.destroy()
      fresh.destroy()
    }
  }

  const drawCaches: Walk<Drawn> = {
    kinds: { ...SESSION_STEPS, brand: 1 },
    open: () => {
      const tab = openTab(kindsDesign())
      tab.session.untracked(() => {
        tab.session.run('frame.duplicate', { frameId: 'f' })
        tab.session.run('node.bind', {
          ids: ['turned', 'r1'],
          property: 'fill',
          ref: 'brand:primary',
          value: '#112233FF',
        })
        tab.session.run('node.bind', {
          ids: ['words'],
          property: 'fontFamily',
          ref: 'brand:heading',
          value: 'Noto Sans',
        })
      })
      const done = new AbortController()
      const resources = walkResources(done.signal, { 'brand:primary': '#FF5A36FF', 'brand:heading': 'Noto Sans' })
      const scenes = frameScenes({
        ck,
        resources,
        drawn: () => tab.session.design(),
        changes: () => tab.session.changes(),
      })
      const design = () => tab.session.design()
      const thumbnails = thumbnailCache({ ck, scenes, resources, current: design, drawn: design })
      return { tab, resources, scenes, thumbnails, done }
    },
    take: async (world, step, say) => {
      const random = seeded(step.seed)
      if (step.kind === 'brand') {
        const primary = `#${Math.floor(random() * 0xffffff)
          .toString(16)
          .padStart(6, '0')
          .toUpperCase()}FF`
        const heading = FAMILIES[Math.floor(random() * FAMILIES.length)] as string
        say(`brand -> ${primary}, ${heading}`)
        world.resources.setVariables({ 'brand:primary': primary, 'brand:heading': heading })
      } else takeSessionStep(world.tab, step, say)
      await expectSameDraw(world, random)
    },
    close: ({ tab, resources, scenes, thumbnails, done }) => {
      thumbnails.destroy()
      scenes.destroy()
      resources.destroy()
      done.abort()
      tab.session.destroy()
    },
  }

  const drawPreviews: Walk<Previewed> = {
    kinds: { ...SESSION_STEPS, preview: 6, land: 2 },
    open: () => {
      const two = twoTabs(kindsDesign())
      const a: Tab = { store: two.a, session: two.tabA, name: 'a' }
      const b = { store: two.b, session: two.tabB, name: 'b' }
      const done = new AbortController()
      const resources = walkResources(done.signal)
      const view = editorView({ session: two.tabA, previews: two.a.previews, onZoom: () => {} })
      const scenes = frameScenes({
        ck,
        resources,
        drawn: view.design,
        changes: () => two.tabA.changes(),
        previewed: () => ({ design: view.previewed(), frames: view.previewedFrames() }),
      })
      return { a, b, sync: two.sync, open: null, view, resources, scenes, done }
    },
    take: (world, step, say) => {
      if (step.kind === 'preview') {
        world.open ??= world.b.session.beginGesture()
        takeSessionStep(world.b, { ...step, kind: 'command' }, (words) => say(`tab b: ${words}`))
        world.b.store.preview()
      } else if (step.kind === 'land') {
        world.open?.end()
        world.open = null
        try {
          world.sync()
        } catch (error) {
          if (!(error instanceof ScratchRejected)) throw error
        }
      } else takeSessionStep(world.a, step, say)
      world.view.update()
      const design = world.view.design()
      const shown = world.view.previewed()
      const frames = allFrames(design)
      const screen = world.resources.screen(shown)
      const fresh = frameScenes({
        ck,
        resources: world.resources,
        drawn: () => shown,
        changes: () => world.a.session.changes(),
      })
      const working = frameScenes({
        ck,
        resources: world.resources,
        drawn: () => design,
        changes: () => world.a.session.changes(),
      })
      try {
        const kept = world.scenes.pictures(frames, frames, screen).pictures
        const empty = fresh.pictures(frames, frames, screen).pictures
        for (const [i, { frame, picture }] of kept.entries()) {
          const { differing } = comparePixels(pixelsOf(empty[i]?.picture as SkPicture, frame), pixelsOf(picture, frame))
          if (differing > 0) throw new Error(`frame "${frame.id}" drawn with previews differs in ${differing} pixels`)
          for (let x = 0.2; x < 1; x += 0.3)
            for (let y = 0.2; y < 1; y += 0.3) {
              const point = { x: frame.width * x, y: frame.height * y }
              if (world.scenes.hit(frame, point)?.id !== working.hit(frame, point)?.id)
                throw new Error(`hit mismatch at ${point.x},${point.y} in "${frame.id}"`)
            }
        }
      } finally {
        working.destroy()
        fresh.destroy()
      }
    },
    close: ({ a, b, scenes, resources, done }) => {
      scenes.destroy()
      resources.destroy()
      done.abort()
      a.session.destroy()
      b.session.destroy()
    },
  }

  it(
    'detects a stale thumbnail cache',
    async () => {
      const stale: Walk<Drawn> = {
        ...drawCaches,
        open: async (seed) => {
          const world = await drawCaches.open(seed)
          const first = new Map<string, string | null>()
          const layer = (id: string, size?: number, outlined?: boolean) => {
            if (!first.has(id)) first.set(id, world.thumbnails.layer(id, size, outlined))
            return first.get(id) ?? null
          }
          return { ...world, thumbnails: { ...world.thumbnails, layer } }
        },
      }
      await expect(walk(stale, 1, 15)).rejects.toThrow(/the thumbnail of layer "[^"]+" differs/)
    },
    WALK_TIMEOUT,
  )

  it.each(walkSeeds([1]))(
    'draws frames, hits, and thumbnails identically from kept caches vs empty caches (seed %i)',
    (seed) => walk(drawCaches, seed, walkSteps(15)),
    WALK_TIMEOUT,
  )

  it.each(walkSeeds([1]))(
    'draws another tab’s open steps as previews while clicks hit the working design (seed %i)',
    (seed) => walk(drawPreviews, seed, walkSteps(15)),
    WALK_TIMEOUT,
  )
})

// ---------------------------------------------------------------------------
// 2. Canvas gesture matrix in Node (representative parts across square & wide frames)
// ---------------------------------------------------------------------------
describe('the gesture matrix in Node', () => {
  const photo = new Uint8Array(readFileSync(join(ASSETS_DIR, 'sneaker.jpg')))
  // Parts 1, 2, 4, 6 cover shape, aFixed, bool, photo, paths, group, aFill, mask, turned, box, aAbs, tWide, autoTurned, auto, colA, tFixed, pen.
  const selected = matrixParts().filter(
    ({ frameId, part }) =>
      (frameId === 'sq' && [1, 2, 4, 6].includes(part)) || (frameId === 'wide' && [1, 2].includes(part)),
  )

  for (const { frameId, subjects, title } of selected) {
    it(title, { timeout: 60_000 }, async () => {
      const driver = nodeDriver(photo)
      const { unexpected } = await runMatrix(driver, matrixRows(frameId, subjects)).finally(driver.end)
      expect(unexpected).toEqual([])
    })
  }
})

// ---------------------------------------------------------------------------
// 3. ADR-0014 welcome size & open-time guards (bigCarousel, canvasTools, fiveBriefs)
// ---------------------------------------------------------------------------
describe('ADR-0014 welcome size and open-time guards', () => {
  const MAX_BYTES = 1_048_576
  const MAX_OPEN_MS = 300

  function medianOpenMs(welcome: string, verify: (design: Design) => void) {
    const runs = Array.from({ length: 3 }, () => {
      let tab: Session | undefined
      const ms = holdOf(() => {
        tab = openWelcomed(welcome)
      })
      if (!tab) throw new Error('no tab')
      verify(tab.design())
      tab.destroy()
      return ms
    })
    return { runs, median: [...runs].sort((a, b) => a - b)[1] ?? Infinity }
  }

  it('bigCarousel (20 cards × 5 linked frames) is welcomed under 1 MB and opens under 300 ms', () => {
    const parsed = parseDesign(bigCarousel(20))
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const { design } = parsed
    expect(Object.keys(design.pages)).toHaveLength(20)
    expect(Object.keys(design.frames)).toHaveLength(100)
    expect(Object.keys(design.nodes)).toHaveLength(600)
    const frames = schemaFramesOf(design, 'p7')
    const links = childrenOf(design, 'p7-sq').map(([, layer]) => layer.link)
    for (const [frameId] of frames) expect(childrenOf(design, frameId).map(([, layer]) => layer.link)).toEqual(links)

    const welcome = welcomeText(design)
    expect(Buffer.byteLength(welcome)).toBeLessThan(MAX_BYTES)
    const { runs, median } = medianOpenMs(welcome, (d) => expect(Object.keys(d.nodes)).toHaveLength(600))
    expect(median, `open times ${runs.map((ms) => ms.toFixed(0)).join(', ')} ms`).toBeLessThan(MAX_OPEN_MS)
  })

  it('canvasTools (200 frames, 20 sections, 200 connectors) opens under 300 ms', () => {
    const parsed = parseDesign(canvasTools())
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const { design } = parsed
    expect(Object.keys(design.frames)).toHaveLength(200)
    expect(sectionsByPlace(design, 'p1')).toHaveLength(20)
    expect(sectionsByPlace(design, 'p1').every(([id]) => framesInSection(design, id).length === 10)).toBe(true)
    expect(connectorsOf(design, 'p1')).toHaveLength(200)

    const welcome = welcomeText(design)
    const { runs, median } = medianOpenMs(welcome, (d) => expect(Object.keys(d.connectors)).toHaveLength(200))
    expect(median, `open times ${runs.map((ms) => ms.toFixed(0)).join(', ')} ms`).toBeLessThan(MAX_OPEN_MS)
  })

  it('fiveBriefs (20 drafts in 5 sections) opens under 300 ms', () => {
    const briefs = Array.from({ length: 5 }, (_, b) =>
      briefDesignOf(
        { designId: 'd1', name: 'Five briefs' },
        {
          sectionId: `b${b}`,
          frames: [0, 1, 2, 3].map((n) => ({ frameId: `b${b}-f${n}`, pictureLayerId: pictureLayerOf(`b${b}-f${n}`) })),
          words: `Brief ${b + 1}`,
          size: { width: 1080, height: 1080 },
          draftName: (n) => `Draft ${n + 1}`,
        },
      ),
    )
    const [first] = briefs
    if (!first) throw new Error('no brief')
    const parsed = parseDesign({
      ...first,
      frames: Object.fromEntries(
        briefs.flatMap((d, b) => Object.entries(d.frames).map(([id, f]) => [id, { ...f, y: b * 1800 }])),
      ),
      nodes: Object.fromEntries(
        briefs.flatMap((d) =>
          Object.entries(d.nodes).map(([id, node]) => [
            id,
            { ...node, props: { ...node.props, fills: [{ type: 'image', assetId: `asset-${id}`, fit: 'fill' }] } },
          ]),
        ),
      ),
      sections: Object.fromEntries(
        briefs.flatMap((d, b) => Object.entries(d.sections ?? {}).map(([id, s]) => [id, { ...s, order: `a${b}` }])),
      ),
    } as DesignInput)
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const welcome = welcomeText(parsed.design)
    const { runs, median } = medianOpenMs(welcome, (d) => expect(Object.keys(d.frames)).toHaveLength(20))
    expect(median, `open times ${runs.map((ms) => ms.toFixed(1)).join(', ')} ms`).toBeLessThan(MAX_OPEN_MS)
  })
})
