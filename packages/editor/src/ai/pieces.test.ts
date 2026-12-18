import { describe, expect, it } from 'vitest'

import { imagePlacement } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import {
  type AiJobView,
  LAYERING_CALL,
  type LayerPlanAnswer,
  type MadePiece,
  type MadePieces,
  type MatchAnswer,
  MatchJob,
  type ReadingAnswer,
  UnplacedLayer,
} from '@dazbee/schema'

import type { MatchOptions } from '../matching/match-client.ts'
import { framePieces, layerPlanOf, pieceBox, pieceLink, visibleBox } from './layer-pieces.ts'
import { type MatchSources, pieceMatcher } from './piece-matcher.ts'
import { matchedAs, matchedLayers, rebuiltLayers, seenBehind } from './piece-matching.ts'

const ck = await loadCanvasKit()

describe('layer-pieces', () => {
  const layers = (n: number) => ({
    kind: 'layers' as const,
    layers: Array.from({ length: n }, (_, i) => ({ key: `k${i}`, width: 512, height: 512 })),
    gpuSeconds: 1,
  })

  /** One element of a layer plan: its id, kind, name and, for a text, what it says. */
  const element = (id: string, kind: string, name: string, content = '') => ({
    id,
    kind,
    name,
    content,
    text_lines: [],
    box: { x_min: 0, y_min: 0, x_max: 9, y_max: 9 },
    shadow: 'none',
    group: null,
    ming_layer: 2,
  })

  /** A done plan call at `index`, of `elements`. */
  const planCall = (index: number, elements: unknown[]) => ({
    index,
    function: 'layer-plan',
    state: 'done' as const,
    output: {
      kind: 'text' as const,
      text: '',
      json: { ad_type: 'graphical', elements, prompt: '', notes: [], design_name: 'Sale' },
    },
  })

  /** A split piece of part `part`, at `x`, `y`, `width` × `height` px of the picture. */
  const piece = (part: string | null, x = 0, y = 0, width = 10, height = 10): MadePiece => ({
    picture: { key: `originals/${part ?? 'loose'}`, width, height, assetId: `cut-${part ?? 'loose'}` },
    x,
    y,
    part,
    kind: part === null ? 'other' : 'text',
    layer: 1,
    turned: null,
  })

  /** The split pieces `items` of a 1024 px picture. */
  const pieces = (...items: MadePiece[]): MadePieces => ({
    width: 1024,
    height: 1024,
    items,
    stuck: [],
    closeness: { mean: 1, off: 2 },
    seconds: 3,
  })

  /** A done split call at `index`, of two split layers and split pieces `cut`. */
  const splitCall = (index: number, cut?: MadePieces) => ({
    index,
    function: 'layer-split',
    state: 'done' as const,
    output: { ...layers(2), ...(cut ? { pieces: cut } : {}) },
  })

  const JOB: Pick<AiJobView, 'calls'> = {
    calls: [
      { index: 3, function: 'layer-split', state: 'done', output: layers(3) },
      planCall(0, [element('e1', 'text', 'Headline')]),
      { index: 1, function: 'layer-split', state: 'done', output: layers(2) },
      { index: 5, function: 'layer-split', state: 'running' },
    ],
  }

  /**
   * A job of three frames, each with its own plan and split pieces. Every frame says "Big sale" in one text part, in
   * its own letter case and spacing; the second frame also has two shapes of one name, and the third a part of
   * another kind with the first frame's badge's name.
   */
  const OWN_PLANS: Pick<AiJobView, 'id' | 'calls'> = {
    id: 'job7',
    calls: [
      planCall(LAYERING_CALL.plan(0), [
        element('a1', 'text', 'Headline', 'Big sale'),
        element('a2', 'shape', 'Price badge'),
        element('a3', 'text', 'Terms', 'Until Sunday'),
      ]),
      splitCall(LAYERING_CALL.split(0), pieces(piece('a1'), piece('a2'), piece('a3'), piece(null), piece('gone'))),
      planCall(LAYERING_CALL.plan(1), [
        element('b1', 'text', '  Title  ', ' BIG   sale\n'),
        element('b2', 'shape', 'Dot'),
        element('b3', 'shape', 'dot'),
        element('b4', 'shape', 'price  Badge'),
      ]),
      splitCall(LAYERING_CALL.split(1), pieces(piece('b1'), piece('b2'), piece('b3'), piece('b4'), piece(null))),
      planCall(LAYERING_CALL.plan(2), [
        element('c1', 'text', 'Line', 'big sale'),
        element('c2', 'graphic', 'Price badge'),
        element('c3', 'shape', 'Dot'),
      ]),
      splitCall(LAYERING_CALL.split(2), pieces(piece('c1'), piece('c2'), piece('c3'))),
    ],
  }

  const frame = (n: number) => ({ callIndex: LAYERING_CALL.split(n) })

  describe('layerPlanOf', () => {
    it('reads the plan once its call is done', () => {
      expect(layerPlanOf(JOB, frame(0))?.elements.map((e) => e.name)).toEqual(['Headline'])
      expect(layerPlanOf({ calls: [] }, frame(0))).toBeNull()
    })
  })

  describe('framePieces', () => {
    it('gives a frame’s split pieces, and none for a split that cut none or isn’t done', () => {
      expect(framePieces(OWN_PLANS, frame(2))?.items.map((p) => p.part)).toEqual(['c1', 'c2', 'c3'])
      expect(framePieces(JOB, frame(0))).toBeNull()
      expect(framePieces({ calls: [splitCall(LAYERING_CALL.split(0), pieces())] }, frame(0))).toBeNull()
      expect(framePieces(JOB, frame(2))).toBeNull()
      expect(framePieces(JOB, frame(7))).toBeNull()
    })
  })

  describe('pieceLink', () => {
    const plan = (n: number) => layerPlanOf(OWN_PLANS, frame(n))

    it('is the job’s id and the FNV-1a hash of the part’s kind and words, a text’s words what it says', () => {
      expect(pieceLink('job7', plan(0), piece('a1'))).toBe('job7-a3e7120d')
      expect(pieceLink('job7', plan(0), piece('a2'))).toBe('job7-c3eafca2')
      const hindi = layerPlanOf({ calls: [planCall(0, [element('e1', 'text', 'Headline', 'बड़ी सेल')])] }, frame(0))
      expect(pieceLink('job7', hindi, piece('e1'))).toBe('job7-29e6b444')
    })
  })

  describe('visibleBox', () => {
    it('is the box of the pixels that show, and null when none does', () => {
      const alpha = new Uint8Array(4 * 3)
      alpha[1 * 4 + 1] = 255
      alpha[2 * 4 + 2] = 40
      expect(visibleBox(alpha, 4, 3)).toEqual({ x: 1, y: 1, width: 2, height: 2 })
      expect(visibleBox(new Uint8Array(12), 4, 3)).toBeNull()
    })
  })

  describe('pieceBox', () => {
    it('gives a backdrop the size of the picture the box the picture is drawn in, at its own ratio and a little off it', () => {
      const cases = [
        { picture: { width: 1024, height: 1024 }, frame: { width: 1080, height: 1080 } },
        { picture: { width: 576, height: 1024 }, frame: { width: 1080, height: 1920 } },
        { picture: { width: 768, height: 1360 }, frame: { width: 1080, height: 1920 } },
        { picture: { width: 1360, height: 768 }, frame: { width: 1920, height: 1080 } },
        { picture: { width: 1424, height: 800 }, frame: { width: 1200, height: 628 } },
      ]
      const boxes = cases.map(({ picture, frame: size }) => {
        const box = pieceBox(piece('bg', 0, 0, picture.width, picture.height), picture, size)
        // The renderer's own placement of the picture's fill in a layer filling the frame, inside the box by under a pixel.
        const drawn = imagePlacement(picture, { fit: 'fill' }, { x: 0, y: 0, ...size })
        const past = [
          drawn.x - box.x,
          drawn.y - box.y,
          box.x + box.width - (drawn.x + drawn.width),
          box.y + box.height - (drawn.y + drawn.height),
        ]
        for (const edge of past) {
          expect(edge).toBeGreaterThan(-1e-6)
          expect(edge).toBeLessThan(1)
        }
        return box
      })
      expect(boxes).toEqual([
        { x: 0, y: 0, width: 1080, height: 1080 },
        { x: 0, y: 0, width: 1080, height: 1920 },
        { x: -3, y: 0, width: 1086, height: 1920 },
        { x: 0, y: -3, width: 1920, height: 1086 },
        { x: 0, y: -24, width: 1200, height: 676 },
      ])
    })
  })
})

