// Consolidated matcher pixel checks: matchText across Latin/Arabic/Devanagari,
// matchShapes across all 15 shape/gradient/path/tooManyParts archetypes, and hidden-mask clipping via pieceMatcher.
import { afterAll, describe, expect, it } from 'vitest'

import { pieceMatcher } from '@dazbee/editor/piece-matcher'
import { looksSame, matchShapes, matchText } from '@dazbee/matchers'
import { textMatcherFiles } from '@dazbee/matchers/test-text-files'
import { lightFonts, lightPieces, textJob } from '@dazbee/matchers/test-text-pieces'
import { type Pixels, renderPixels } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import {
  type MadePiece,
  type MadePieces,
  type MatchAnswer,
  MatchJob,
  type Paint,
  type PictureWhy,
  type UnplacedLayer,
} from '@dazbee/schema'

import { encodePng } from './pixels.ts'

const ck = await loadCanvasKit()
const text = await textMatcherFiles()
const textFonts = lightFonts()
afterAll(() => text.model.release())

const TEXTS = [
  { id: 'latin-plain', face: 'Montserrat|800|normal' },
  { id: 'arabic-plain', face: 'Cairo|600|normal' },
  { id: 'devanagari-plain', face: 'Hind|500|normal' },
]
const NAVY: Paint = { type: 'solid', color: '#1E3A8AFF' }
const CORAL: Paint = { type: 'solid', color: '#F2765AFF' }
const CELL = 240
const COLUMNS = 4
const HEART =
  'M50 90 C20 65 0 45 0 25 C0 10 12 0 27 0 C38 0 46 7 50 15 C54 7 62 0 73 0 C88 0 100 10 100 25 C100 45 80 65 50 90 Z'

type DrawnProps = { x: number; y: number } & Record<string, unknown>
type Graphic = Extract<UnplacedLayer, { type: 'graphic' }>

interface ShapePiece {
  name: string
  group: 'primitives' | 'strokes-and-gradients' | 'complex-and-limits'
  graphics: DrawnProps[]
  kinds: string[]
  why?: PictureWhy
  check?: (graphics: Graphic[], piece: Pixels) => void
}

function freeShape(cx: number, cy: number, r: number, seed: number, color: `#${string}`): DrawnProps {
  const corners = Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * 2 * Math.PI
    const reach = 0.7 + 0.3 * Math.abs(Math.sin(seed * (i + 1) * 1.7))
    return `${(50 + 50 * reach * Math.cos(a)).toFixed(2)} ${(50 + 50 * reach * Math.sin(a)).toFixed(2)}`
  })
  return {
    x: cx - r,
    y: cy - r,
    width: 2 * r,
    height: 2 * r,
    shape: { kind: 'path', d: `M${corners.join(' L')} Z`, fillRule: 'nonzero', drawnIn: { width: 100, height: 100 } },
    fills: [{ type: 'solid', color }],
  }
}

