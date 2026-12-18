import { afterEach, describe, expect, it } from 'vitest'

import type { ExportedFile } from '@dazbee/export'
import { loadFontFiles } from '@dazbee/fonts/node'
import { renderPixels, type ResourceBytes, resourceCache } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import type { Design, DesignInput } from '@dazbee/schema'

import type { FontSources } from '../font-loads.ts'
import { type TestEditor, testEditor } from '../test-editor.ts'
import {
  BIG_EXPORT_PIXELS,
  biggestFramePixels,
  exportClient,
  type ExportJob,
  type ExportReply,
  type ExportWorker,
  type SampleJob,
} from './export-client.ts'
import type { PngCopy } from './png-copy.ts'

const ck = await loadCanvasKit()

describe('export-client', () => {
  class FakeWorker implements ExportWorker {
    jobs: (ExportJob | SampleJob)[] = []
    terminated = false
    onmessage: Worker['onmessage'] = null
    onerror: Worker['onerror'] = null
    postMessage(job: ExportJob | SampleJob) {
      this.jobs.push(job)
    }
    terminate() {
      this.terminated = true
    }
    reply(data: ExportReply) {
      this.onmessage?.call(this as unknown as Worker, { data } as MessageEvent)
    }
  }

  const frame = (width: number, height: number) => ({ pageId: 'p', name: 'F', width, height, x: 0, y: 0, order: 'a0' })
  /** A post and a 5,000 × 5,000 billboard: 25 million pixels at 1x, 100 million at 2x. */
  const design = {
    meta: { designId: 'd', name: 'D' },
    pages: { p: { name: 'P', order: 'a0' } },
    frames: { post: frame(1080, 1080), board: frame(5000, 5000) },
    nodes: {},
  } as unknown as Design
  const bytes: ResourceBytes = {
    fonts: [{ family: 'Noto Sans', bytes: new Uint8Array([1]) }],
    fallbackFamilies: [],
    images: {},
  }
  const file: ExportedFile = { name: 'F.png', type: 'image/png', bytes: new Uint8Array([1]) }
  /** A frame's pixels as the worker answers a sample with them. */
  const drawn = (width: number, height: number) => ({ width, height, pixels: new Uint8Array(4) })
  /** The bytes with an image, which a fresh worker is sent again. */
  const withImage: ResourceBytes = { ...bytes, images: { photo: new Uint8Array([9]) } }

  function client() {
    const made: FakeWorker[] = []
    const exporter = exportClient(() => {
      const worker = new FakeWorker()
      made.push(worker)
      return worker
    })
    return { exporter, made }
  }

  describe('biggestFramePixels', () => {
    it('counts the biggest raster frame at its scale, and nothing for PDF or SVG', () => {
      expect(biggestFramePixels(design, { frameIds: ['post'], type: 'png' })).toBe(1080 * 1080)
      expect(biggestFramePixels(design, { frameIds: ['post'], type: 'webp', scale: 3 })).toBe(3240 * 3240)
      expect(biggestFramePixels(design, { frameIds: ['post', 'board'], type: 'jpg' })).toBe(25_000_000)
      expect(biggestFramePixels(design, { frameIds: ['board'], type: 'pdf', scale: 3 })).toBe(0)
      // 15,000 pixels a side at 3x: the export refuses it, drawing nothing.
      expect(biggestFramePixels(design, { frameIds: ['post', 'board'], type: 'png', scale: 3 })).toBe(0)
      expect(25_000_000).toBeGreaterThan(BIG_EXPORT_PIXELS)
    })
  })

  describe('exportClient', () => {
    it('ends its worker after a big export, once no other job waits, and the next export starts afresh', async () => {
      const { exporter, made } = client()
      const big = exporter.run(design, { frameIds: ['post', 'board'], type: 'png' }, bytes)
      const small = exporter.run(design, { frameIds: ['post'], type: 'png' }, bytes)
      made[0]?.reply({ id: 0, kind: 'done', file })
      expect(await big).toBe(file)
      // The small export posted after it is still drawn by the same worker.
      expect(made[0]?.terminated).toBe(false)
      made[0]?.reply({ id: 1, kind: 'done', file })
      expect(await small).toBe(file)
      expect(made[0]?.terminated).toBe(true)

      const next = exporter.run(design, { frameIds: ['post'], type: 'jpg' }, bytes)
      expect(made).toHaveLength(2)
      // A fresh worker has no fonts yet, so they are sent again.
      expect(made[1]?.jobs[0]?.fonts).toBe(bytes.fonts)
      made[1]?.reply({ id: 2, kind: 'done', file })
      expect(await next).toBe(file)
      expect(made[1]?.terminated).toBe(false)
    })

    it('a worker that crashes, or the editor closing, rejects every waiting job, and the next export starts afresh', async () => {
      const { exporter, made } = client()
      const first = exporter.run(design, { frameIds: ['post'], type: 'png' }, bytes)
      const second = exporter.run(design, { frameIds: ['board'], type: 'png' }, bytes)
      made[0]?.onerror?.call(made[0] as unknown as Worker, { message: 'crashed' } as ErrorEvent)
      await expect(first).rejects.toThrow('crashed')
      await expect(second).rejects.toThrow('crashed')
      expect(made[0]?.terminated).toBe(true)

      const third = exporter.run(design, { frameIds: ['board'], type: 'png' }, bytes)
      expect(made[1]?.jobs[0]?.fonts).toBe(bytes.fonts)
      exporter.destroy()
      await expect(third).rejects.toThrow('the editor closed')
      expect(made[1]?.terminated).toBe(true)
      // A big job's end leaves no mark on the next worker.
      const fourth = exporter.run(design, { frameIds: ['post'], type: 'png' }, bytes)
      made[2]?.reply({ id: 3, kind: 'done', file })
      await fourth
      expect(made[2]?.terminated).toBe(false)
    })
  })

  describe('exportClient sample', () => {
    it('draws only the latest frame asked for while the worker is busy, and hands on the pixels it was sent', async () => {
      const { exporter, made } = client()
      const first = exporter.sample(design, 'post', withImage)
      const replaced = exporter.sample(design, 'board', withImage)
      const latest = exporter.sample(design, 'post', withImage)
      // The worker is drawing the first: the second waits, and the third takes its place.
      expect(made[0]?.jobs.map((job) => job.kind)).toEqual(['sample'])
      expect(await replaced).toBeNull()
      const pixels = drawn(1080, 1080)
      made[0]?.reply({ id: 0, kind: 'sampled', sample: pixels })
      // The very pixels transferred, not a copy.
      expect(await first).toBe(pixels)
      const posted = made[0]?.jobs[1] as SampleJob
      expect(posted).toMatchObject({ kind: 'sample', frameId: 'post', images: {} })
      // Fonts and images go once to a worker.
      expect(posted.fonts).toBeUndefined()
      expect((made[0]?.jobs[0] as SampleJob).images.photo).toBe(withImage.images.photo)
      expect(JSON.parse(posted.design)).toEqual({ ...design, frames: { post: design.frames.post } })
      made[0]?.reply({ id: 2, kind: 'sampled', sample: pixels })
      expect(await latest).toBe(pixels)
      expect(made).toHaveLength(1)
    })
  })
})

