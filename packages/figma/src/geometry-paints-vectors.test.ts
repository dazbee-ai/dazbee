import { describe, expect, it } from 'vitest'

import type { Layer } from '@dazbee/schema'
import { apply, type Matrix, multiply } from '@dazbee/svg'

import { placementOf, poseOf, spaceOf } from './geometry.ts'
import { angularPaint, linearPaint, ovalOf, paintsFrom, radialPaint } from './paints.ts'
import { readFigmaFile } from './read.ts'
import { newReport } from './report.ts'
import {
  aabb,
  box,
  frame,
  MIRROR_X,
  MIRROR_Y,
  node,
  onePage,
  outline,
  placedAt,
  rectangle,
  solid,
  type TestNode,
  turned,
  vector,
} from './test-figma.ts'
import { built, childrenOf, ck, countOf, drawnAt, imported, layersOf, linesOf, onlyFrame } from './test-import.ts'

const FRAME_AT: Matrix = [1, 0, 0, 1, 100, 100]
const ZERO_FRAME: Matrix = [1, 0, 0, 1, 0, 0]
const inFrame = (children: TestNode[], extra = {}) => onePage([frame('1:1', box(0, 0, 400, 300), children, extra)])
const inOffsetFrame = (children: TestNode[]) =>
  onePage([frame('1:1', box(100, 100, 400, 300), children, placedAt(FRAME_AT, 400, 300))])
const rectWith = (extra: Record<string, unknown>) => inFrame([rectangle('1:2', box(0, 0, 400, 200), extra)])
const propsOf = (text: string) => layersOf(onlyFrame(text))['1-2']?.props as Record<string, unknown>

function expectDrawnAs(nodes: Record<string, Layer>, id: string, world: Matrix, width: number, height: number) {
  for (const [x, y] of [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ] as const) {
    const figma = apply(world, x, y)
    const drawn = drawnAt(nodes, id, { x, y })
    expect(drawn.x).toBeCloseTo(figma.x - FRAME_AT[4], 6)
    expect(drawn.y).toBeCloseTo(figma.y - FRAME_AT[5], 6)
  }
}