const PIECES: ShapePiece[] = [
  {
    name: 'a rectangle',
    group: 'primitives',
    graphics: [{ x: 20, y: 40, width: 140, height: 100, shape: { kind: 'rect', cornerRadius: 0 }, fills: [NAVY] }],
    kinds: ['rect'],
    check: ([rect]) => {
      expect(rect?.props.fills).toEqual([NAVY])
      expect(rect?.bindings).toBeUndefined()
    },
  },
  {
    name: 'a rounded rectangle',
    group: 'primitives',
    graphics: [{ x: 20, y: 40, width: 140, height: 100, shape: { kind: 'rect', cornerRadius: 18 }, fills: [CORAL] }],
    kinds: ['rect'],
    check: ([rect]) => expect(rect?.props.shape).toMatchObject({ cornerRadius: expect.closeTo(18, 0) }),
  },
  {
    name: 'an ellipse',
    group: 'primitives',
    graphics: [{ x: 20, y: 40, width: 140, height: 90, shape: { kind: 'ellipse' }, fills: [NAVY] }],
    kinds: ['ellipse'],
  },
  {
    name: 'a hexagon',
    group: 'primitives',
    graphics: [
      { x: 30, y: 30, width: 120, height: 120, shape: { kind: 'polygon', sides: 6, cornerRadius: 0 }, fills: [NAVY] },
    ],
    kinds: ['polygon'],
    check: ([hex]) => expect(hex?.props.shape).toMatchObject({ sides: 6 }),
  },
  {
    name: 'a starburst',
    group: 'primitives',
    graphics: [
      {
        x: 30,
        y: 30,
        width: 120,
        height: 120,
        shape: { kind: 'star', points: 16, innerRadius: 0.8, cornerRadius: 0 },
        fills: [CORAL],
      },
    ],
    kinds: ['star'],
    check: ([star]) => expect(star?.props.shape).toMatchObject({ points: 16 }),
  },
  {
    name: 'a heart',
    group: 'primitives',
    graphics: [
      {
        x: 30,
        y: 30,
        width: 120,
        height: 120,
        shape: { kind: 'path', d: HEART, fillRule: 'nonzero', drawnIn: { width: 100, height: 100 } },
        fills: [CORAL],
      },
    ],
    kinds: ['path'],
  },
  {
    name: 'a turned line',
    group: 'strokes-and-gradients',
    graphics: [
      {
        x: 30,
        y: 78,
        width: 180,
        height: 8,
        rotation: 15,
        shape: { kind: 'line', start: 'none', end: 'none' },
        strokes: [{ paint: NAVY, width: 8, align: 'center', cap: 'butt' }],
      },
    ],
    kinds: ['line'],
    check: ([line]) => {
      expect(line?.props).toMatchObject({ rotation: expect.closeTo(15, 0) })
      expect(line?.props.strokes[0]).toMatchObject({ width: expect.closeTo(8, 0) })
    },
  },
  {
    name: 'a turned line with round caps',
    group: 'strokes-and-gradients',
    graphics: [
      {
        x: 30,
        y: 78,
        width: 180,
        height: 4,
        rotation: 15,
        shape: { kind: 'line', start: 'none', end: 'none' },
        strokes: [{ paint: NAVY, width: 4, align: 'center', cap: 'round' }],
      },
    ],
    kinds: ['rect'],
    check: ([pill]) =>
      expect(pill?.props).toMatchObject({
        width: expect.closeTo(184, -0.5),
        height: expect.closeTo(4, 0),
        rotation: expect.closeTo(15, 0),
      }),
  },
  {
    name: 'a ring',
    group: 'strokes-and-gradients',
    graphics: [
      {
        x: 30,
        y: 30,
        width: 120,
        height: 120,
        shape: { kind: 'ellipse' },
        strokes: [{ paint: CORAL, width: 12, align: 'inside' }],
      },
    ],
    kinds: ['ellipse'],
    check: ([ring]) => {
      expect(ring?.props.fills).toEqual([])
      expect(ring?.props.strokes[0]).toMatchObject({ align: 'inside', width: expect.closeTo(12, -0.5) })
    },
  },
  {
    name: 'a dashed outline',
    group: 'strokes-and-gradients',
    graphics: [
      {
        x: 20,
        y: 40,
        width: 140,
        height: 100,
        shape: { kind: 'rect', cornerRadius: 0 },
        strokes: [{ paint: CORAL, width: 4, align: 'inside', dashes: [12, 6] }],
      },
    ],
    kinds: ['path'],
    check: ([dashes]) => {
      expect(dashes?.props.fills).toEqual([CORAL])
      expect(dashes?.props.strokes).toEqual([])
    },
  },
  {
    name: 'a linear gradient',
    group: 'strokes-and-gradients',
    graphics: [
      {
        x: 20,
        y: 50,
        width: 140,
        height: 80,
        shape: { kind: 'rect', cornerRadius: 0 },
        fills: [
          {
            type: 'linear',
            from: { x: 0, y: 0 },
            to: { x: 1, y: 0 },
            stops: [
              { offset: 0, color: '#2563EBFF' },
              { offset: 1, color: '#93C5FDFF' },
            ],
          },
        ],
      },
    ],
    kinds: ['rect'],
    check: ([rect]) => expect(rect?.props.fills[0]).toMatchObject({ type: 'linear' }),
  },
  {
    name: 'a radial gradient',
    group: 'strokes-and-gradients',
    graphics: [
      {
        x: 30,
        y: 30,
        width: 120,
        height: 120,
        shape: { kind: 'ellipse' },
        fills: [
          {
            type: 'radial',
            center: { x: 0.5, y: 0.5 },
            radius: 0.5,
            stops: [
              { offset: 0, color: '#BFDBFEFF' },
              { offset: 1, color: '#2563EBFF' },
            ],
          },
        ],
      },
    ],
    kinds: ['ellipse'],
    check: ([disc]) => expect(disc?.props.fills[0]).toMatchObject({ type: 'radial' }),
  },
  {
    name: 'five free shapes',
    group: 'complex-and-limits',
    graphics: [
      freeShape(75, 75, 68, 1, '#2E9E4FFF'),
      freeShape(165, 75, 68, 2, '#F47B20FF'),
      freeShape(75, 165, 68, 3, '#2563EBFF'),
      freeShape(165, 165, 68, 4, '#D61F8CFF'),
      freeShape(120, 120, 45, 5, '#FBD72BFF'),
    ],
    kinds: ['path', 'path', 'path', 'path', 'path'],
    check: (paths, piece) => expect(looksSame('shape', piece, drawnAlone(paths)).same).toBe(true),
  },
  {
    name: 'a picture of thousands of colours',
    group: 'complex-and-limits',
    graphics: [
      {
        x: 20,
        y: 20,
        width: 200,
        height: 200,
        shape: { kind: 'rect', cornerRadius: 0 },
        fills: [
          {
            type: 'linear',
            from: { x: 0, y: 0 },
            to: { x: 1, y: 0 },
            stops: ['#FF0000FF', '#FFFF00FF', '#00FF00FF', '#00FFFFFF', '#0000FFFF', '#FF00FFFF', '#FF0000FF'].map(
              (color, i) => ({ offset: i / 6, color }),
            ),
          },
          {
            type: 'linear',
            from: { x: 0, y: 0 },
            to: { x: 0, y: 1 },
            stops: [
              { offset: 0, color: '#FFFFFFFF' },
              { offset: 0.5, color: '#FFFFFF00' },
              { offset: 0.5, color: '#00000000' },
              { offset: 1, color: '#000000FF' },
            ],
          },
        ],
      },
    ],
    kinds: [],
    why: 'tooManyParts',
  },
  {
    name: 'a circle over a rectangle',
    group: 'complex-and-limits',
    graphics: [
      { x: 20, y: 50, width: 120, height: 90, shape: { kind: 'rect', cornerRadius: 0 }, fills: [NAVY] },
      { x: 100, y: 30, width: 60, height: 60, shape: { kind: 'ellipse' }, fills: [CORAL] },
    ],
    kinds: ['rect', 'ellipse'],
  },
]