describe('piece-matcher', () => {
  /** A `width` × `height` PNG of one colour, with an opaque black box at `box` when given, over it. */
  function png(
    width: number,
    height: number,
    colour: [number, number, number, number],
    box?: [number, number, number, number],
  ): Uint8Array {
    const surface = ck.MakeSurface(width, height)
    if (!surface) throw new Error('no surface')
    const canvas = surface.getCanvas()
    canvas.clear(ck.Color(...colour))
    if (box) {
      const paint = new ck.Paint()
      paint.setColor(ck.BLACK)
      canvas.drawRect(ck.XYWHRect(...box), paint)
      paint.delete()
    }
    const image = surface.makeImageSnapshot()
    const bytes = image.encodeToBytes()
    image.delete()
    surface.delete()
    if (!bytes) throw new Error('no PNG')
    return bytes
  }

  /** A split piece of part `part`, at `x`, `y`, `width` × `height` px of the picture, recorded as asset `cut-<part>`. */
  const piece = (part: string, kind: MadePiece['kind'], x: number, y: number, width: number, height: number) => ({
    picture: { key: `originals/cut-${part}`, width, height, assetId: `cut-${part}` },
    x,
    y,
    part,
    kind,
    layer: 1,
    turned: null,
  })

  const cutOf = (...items: MadePiece[]): MadePieces => ({
    width: 64,
    height: 64,
    items,
    stuck: [],
    closeness: { mean: 1, off: 2 },
    seconds: 3,
  })

  const element = (id: string, kind: string, content = '') => ({
    id,
    kind,
    name: id,
    content,
    text_lines: [],
    box: { x_min: 0, y_min: 0, x_max: 999, y_max: 999 },
    shadow: 'none',
    group: null,
    ming_layer: 1,
  })

  const PLAN = {
    ad_type: 'graphical' as const,
    elements: [element('e1', 'text', 'Big sale'), element('e2', 'shape'), element('e3', 'graphic')] as never,
    prompt: '',
    notes: [],
    design_name: 'Sale',
  }

  const SOURCES: MatchSources = {
    kit: { colors: { primary: '#102030FF' }, fonts: {}, textStyles: [] },
    fonts: { catalog: [], uploadPath: '/fonts/' },
  }

  /** A blue picture, and a headline piece clear but for a black box in its middle. */
  const PICTURE = png(64, 64, [10, 20, 200, 1])
  const HEADLINE = png(40, 20, [0, 0, 0, 0], [10, 5, 20, 10])
  const BADGE = png(16, 16, [255, 0, 0, 1])

  const SCORES = { ssim: 0.9, inkMissed: 0, far: 0 }
  const answerFor = (job: MatchJob): MatchAnswer =>
    job.pieces[0]?.kind === 'text'
      ? { kind: 'picture', why: 'failed', scores: SCORES }
      : { kind: 'picture', why: 'photo' }

  /**
   * A matcher over `images`, with what its match client and its sources were asked, the pictures it decoded, the
   * signal its calls are given, the editor's end, and whether its match client was ended.
   */
  function matcherOver(images: Record<string, Uint8Array>) {
    const jobs: MatchJob[] = []
    const options: MatchOptions[] = []
    const decodes: Uint8Array[] = []
    let sourced = 0
    let destroyed = false
    const editor = new AbortController()
    const call = new AbortController()
    const counting = new Proxy(ck, {
      get: (target, key) =>
        key === 'MakeImageFromEncoded'
          ? (bytes: Uint8Array) => {
              decodes.push(bytes)
              return target.MakeImageFromEncoded(bytes)
            }
          : (Reflect.get(target, key) as unknown),
    })
    const asked = pieceMatcher({
      ck: counting,
      imageBytes: (assetId) => images[assetId],
      sources: () => {
        sourced++
        return Promise.resolve(SOURCES)
      },
      makeClient: () => ({
        match: (job, with_) => {
          jobs.push(job)
          options.push(with_)
          return Promise.resolve(job.pieces.map(() => answerFor(job)))
        },
        destroy: () => {
          destroyed = true
        },
      }),
      signal: editor.signal,
    })
    const matcher = (frame: Parameters<typeof asked>[0]) => asked(frame, call.signal)
    return {
      matcher,
      jobs,
      options,
      decodes,
      sourced: () => sourced,
      signal: call.signal,
      call,
      editor,
      destroyed: () => destroyed,
    }
  }

  const decoded = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))

  /**
   * What a job says is hidden of its picture of `count` pixels, a number a pixel, read as the shape matcher reads it:
   * one bit a pixel, row by row, the first pixel of a byte in its highest bit.
   */
  function hiddenIn(job: MatchJob | undefined, count: number): number[] {
    const bits = decoded(job?.hidden ?? '')
    return Array.from({ length: count }, (_, at) => ((bits[at >> 3] ?? 0) >> (7 - (at & 7))) & 1)
  }

  describe('pieceMatcher', () => {
    it('asks the matchers of each text, shape and graphic piece as a job of its own picture, a text’s with the colour behind it', async () => {
      const cut = cutOf(
        piece('e1', 'text', 8, 30, 40, 20),
        piece('e3', 'graphic', 0, 0, 16, 16),
        piece('e4', 'photo', 20, 0, 16, 16),
        piece('e2', 'shape', 40, 4, 16, 16),
      )
      const images = { pic: PICTURE, 'cut-e1': HEADLINE, 'cut-e2': BADGE, 'cut-e3': BADGE, 'cut-e4': BADGE }
      const { matcher, jobs, options, sourced, signal } = matcherOver(images)
      const answers = await matcher({ cut, plan: PLAN, reading: null, pictureAssetId: 'pic' })

      expect(sourced()).toBe(1)
      expect(jobs).toHaveLength(3)
      expect(jobs[0]).toEqual({
        picture: expect.any(String),
        pieces: [{ kind: 'text', words: 'Big sale', rect: { x: 0, y: 0, width: 40, height: 20 } }],
        kit: SOURCES.kit,
        setting: 'hybrid',
        backgrounds: [[10, 20, 200]],
      })
      expect(decoded(jobs[0]?.picture ?? '')).toEqual(HEADLINE)
      // An opaque piece no piece in front covers: no colour shows behind it, and nothing of it is hidden.
      for (const job of jobs.slice(1)) {
        expect(job).toEqual({
          picture: expect.any(String),
          pieces: [{ kind: 'shape', rect: { x: 0, y: 0, width: 16, height: 16 } }],
          kit: SOURCES.kit,
          setting: 'hybrid',
        })
        expect(decoded(job.picture)).toEqual(BADGE)
      }
      expect(options).toEqual([
        { fonts: SOURCES.fonts, signal },
        { fonts: SOURCES.fonts, signal },
        { fonts: SOURCES.fonts, signal },
      ])
      // By the piece's number among the frame's pieces: the photo between them is asked of no matcher.
      expect([...answers]).toEqual([
        [0, { kind: 'picture', why: 'failed', scores: SCORES }],
        [1, { kind: 'picture', why: 'photo' }],
        [3, { kind: 'picture', why: 'photo' }],
      ])
    })

    it('tells a shape what the pieces in front of it cover of it, where they are at least half opaque', async () => {
      // The headline's black box lies over the picture's pixels 18 to 37 across and 35 to 44 down; the rest of it is clear.
      const cut = cutOf(piece('e1', 'text', 8, 30, 40, 20), piece('e2', 'shape', 30, 40, 16, 16))
      const { matcher, jobs } = matcherOver({ pic: PICTURE, 'cut-e1': HEADLINE, 'cut-e2': BADGE })
      await matcher({ cut, plan: PLAN, reading: null, pictureAssetId: 'pic' })

      expect(jobs[0]).not.toHaveProperty('hidden')
      // The badge's first 8 pixels across and first 5 down lie under the box.
      const partly = Array.from({ length: 16 * 16 }, (_, at) => (at % 16 < 8 && at < 5 * 16 ? 1 : 0))
      expect(hiddenIn(jobs[1], 16 * 16)).toEqual(partly)
      expect(MatchJob.safeParse(jobs[1]).success).toBe(true)
    })

    it('asks no matcher once its call is stopped, and ends its match client with the editor', async () => {
      const cut = cutOf(piece('e2', 'shape', 40, 4, 16, 16))
      const stopped = matcherOver({ pic: PICTURE, 'cut-e2': BADGE })
      stopped.call.abort(new Error('too long'))
      await expect(stopped.matcher({ cut, plan: PLAN, reading: null, pictureAssetId: 'pic' })).rejects.toThrow(
        'too long',
      )
      expect(stopped.jobs).toEqual([])
      expect(stopped.destroyed()).toBe(false)
      stopped.editor.abort()
      expect(stopped.destroyed()).toBe(true)
    })
  })
})