describe('font-check', () => {
  let editor: TestEditor | undefined
  afterEach(() => editor?.end())

  /** A text named `name` in frame `parentId`, in `family`. */
  const text = (parentId: string, index: string, name: string, words: string, family: string, extra = {}) => ({
    type: 'text' as const,
    parentId,
    link: `${parentId}-${index}`,
    index,
    name,
    props: {
      x: 40,
      y: 40 + Number.parseInt(index.slice(1), 36) * 60,
      width: 900,
      height: 50,
      text: words,
      boxMode: 'fixed' as const,
      style: { fontFamily: family, fontSize: 40, color: '#000000FF' },
      ...extra,
    },
  })

  /** Two pages: the square and an unticked frame on the first, a far frame on the second. */
  const DESIGN: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' }, p2: { name: 'Two', order: 'a1' } },
    frames: {
      sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
      off: { pageId: 'p1', name: 'Off', width: 1080, height: 1080, x: 1200, y: 0, order: 'a1' },
      far: { pageId: 'p2', name: 'Far', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
    },
    nodes: {
      head: text('sq', 'a1', 'Headline', 'Runes ᚠ', 'Nope Sans'),
      body: text('sq', 'a2', 'Body', 'Fine words', 'Have Sans'),
      shut: text('sq', 'a3', 'Hidden', 'Clef 𝄞', 'Hidden Sans', { visible: false }),
      runs: text('sq', 'a4', 'Runs', 'ab', 'Base Sans', {
        runs: [{ start: 0, end: 2, style: { fontFamily: 'Run Sans' } }],
      }),
      other: text('off', 'a1', 'Other', 'Off ᚱ', 'Off Sans'),
      copy: text('far', 'a1', 'Headline', 'Clef 𝄞 ᚠ', 'Noto Sans'),
    },
  }

  /** A catalog with one family, Have Sans (Noto Sans's file under another name); with `failing`, every ask after the first (the editor opening) rejects. */
  function catalog() {
    const asked: string[][] = []
    const state = { failing: false }
    const noto = loadFontFiles().find((f) => f.family === 'Noto Sans' && f.weight === 400 && f.style === 'normal')
    if (!noto) throw new Error('no Noto Sans')
    return {
      asked,
      state,
      sources: {
        fontFaces: async (families: string[]) => {
          asked.push(families)
          if (state.failing && asked.length > 1) throw new Error('no network')
          return families.includes('Have Sans')
            ? [{ id: 'have', family: 'Have Sans', weight: 400, style: 'normal' as const }]
            : []
        },
        fontFile: () => Promise.resolve(noto.bytes),
      } satisfies FontSources,
    }
  }

  describe('fontCheck', () => {
    it('lists the families the catalog has no file for and the characters no font has, for the frames asked', async () => {
      editor = await testEditor(DESIGN, { sources: catalog().sources })
      expect(await editor.core.fontCheck(['sq'])).toEqual({
        families: ['Nope Sans', 'Run Sans'],
        characters: [{ text: 'ᚠ', layers: ['Headline'] }],
      })
    })

    it('names a brand-bound text’s family as the kit gives it', async () => {
      editor = await testEditor(
        {
          ...DESIGN,
          nodes: {
            body: { ...text('sq', 'a2', 'Body', 'Fine', 'Have Sans'), bindings: { fontFamily: 'brand:heading' } },
          },
        } as DesignInput,
        { sources: catalog().sources },
      )
      await editor.core.setVariables({ 'brand:heading': 'Kit Sans' })
      expect((await editor.core.fontCheck(['sq'])).families).toEqual(['Kit Sans'])
    })
  })
})