const cellOf = (i: number) => ({ x: (i % COLUMNS) * CELL, y: Math.floor(i / COLUMNS) * CELL })
const PICTURE = renderPixels(
  ck,
  {
    meta: { designId: 'shape-pieces', name: 'Shape pieces' },
    pages: { p: { name: 'Page 1', order: 'a0' } },
    frames: {
      f: {
        pageId: 'p',
        name: 'Pieces',
        width: CELL * COLUMNS,
        height: CELL * Math.ceil(PIECES.length / COLUMNS),
        x: 0,
        y: 0,
        fills: [],
        order: 'a0',
      },
    },
    nodes: Object.fromEntries(
      PIECES.flatMap((piece, i) =>
        piece.graphics.map((props, j) => [
          `n${i}_${j}`,
          {
            type: 'graphic',
            parentId: 'f',
            link: `n${i}_${j}`,
            index: `a${String(i).padStart(2, '0')}${j}`,
            name: piece.name,
            props: {
              rotation: 0,
              fills: [],
              strokes: [],
              ...props,
              x: props.x + cellOf(i).x,
              y: props.y + cellOf(i).y,
            },
          },
        ]),
      ),
    ),
  },
  'f',
  { fonts: [], fallbackFamilies: [], images: {} },
)
const JOB = MatchJob.parse({
  picture: Buffer.from(encodePng(ck, PICTURE)).toString('base64'),
  pieces: PIECES.map((_, i) => ({ kind: 'shape', rect: { ...cellOf(i), width: CELL, height: CELL } })),
  kit: { colors: { primary: '#1E3A8AFF' }, fonts: {}, textStyles: [] },
})

function graphicsOf(answer: MatchAnswer | undefined): Graphic[] {
  if (answer?.kind !== 'layers') throw new Error(`a picture: ${answer?.why}`)
  return answer.layers.flatMap((layer) => (layer.type === 'graphic' ? [layer] : []))
}
function cellPixels(i: number): Pixels {
  const { x, y } = cellOf(i)
  const pixels = new Uint8Array(CELL * CELL * 4)
  for (let row = 0; row < CELL; row++) {
    const from = ((y + row) * PICTURE.width + x) * 4
    pixels.set(PICTURE.pixels.subarray(from, from + CELL * 4), row * CELL * 4)
  }
  return { width: CELL, height: CELL, pixels }
}
function drawnAlone(graphics: readonly Graphic[]): Pixels {
  return renderPixels(
    ck,
    {
      meta: { designId: 'rebuilt-piece', name: 'Rebuilt piece' },
      pages: { p: { name: 'Page 1', order: 'a0' } },
      frames: { f: { pageId: 'p', name: 'Piece', width: CELL, height: CELL, x: 0, y: 0, fills: [], order: 'a0' } },
      nodes: Object.fromEntries(
        graphics.map((g, j) => [`n${j}`, { ...g, parentId: 'f', link: `n${j}`, index: `a${j}` }]),
      ),
    },
    'f',
    { fonts: [], fallbackFamilies: [], images: {} },
  )
}