describe('piece-matching', () => {
  const piece = (part: string | null, kind: MadePiece['kind'], x = 0, y = 0, width = 100, height = 40): MadePiece => ({
    picture: { key: 'k', width, height, assetId: `cut-${part ?? 'loose'}` },
    x,
    y,
    part,
    kind,
    layer: 1,
    turned: null,
  })

  /** A text part of a plan saying `content`, in `lines` when the plan found them, in a box on the plan's grid. */
  const part = (
    id: string,
    content: string,
    lines: string[] = [],
    box = { x_min: 0, y_min: 0, x_max: 999, y_max: 999 },
  ) => ({
    id,
    kind: 'text' as const,
    name: 'Headline',
    content,
    text_lines: lines,
    box,
    shadow: 'none' as const,
    group: null,
    ming_layer: 1,
  })

  const planOf = (...elements: LayerPlanAnswer['elements']): LayerPlanAnswer => ({
    ad_type: 'graphical',
    elements,
    prompt: '',
    notes: [],
    design_name: 'Sale',
  })

  /** A reading of block `id` as `text`, set in a font or in custom lettering. */
  const readingOf = (id: string, text: string, lettering: 'font' | 'custom' = 'font'): ReadingAnswer => ({
    blocks: [
      {
        id,
        text,
        corrections: [],
        lettering,
        style: 'sans-serif',
        italic: false,
        rounded: false,
        mixed_styles: false,
        mixed_note: '',
      },
    ],
  })

  /** A text layer as the text matcher answers it, in its piece's pixels. */
  const text = (props: Record<string, unknown> = {}) =>
    UnplacedLayer.parse({
      type: 'text',
      name: 'Big sale',
      props: {
        x: 4,
        y: 6,
        width: 80,
        height: 30,
        text: 'Big sale',
        boxMode: 'autoWidth',
        style: { fontFamily: 'Inter', fontWeight: 700, fontSize: 24, color: '#111111FF' },
        ...props,
      },
    })

  const SCORES = { ssim: 0.9, inkMissed: 0, far: 0 }
  const answerOf = (layers: UnplacedLayer[], approximate = false): MatchAnswer => ({
    kind: 'layers',
    layers,
    scores: SCORES,
    approximate,
  })

  describe('matchedAs', () => {
    const plan = planOf(part('e1', 'Big sale', ['Big', 'sale']), part('e2', 'Shop now'), part('e3', '  '))

    it('matches a text piece as the words the reading read, else the plan’s lines, else its content', () => {
      expect(matchedAs(plan, readingOf('e1', ' Big\nsale! '), piece('e1', 'text'))).toEqual({
        kind: 'text',
        words: 'Big\nsale!',
      })
      expect(matchedAs(plan, readingOf('e1', '  '), piece('e1', 'text'))).toEqual({ kind: 'text', words: 'Big\nsale' })
      expect(matchedAs(plan, null, piece('e2', 'text'))).toEqual({ kind: 'text', words: 'Shop now' })
    })

    it('keeps a picture every other kind, a text with no part or no words, custom lettering and a piece too big to match', () => {
      for (const kind of ['logo', 'cutout', 'photo', 'other'] as const)
        expect(matchedAs(plan, null, piece('e1', kind))).toBeNull()
      expect(matchedAs(plan, null, piece('gone', 'text'))).toBeNull()
      expect(matchedAs(null, null, piece('e1', 'text'))).toBeNull()
      expect(matchedAs(plan, null, piece('e3', 'text'))).toBeNull()
      expect(matchedAs(plan, readingOf('e1', 'Big sale', 'custom'), piece('e1', 'text'))).toBeNull()
      expect(matchedAs(plan, null, piece('e1', 'shape', 0, 0, 2049, 10))).toBeNull()
      expect(matchedAs(plan, null, piece('e1', 'shape', 0, 0, 2048, 10))).toEqual({ kind: 'shape' })
    })
  })

  describe('seenBehind', () => {
    /** A picture of `count` pixels in a row, each of `colour(i)`. */
    const row = (count: number, colour: (i: number) => [number, number, number, number]) => ({
      width: count,
      height: 1,
      pixels: Uint8Array.from(Array.from({ length: count }, (_, i) => colour(i)).flat()),
    })

    it('is the median colour of the picture where the piece is clear', () => {
      // The piece covers the first 20 pixels; behind the rest the picture is mostly one blue, with a few stray reds.
      const piecePixels = row(60, (i) => [0, 0, 0, i < 20 ? 255 : i < 22 ? 7 : 0])
      const under = row(60, (i) => (i < 20 ? [9, 9, 9, 255] : i % 10 === 0 ? [250, 0, 0, 255] : [10, 20, 200, 255]))
      expect(seenBehind(under, piecePixels)).toEqual([10, 20, 200])
    })
  })

  describe('matchedLayers', () => {
    it('places a layer where the picture’s fill draws its piece, its box and every size scaled with the picture', () => {
      // A 512 px picture fills a 1024 px frame at twice its size.
      const [placed] =
        matchedLayers([text()], { x: 100, y: 50 }, { width: 512, height: 512 }, { width: 1024, height: 1024 }) ?? []
      expect(placed?.props).toMatchObject({ x: 208, y: 112, width: 160, height: 60, style: { fontSize: 48 } })
      expect(placed).toMatchObject({ type: 'text', name: 'Big sale' })
    })
  })

  describe('rebuiltLayers', () => {
    const size = { width: 1000, height: 1000 }
    // The headline's box on the plan's grid is 300 × 100 px of the picture.
    const plan = planOf(part('e1', 'Big sale', [], { x_min: 100, y_min: 100, x_max: 399, y_max: 199 }))
    const inside = piece('e1', 'text', 100, 100, 300, 100)

    it('places a matcher’s layers, and keeps a picture a piece the matcher kept one or that has no answer', () => {
      expect(rebuiltLayers(answerOf([text()]), inside, plan, size, size)).toHaveLength(1)
      expect(rebuiltLayers({ kind: 'picture', why: 'photo' }, inside, plan, size, size)).toBeNull()
      expect(rebuiltLayers(undefined, inside, plan, size, size)).toBeNull()
    })
  })
})