describe('geometry: placement, pose, skew, clamping and settle', () => {
  const square = 'M0 0L20 0L20 10L0 10Z'

  it('places group children in frame/group space, handles rotation fallback without matrix, and corrects matrix-box drift', () => {
    const groupAt = multiply(FRAME_AT, turned(30, 50, 50))
    const inFrameSpace = multiply(FRAME_AT, turned(0, 60, 60))
    const inGroupSpace = multiply(groupAt, turned(0, 20, 20))
    const nodes = layersOf(
      onlyFrame(
        inOffsetFrame([
          node('GROUP', '1:2', box(0, 0, 0, 0), {
            ...placedAt(groupAt, 40, 40, FRAME_AT),
            children: [
              rectangle('1:3', box(0, 0, 0, 0), placedAt(inFrameSpace, 10, 10, FRAME_AT)),
              rectangle('1:4', box(0, 0, 0, 0), placedAt(inGroupSpace, 10, 10, groupAt)),
            ],
          }),
        ]),
      ),
    )
    expectDrawnAs(nodes, '1-3', inFrameSpace, 10, 10)
    expectDrawnAs(nodes, '1-4', inGroupSpace, 10, 10)

    const file = readFigmaFile(onePage([rectangle('1:2', box(0, 0, 20, 20), { rotation: Math.PI / 2 })]))
    if ('error' in file) throw new Error(file.error)
    const placed =
      file.document.children[0]?.children[0] && placementOf(file.document.children[0].children[0], spaceOf(null))
    expect(placed && apply(placed.world, 20, 0)).toMatchObject({ x: expect.closeTo(0), y: expect.closeTo(0) })

    const world = multiply(FRAME_AT, turned(30, 50, 50))
    const truth = multiply([1, 0, 0, 1, 40, 0], world)
    const drifted = layersOf(
      onlyFrame(
        inOffsetFrame([
          rectangle('1:2', box(0, 0, 0, 0), {
            ...placedAt(world, 40, 20, FRAME_AT),
            absoluteBoundingBox: aabb(truth, 40, 20),
          }),
        ]),
      ),
    )
    expect(drifted['1-2']?.props.rotation).toBeCloseTo(30)
    expectDrawnAs(drifted, '1-2', truth, 40, 20)
  })

  it('handles poseOf flips/float32/skew, pushes group mirrors and skews into paths, and reports unskewed boxes', () => {
    expect(poseOf(multiply(turned(0, 50, 0), MIRROR_X), 50, 20, false).flips).toEqual({ flipX: true })
    expect(poseOf(multiply(turned(0, 0, 20), MIRROR_Y), 50, 20, false).flips).toEqual({ flipY: true })
    const f = Math.fround
    const f32 = poseOf([f(Math.SQRT1_2), f(Math.SQRT1_2), f(-Math.SQRT1_2), f(Math.SQRT1_2), 0, 0], 100, 50, false)
    expect(f32.skewed).toBe(false)
    expect(f32.box.rotation).toBeCloseTo(45, 5)
    expect(poseOf(multiply(turned(30, 10, 10), [1, 0, 0.5, 1, 0, 0]), 40, 20, false).skewed).toBe(true)

    const groupAt = multiply(FRAME_AT, multiply(turned(0, 200, 0), MIRROR_X))
    const mirroredText = inOffsetFrame([
      node('GROUP', '1:2', box(0, 0, 0, 0), {
        ...placedAt(groupAt, 70, 10, FRAME_AT),
        children: [
          vector('1:3', multiply(groupAt, turned(0, 0, 0)), 20, 10, { fillGeometry: [outline(square)] }, groupAt),
        ],
      }),
    ])
    const mirroredNodes = layersOf(onlyFrame(mirroredText))
    expect(mirroredNodes['1-2']?.props).not.toHaveProperty('flipX')
    expect(mirroredNodes['1-3']?.props).toMatchObject({ x: 180, width: 20, flipX: true })

    const skewAt = multiply(FRAME_AT, multiply(turned(0, 10, 10), [1, 0, 1, 1, 0, 0]))
    const skewedPath = inOffsetFrame([
      vector('1:2', skewAt, 20, 10, { fillGeometry: [outline(square)], fills: [solid('#ff0000')] }, FRAME_AT),
    ])
    expect(layersOf(onlyFrame(skewedPath))['1-2']?.props).toMatchObject({
      x: 10,
      y: 10,
      width: 30,
      height: 10,
      shape: { kind: 'path', d: 'M0 0L20 0L30 10L10 10Z' },
    })
    const handles = built(skewedPath).paints['1-2']?.handles
    expect(handles && apply(handles, 0, 1).x).toBeCloseTo(1 / 3)

    const skewedBox = inOffsetFrame([
      rectangle('1:2', box(0, 0, 0, 0), placedAt(multiply(FRAME_AT, [1, 0, 0.5, 1, 0, 0]), 20, 10, FRAME_AT)),
    ])
    expect(linesOf(skewedBox)).toEqual(['skewed-layers'])
  })

  it('clamps extreme positions/sizes to finite bounds and settles nested rotated boxes and groups accurately', () => {
    const clampedText = inOffsetFrame([
      rectangle('1:2', box(0, 0, 0, 0), placedAt(multiply(FRAME_AT, turned(0, 2e7, -3e7)), 10, 10, FRAME_AT)),
      rectangle('1:3', box(0, 0, 0, 0), { ...placedAt(FRAME_AT, 10, 10, FRAME_AT), size: { x: 1e300, y: 10 } }),
    ])
    const clamped = layersOf(onlyFrame(clampedText))
    expect(clamped['1-2']?.props).toMatchObject({ x: 1e7, y: -1e7 })
    expect(clamped['1-3']?.props.width).toBe(1e6)
    expect(countOf(clampedText, 'positions-clamped')).toBe(2)

    const boxAt = multiply(FRAME_AT, turned(30, 120, 40))
    const childAt = multiply(boxAt, turned(15, 30, 10))
    const settled = layersOf(
      onlyFrame(
        inOffsetFrame([
          frame(
            '1:2',
            box(0, 0, 0, 0),
            [rectangle('1:3', box(0, 0, 0, 0), placedAt(childAt, 40, 20, boxAt))],
            placedAt(boxAt, 160, 90, FRAME_AT),
          ),
        ]),
      ),
    )
    expect(settled['1-2']?.props.rotation).toBeCloseTo(30)
    expect(settled['1-3']?.props.rotation).toBeCloseTo(15)
    expectDrawnAs(settled, '1-2', boxAt, 160, 90)
    expectDrawnAs(settled, '1-3', childAt, 40, 20)
  })
})