describe('matchText', () => {
  const pieces = lightPieces(ck, textFonts)
  it.each(TEXTS)('gives the $id text back as one text layer in $face', async ({ id, face }) => {
    const drawn = pieces.find((piece) => piece.id === id)
    if (!drawn) throw new Error(`no text ${id}`)
    expect(drawn.key).toBe(face)
    const { job, piece } = textJob(ck, drawn.pixels, drawn.words)
    const deps = { ck, ...text, fonts: { face: async (key: string) => textFonts.get(key) ?? null } }
    const answer = await matchText(job, piece, deps)
    if (id === 'latin-plain') expect(await matchText(job, piece, deps)).toEqual(answer)
    if (answer.kind !== 'layers') throw new Error(`a picture: ${answer.why}`)
    const [layer] = answer.layers
    if (layer?.type !== 'text') throw new Error('no text layer')
    const { style } = layer.props
    expect(`${style.fontFamily}|${style.fontWeight}|${style.fontStyle}`).toBe(face)
    expect(layer.props.text).toBe(drawn.words)
  })
})

describe('matchShapes and hidden-mask clipping', () => {
  it.each(['primitives', 'strokes-and-gradients', 'complex-and-limits'] as const)(
    'matches %s shape pieces accurately',
    (group) => {
      for (const [i, { name, group: g, kinds, why, check }] of PIECES.entries()) {
        if (g !== group) continue
        const piece = JOB.pieces[i]
        if (!piece) throw new Error('no piece')
        const answer = matchShapes(ck, JOB, piece)
        if (i === 0) expect(matchShapes(ck, JOB, piece)).toEqual(answer)
        if (why) {
          expect(answer, name).toMatchObject({ kind: 'picture', why })
          continue
        }
        const graphics = graphicsOf(answer)
        expect(
          graphics.map((gr) => gr.props.shape.kind),
          name,
        ).toEqual(kinds)
        check?.(graphics, cellPixels(i))
      }
    },
  )

  it('rebuilds only visible halves when Make editable marks a piece half hidden by an opaque layer in front', async () => {
    const WIDTH = 250
    const HEIGHT = 160
    const png = (width: number, height: number, colour: (x: number) => number[]) => {
      const pixels = new Uint8Array(width * height * 4)
      for (let i = 0; i < width * height; i++) pixels.set([...colour(i % width), 255], i * 4)
      return encodePng(ck, { width, height, pixels })
    }
    const TWO_HALVES = png(WIDTH, HEIGHT, (x) => (x < WIDTH / 2 ? [30, 58, 138] : [242, 118, 90]))
    const COVER = png(WIDTH / 2, HEIGHT, () => [128, 128, 128])
    const piece = (assetId: string, kind: MadePiece['kind'], x: number, width: number): MadePiece => ({
      picture: { key: `originals/${assetId}`, width, height: HEIGHT, assetId },
      x,
      y: 0,
      part: null,
      kind,
      layer: 1,
      turned: null,
    })
    const rebuiltColours = async (...inFront: MadePiece[]) => {
      const jobs: MatchJob[] = []
      const images: Record<string, Uint8Array> = { halves: TWO_HALVES, cover: COVER }
      const matcher = pieceMatcher({
        ck,
        imageBytes: (id) => images[id],
        sources: () =>
          Promise.resolve({
            kit: { colors: {}, fonts: {}, textStyles: [] },
            fonts: { catalog: [], uploadPath: '/fonts/' },
          }),
        signal: new AbortController().signal,
        makeClient: () => ({
          match: (job) => {
            const parsed = MatchJob.parse(job)
            jobs.push(parsed)
            return Promise.resolve(parsed.pieces.map((one) => matchShapes(ck, parsed, one)))
          },
          destroy: () => {},
        }),
      })
      const cut: MadePieces = {
        width: WIDTH,
        height: HEIGHT,
        items: [...inFront, piece('halves', 'shape', 0, WIDTH)],
        stuck: [],
        closeness: { mean: 0, off: 0 },
        seconds: 0,
      }
      const answers = await matcher(
        { cut, plan: null, reading: null, pictureAssetId: null },
        new AbortController().signal,
      )
      expect(jobs).toHaveLength(1)
      expect(jobs[0]?.hidden !== undefined).toBe(inFront.length > 0)
      return graphicsOf(answers.get(inFront.length)).flatMap((g) =>
        (g.props.fills ?? []).flatMap((f) => (f.type === 'solid' ? [f.color] : [])),
      )
    }

    expect(await rebuiltColours()).toEqual(['#1E3A8AFF', '#F2765AFF'])
    expect(await rebuiltColours(piece('cover', 'photo', WIDTH / 2, WIDTH / 2))).toEqual(['#1E3A8AFF'])
    expect(await rebuiltColours(piece('cover', 'photo', 0, WIDTH / 2))).toEqual(['#F2765AFF'])
  })
})