describe('png-copy', () => {
  const RED = { type: 'solid' as const, color: '#E0302AFF' }
  const GREEN = { type: 'solid' as const, color: '#20A050FF' }
  const SHADOW = { type: 'dropShadow' as const, x: 4, y: 6, blur: 8, color: '#00000080' }
  /**
   * A white frame holding a red card with a shadow, a blue square, a box turned 30° holding a green
   * bar and a group of two dots, and a mask on top with nothing above it; a frame too wide for a 2x
   * export, and one too wide for any.
   */
  const DESIGN: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: {
      sq: {
        pageId: 'p1',
        name: 'Square',
        width: 400,
        height: 300,
        x: 0,
        y: 0,
        order: 'a0',
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
      },
      wide: { pageId: 'p1', name: 'Wide', width: 9000, height: 100, x: 0, y: 400, order: 'a1' },
      huge: { pageId: 'p1', name: 'Huge', width: 17000, height: 100, x: 0, y: 600, order: 'a2' },
    },
    nodes: {
      card: {
        link: 'card',
        type: 'graphic',
        parentId: 'sq',
        index: 'a0',
        name: 'Card',
        props: { x: 100.25, y: 60, width: 80, height: 40, shape: { kind: 'rect' }, fills: [RED], effects: [SHADOW] },
      },
      square: {
        link: 'square',
        type: 'graphic',
        parentId: 'sq',
        index: 'a1',
        name: 'Square',
        props: {
          x: 300,
          y: 200,
          width: 50,
          height: 50,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#2050E0FF' }],
        },
      },
      holder: {
        link: 'holder',
        type: 'box',
        parentId: 'sq',
        index: 'a2',
        name: 'Holder',
        props: { x: 20, y: 150, width: 100, height: 60, rotation: 30, fills: [{ type: 'solid', color: '#FFE000FF' }] },
      },
      bar: {
        link: 'bar',
        type: 'graphic',
        parentId: 'holder',
        index: 'a0',
        name: 'Bar',
        props: { x: 30, y: 160, width: 60, height: 20, shape: { kind: 'rect' }, fills: [GREEN] },
      },
      pair: {
        link: 'pair',
        type: 'group',
        parentId: 'holder',
        index: 'a1',
        name: 'Pair',
        props: { x: 30, y: 185, width: 60, height: 20 },
      },
      dot1: {
        link: 'dot1',
        type: 'graphic',
        parentId: 'pair',
        index: 'a0',
        name: 'Dot',
        props: { x: 30, y: 185, width: 20, height: 20, shape: { kind: 'ellipse' }, fills: [RED] },
      },
      dot2: {
        link: 'dot2',
        type: 'graphic',
        parentId: 'pair',
        index: 'a1',
        name: 'Dot',
        props: { x: 70, y: 185, width: 20, height: 20, shape: { kind: 'ellipse' }, fills: [GREEN] },
      },
      lone: {
        link: 'lone',
        type: 'graphic',
        parentId: 'sq',
        index: 'a9',
        name: 'Mask',
        props: { x: 200, y: 20, width: 50, height: 50, mask: 'alpha', shape: { kind: 'rect' }, fills: [RED] },
      },
    },
  }

  let editor: TestEditor | undefined
  afterEach(() => editor?.end())

  /** The picture a copy draws, as the PNG export draws it, with the editor's fonts and images. */
  function pixelsOf(e: TestEditor, { design, frameId, scale }: PngCopy) {
    const cache = resourceCache(ck)
    try {
      return renderPixels(ck, design, frameId, e.modules.resources.bytes(), cache, scale)
    } finally {
      cache.delete()
    }
  }

  /**
   * The frame `sq` of the editor's design at 2x with only `shown` and what they hold drawn: every
   * other layer hidden, and the frame's and the containers' own paint left out.
   */
  function aloneInFrame(e: TestEditor, shown: string[]) {
    const now = e.core.design()
    const inside = (id: string): boolean => id !== '' && (shown.includes(id) || inside(now.nodes[id]?.parentId ?? ''))
    const kept = (id: string) => inside(id) || shown.some((s) => holds(now, id, s))
    const nodes = Object.fromEntries(
      Object.entries(now.nodes).map(([id, node]) => [
        id,
        kept(id)
          ? inside(id)
            ? node
            : { ...node, props: { ...node.props, fills: [], strokes: [], effects: [] } }
          : { ...node, visible: false, props: { ...node.props, visible: false } },
      ]),
    )
    const design = { ...now, frames: { ...now.frames, sq: { ...now.frames.sq, fills: [] } }, nodes } as Design
    const cache = resourceCache(ck)
    try {
      return renderPixels(ck, design, 'sq', e.modules.resources.bytes(), cache, 2)
    } finally {
      cache.delete()
    }
  }

  /** Whether `id` holds `inner`, at any depth. */
  function holds(design: Design, id: string, inner: string): boolean {
    for (let up = design.nodes[inner]?.parentId; up; up = design.nodes[up]?.parentId) if (up === id) return true
    return false
  }

  /** The part of a picture `width` wide from `left`, `top`, `w` by `h`. */
  function crop(pixels: Uint8Array, width: number, left: number, top: number, w: number, h: number) {
    const out = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++)
      out.set(pixels.subarray(((top + y) * width + left) * 4, ((top + y) * width + left + w) * 4), y * w * 4)
    return out
  }

  /** How many pixels of a picture `width` wide outside the box from `left`, `top`, `w` by `h` show anything. */
  function shownOutside(pixels: Uint8Array, width: number, left: number, top: number, w: number, h: number) {
    let shown = 0
    for (let i = 0; i < pixels.length / 4; i++) {
      const x = i % width
      const y = Math.floor(i / width)
      const inBox = x >= left && x < left + w && y >= top && y < top + h
      if (!inBox && (pixels[i * 4 + 3] ?? 0) > 0) shown++
    }
    return shown
  }

  describe('editorPngCopy', () => {
    describe('pngToCopy', () => {
      it('draws one selected layer alone at 2x on no fill, as big as what it draws with its shadow, its pixels as its frame draws them', async () => {
        editor = await testEditor(DESIGN)
        editor.core.select(['card'])
        const copy = editor.modules.pngCopy.pngToCopy()
        if (!copy || copy === 'tooBig') throw new Error('nothing to copy')
        const frame = copy.design.frames[copy.frameId]
        expect(copy.scale).toBe(2)
        expect(frame?.fills).toEqual([])
        expect(Object.values(copy.design.nodes).map((node) => node.name)).toEqual(['Card'])
        // The card from 100.25 to 180.25 and 60 to 100, its shadow 12 past the card moved 4 and 6, to whole pixels.
        expect([frame?.width, frame?.height]).toEqual([197 - 92, 118 - 54])
        const drawn = pixelsOf(editor, copy)
        const whole = aloneInFrame(editor, ['card'])
        expect([drawn.width, drawn.height]).toEqual([2 * 105, 2 * 64])
        expect(crop(whole.pixels, whole.width, 2 * 92, 2 * 54, drawn.width, drawn.height)).toEqual(drawn.pixels)
        expect(shownOutside(whole.pixels, whole.width, 2 * 92, 2 * 54, drawn.width, drawn.height)).toBe(0)
      })

      it('gives a picked frame itself at 2x, or 1x when 2x passes the export’s limits, or too big when 1x does too', async () => {
        editor = await testEditor(DESIGN)
        const { core, modules } = editor
        core.pickFrame('sq')
        expect(modules.pngCopy.pngToCopy()).toEqual({ design: core.design(), frameId: 'sq', scale: 2 })
        core.pickFrame('wide')
        expect(modules.pngCopy.pngToCopy()).toMatchObject({ frameId: 'wide', scale: 1 })
        core.pickFrame('huge')
        expect(modules.pngCopy.pngToCopy()).toBe('tooBig')
      })

      it('gives nothing for a mask alone, which draws nothing itself, or a hidden layer, and Copy as PNG is not ready then', async () => {
        editor = await testEditor(DESIGN)
        editor.core.select(['lone'])
        expect(editor.modules.pngCopy.pngToCopy()).toBeNull()
        expect(editor.core.actionReady('copyPng')).toBe(false)
        editor.core.select(['square'])
        expect(editor.core.actionReady('copyPng')).toBe(true)
        editor.core.setHidden(['square'], true)
        editor.core.select(['square'])
        expect(editor.modules.pngCopy.pngToCopy()).toBeNull()
        expect(editor.core.actionReady('copyPng')).toBe(false)
      })
    })
  })
})