describe('paints, strokes, images and gradient math', () => {
  const pt = (x: number, y: number) => ({ x, y })
  const stops = [
    { offset: 0, color: '#FF0000FF' },
    { offset: 1, color: '#0000FFFF' },
  ]
  const REF = 'a'.repeat(40)

  it('converts solid, linear/diamond gradients, blend modes, unsupported paints, strokes and corner smoothing', () => {
    const color = { r: 1, g: 0.5, b: 0, a: 0.25 }
    const linear = {
      type: 'GRADIENT_LINEAR',
      visible: false,
      gradientHandlePositions: [pt(0, 0.5), pt(1, 0.5), pt(0, 1)],
      gradientStops: [
        { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
        { position: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
      ],
    }
    const diamond = {
      ...linear,
      visible: true,
      type: 'GRADIENT_DIAMOND',
      gradientHandlePositions: [pt(0.5, 0.5), pt(1, 0.5), pt(0.5, 1)],
    }
    const text = rectWith({
      fills: [
        { type: 'SOLID', color, opacity: 0.5, blendMode: 'MULTIPLY' },
        linear,
        diamond,
        { type: 'EMOJI' },
        { type: 'VIDEO' },
        { type: 'PATTERN' },
        { type: 'IMAGE', imageRef: '__proto__' },
      ],
      strokes: [solid('#ff0000')],
      strokeWeight: 3,
      strokeAlign: 'INSIDE',
      strokeDashes: [4, 2],
      strokeCap: 'ROUND',
      strokeJoin: 'BEVEL',
      strokeMiterAngle: 60,
      individualStrokeWeights: { top: 1, right: 4, bottom: 1, left: 2 },
      cornerRadius: 8,
      cornerSmoothing: 0.6,
    })
    const props = propsOf(text)
    expect(props.fills).toMatchObject([
      { type: 'solid', color: '#FF800040', opacity: 0.5 },
      { type: 'linear', from: { x: 0, y: 0.5 }, to: { x: 1, y: 0.5 }, stops, visible: false },
      { type: 'radial', center: { x: 0.5, y: 0.5 } },
    ])
    expect(props.strokes).toMatchObject([
      {
        paint: { type: 'solid', color: '#FF0000FF' },
        width: 4,
        align: 'inside',
        dashes: [4, 2],
        cap: 'round',
        join: 'bevel',
      },
    ])
    expect((props.strokes as { miterLimit: number }[])[0]?.miterLimit).toBeCloseTo(2, 12)
    expect(linesOf(text)).toEqual([
      'paint-blend-modes',
      'diamond-gradients',
      'radial-ovals-round',
      'emoji-paints',
      'video-paints',
      'pattern-paints',
      'missing-images',
      'stroke-weights-widest',
      'corner-smoothing',
    ])

    const report = newReport()
    expect(
      paintsFrom(report, { id: '7:1', name: 'Card' }, [solid('#ffffff'), { type: 'EMOJI' }], {
        handles: ZERO_FRAME,
        width: 100,
        height: 100,
      }),
    ).toEqual([{ type: 'solid', color: '#FFFFFFFF' }])
  })

  it('converts image fills (fill/fit/tile/clamped/stretch/turned/adjust/gif) and deduplicates imageRefs', () => {
    const img = (extra: Record<string, unknown> = {}) => ({ type: 'IMAGE', imageRef: REF, scaleMode: 'FILL', ...extra })
    const text = rectWith({
      fills: [
        img({ opacity: 0.5 }),
        img({ scaleMode: 'FIT' }),
        img({ scaleMode: 'TILE', scalingFactor: 40 }),
        img({
          scaleMode: 'STRETCH',
          imageTransform: [
            [0.5, 0, 0.25],
            [0, 0.4, 0.1],
          ],
        }),
        img({
          scaleMode: 'STRETCH',
          imageTransform: [
            [0, 1, 0],
            [-1, 0, 1],
          ],
        }),
        img({
          filters: { exposure: 0.5, contrast: -0.25, saturation: 1, temperature: -1, tint: 0.3, highlights: 0.2 },
          rotation: 90,
          gifRef: 'b'.repeat(40),
        }),
      ],
    })
    const res = imported(text)
    expect(res.imageRefs).toEqual([REF])
    const fills = layersOf(res.converted.pages[0]?.frames[0] as never)['1-2']?.props
    expect((fills as { fills: unknown[] }).fills).toMatchObject([
      { type: 'image', assetId: REF, fit: 'fill', opacity: 0.5 },
      { type: 'image', assetId: REF, fit: 'fit' },
      { type: 'image', assetId: REF, fit: 'tile', tileScale: 10 },
      { type: 'image', assetId: REF, fit: 'crop', crop: { x: 0.25, y: 0.1, width: 0.5, height: 0.4 } },
      { type: 'image', assetId: REF, fit: 'fill' },
      { type: 'image', adjust: { exposure: 50, contrast: -25, saturation: 100, temperature: -100, tint: 30 } },
    ])
    expect(res.converted.report.items.map((i) => i.line)).toEqual([
      'tile-scales-clamped',
      'stretched-images-turned',
      'gif-images',
      'image-rotations',
      'image-highlights-shadows',
    ])
  })

  it('computes linear, radial, angular and ovalOf SVD gradient math accurately', () => {
    const h = { start: pt(0.1, 0.2), end: pt(0.9, 0.6), width: pt(0.3, 0.9) }
    const linear = linearPaint(h, stops, () => {})
    for (const p of [pt(0, 0), pt(0.5, 0.5), pt(1, 0.5), pt(1, 1)]) {
      const a = { x: h.end.x - h.start.x, y: h.end.y - h.start.y }
      const u = { x: h.width.x - h.start.x, y: h.width.y - h.start.y }
      const d = { x: p.x - h.start.x, y: p.y - h.start.y }
      const figmaVal = (d.x * u.y - d.y * u.x) / (a.x * u.y - a.y * u.x)
      const t = { x: linear.to.x - linear.from.x, y: linear.to.y - linear.from.y }
      const dazbeeVal = ((p.x - linear.from.x) * t.x + (p.y - linear.from.y) * t.y) / (t.x * t.x + t.y * t.y)
      expect(Math.abs(dazbeeVal - figmaVal)).toBeLessThan(1e-9)
    }

    const lines: string[] = []
    linearPaint({ start: pt(0, 0), end: pt(1, 0), width: pt(0.5, 0) }, stops, (l) => lines.push(l))
    expect(lines).toEqual(['gradient-handles-in-line'])

    const skewed = { start: pt(0.4, 0.5), end: pt(0.9, 0.7), width: pt(0.3, 0.95) }
    const oval = ovalOf(skewed, 400, 200)
    const radialLines: string[] = []
    const rad = radialPaint(skewed, 400, 200, stops, (l) => radialLines.push(l))
    expect(rad?.radius).toBeCloseTo(Math.sqrt(oval.major * oval.minor) / 200, 12)
    expect(radialLines).toEqual(['radial-ovals-round'])
    expect(
      radialPaint({ start: pt(0.5, 0.5), end: pt(0.75, 0.5), width: pt(1, 0.5 + 1e-10) }, 400, 200, stops, () => {}),
    ).toBeNull()

    const three = [
      { offset: 0, color: '#FF0000FF' },
      { offset: 0.25, color: '#00FF00FF' },
      { offset: 1, color: '#0000FFFF' },
    ]
    expect(
      angularPaint({ start: pt(0.5, 0.5), end: pt(0.5, 0.75), width: pt(0.25, 0.5) }, three, () => {}),
    ).toMatchObject({ angle: 90, stops: three })
    expect(
      angularPaint({ start: pt(0.5, 0.5), end: pt(0.75, 0.5), width: pt(0.5, 0.25) }, three, () => {})?.stops,
    ).toEqual([
      { offset: 0, color: '#0000FFFF' },
      { offset: 0.75, color: '#00FF00FF' },
      { offset: 1, color: '#FF0000FF' },
    ])
  })
})

describe('vectors', () => {
  const AT: Matrix = [1, 0, 0, 1, 10, 20]
  const closed = 'M0 0L20 10L40 0Z'
  const ring = 'M0 0L40 0L40 10L0 10ZM10 2L30 2L30 8L10 8Z'
  const strokeOutline = 'M0 -1L20 9L40 -1L40 1L20 11L0 1Z'
  const red = solid('#ff0000')
  const blue = solid('#0000ff')
  const v = (extra: Record<string, unknown>) => vector('1:2', AT, 40, 10, extra, ZERO_FRAME)

  it('converts stroke-only, filled+stroked, same/mixed winding, override regions and invalid vectors', () => {
    const strokeOnly = inFrame([
      v({ fillGeometry: [outline(closed)], strokeGeometry: [outline(strokeOutline)], strokes: [red], strokeWeight: 2 }),
    ])
    expect(layersOf(onlyFrame(strokeOnly))['1-2']?.props).toMatchObject({ shape: { kind: 'path', d: strokeOutline } })
    expect(linesOf(strokeOnly)).toEqual(['vector-strokes-outlined'])

    const both = inFrame([
      v({
        fillGeometry: [outline(closed)],
        strokeGeometry: [outline(strokeOutline)],
        fills: [blue],
        strokes: [red],
        strokeWeight: 2,
      }),
    ])
    const bothNodes = layersOf(onlyFrame(both))
    expect(bothNodes['1-2']?.type).toBe('group')
    const [fillId, strokeId] = childrenOf(bothNodes, '1-2')
    expect(built(both).paints[fillId ?? '']?.fills).toEqual([blue])
    expect(built(both).paints[strokeId ?? '']?.fills).toEqual([red])

    const mixed = inFrame([
      v({
        fillGeometry: [
          outline(ring, 'EVENODD'),
          outline('M20 0L30 0L30 10Z', 'NONZERO', { overrideID: 1 }),
          outline('M0 5L5 5L5 9Z', 'NONZERO', { overrideID: '__proto__' }),
        ],
        fills: [red],
        fillOverrideTable: JSON.parse(
          '{"1":{"fills":[{"type":"SOLID","color":{"r":0,"g":0,"b":1,"a":1}}]},"__proto__":{"fills":[]}}',
        ),
      }),
    ])
    expect(childrenOf(layersOf(onlyFrame(mixed)), '1-2')).toHaveLength(3)
    expect(Object.prototype).not.toHaveProperty('fills')

    const bad = inFrame([
      v({ fills: [red] }),
      vector('1:3', AT, 40, 10, { fillGeometry: [outline('junk'), { path: 7 }, outline('')] }, ZERO_FRAME),
      vector('1:4', AT, 40, 10, { fillGeometry: [outline('M0 0L1e400 0L0 5Z')] }, ZERO_FRAME),
    ])
    expect(onlyFrame(bad).layers).toBeNull()
    expect(countOf(bad, 'shapes-without-outlines')).toBe(3)
  })

  it('converts stars/polygons/arcs with live strokes, mixed-winding boolean children, and flattened text booleans', () => {
    const shape = (type: string, id: string, extra = {}) =>
      node(type, id, box(0, 0, 0, 0), {
        ...placedAt(AT, 40, 10, ZERO_FRAME),
        fillGeometry: [outline(closed)],
        strokes: [red],
        strokeWeight: 2,
        ...extra,
      })
    const shapes = inFrame([
      shape('STAR', '1:2'),
      shape('REGULAR_POLYGON', '1:3'),
      shape('ELLIPSE', '1:4', { arcData: { startingAngle: 0, endingAngle: Math.PI, innerRadius: 0 } }),
    ])
    const { paints } = built(shapes)
    for (const id of ['1-2', '1-3', '1-4']) expect(paints[id]?.strokes?.id).toBe(id.replace('-', ':'))

    const sq = (x: number) => `M${x} 0L${x + 10} 0L${x + 10} 10L${x} 10Z`
    const boolVec = inFrame([
      node('BOOLEAN_OPERATION', '1:2', box(0, 0, 0, 0), {
        ...placedAt(AT, 40, 10, ZERO_FRAME),
        booleanOperation: 'UNION',
        children: [
          vector(
            '1:3',
            AT,
            40,
            10,
            { fillGeometry: [outline(sq(0), 'EVENODD'), outline(sq(5))], fills: [red] },
            ZERO_FRAME,
          ),
        ],
      }),
    ])
    const boolNodes = layersOf(onlyFrame(boolVec))
    const path = ck.Path.MakeFromSVGString((boolNodes['1-3']?.props as { shape: { d: string } }).shape.d)
    expect([...(path?.computeTightBounds() ?? [])]).toEqual([0, 0, 15, 10])
    path?.delete()

    const flatBool = inFrame([
      node('BOOLEAN_OPERATION', '1:2', box(0, 0, 0, 0), {
        ...placedAt(AT, 40, 10, ZERO_FRAME),
        fillGeometry: [outline(closed)],
        fills: [red],
        children: [
          vector('1:3', AT, 40, 10, { fillGeometry: [outline(closed)] }, ZERO_FRAME),
          node('TEXT', '1:4', box(0, 0, 5, 5)),
        ],
      }),
    ])
    expect(Object.keys(layersOf(onlyFrame(flatBool)))).toEqual(['1-2'])
    expect(linesOf(flatBool)).toEqual(['booleans-flattened'])
  })
})
