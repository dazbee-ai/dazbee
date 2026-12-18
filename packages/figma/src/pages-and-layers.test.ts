import { describe, expect, it } from 'vitest'

import type { FigmaReportLine } from '@dazbee/schema'
import { multiply } from '@dazbee/svg'

import { figmaToImport } from './index.ts'
import {
  box,
  figmaFile,
  frame,
  group,
  MIRROR_X,
  node,
  onePage,
  page,
  placedAt,
  rectangle,
  solid,
  type TestNode,
  turned,
} from './test-figma.ts'
import { checkInvariants, childrenOf, ck, countOf, imported, layersOf, linesOf, onlyFrame } from './test-import.ts'

const inFrame = (children: TestNode[], extra = {}) => onePage([frame('1:1', box(0, 0, 400, 300), children, extra)])
const rectWith = (extra: Record<string, unknown>) => inFrame([rectangle('1:2', box(0, 0, 400, 200), extra)])
const propsOf = (text: string) => layersOf(onlyFrame(text))['1-2']?.props as Record<string, unknown>
const itemsOf = (text: string) => imported(text).converted.report.items.map((i) => [i.line, i.count])

describe('pages, links and top-level frames', () => {
  const multiPage = figmaFile([
    page('0:1', 'Ads', [
      frame('1:1', box(0, 0, 400, 300), [rectangle('1:2', box(10, 20, 30, 40))]),
      frame('1:3', box(500, 0, 200, 200)),
    ]),
    page('0:2', 'Posts', [frame('2:1', box(-100, 50, 1080, 1080))]),
  ])

  it('imports whole files, page/frame/layer/section links, reports size, and handles missing/empty targets', () => {
    const { converted, size } = imported(multiPage)
    expect(converted.name).toBe('Spring launch')
    expect(converted.target).toBe('pages')
    expect(
      converted.pages.map((p) => [p.name, p.figmaId, p.frames.map((f) => [f.figmaId, f.x, f.y, f.width, f.height])]),
    ).toEqual([
      [
        'Ads',
        '0:1',
        [
          ['1:1', 0, 0, 400, 300],
          ['1:3', 500, 0, 200, 200],
        ],
      ],
      ['Posts', '0:2', [['2:1', -100, 50, 1080, 1080]]],
    ])
    const f0 = converted.pages[0]?.frames[0]
    expect(f0?.layers?.roots).toEqual(['1-2'])
    expect(f0 && layersOf(f0)['1-2']?.props).toMatchObject({ x: 10, y: 20, width: 30, height: 40 })
    expect(size).toEqual({
      layers: 1,
      frames: 3,
      pages: 2,
      sections: 0,
      connectors: 0,
      bytes: new TextEncoder().encode(JSON.stringify(converted)).length,
    })

    expect(imported(multiPage, '0:2').converted.pages.map((p) => p.figmaId)).toEqual(['0:2'])
    const frameLink = imported(multiPage, '1:3').converted
    expect(frameLink.target).toBe('shown-page')
    expect(frameLink.pages.flatMap((p) => p.frames.map((f) => f.figmaId))).toEqual(['1:3'])

    const alone = imported(multiPage, '1:2').converted
    expect(alone.pages[0]?.frames[0]).toMatchObject({ figmaId: '1:2', width: 50, height: 50 })
    expect(alone.report.items).toContainEqual({
      line: 'linked-layer-alone',
      kind: 'changed',
      count: 1,
      nodes: [{ id: '1:2', name: 'Rect 1:2' }],
    })

    const section = onePage([
      node('SECTION', '5:1', box(0, 0, 900, 900), { name: 'Launch', children: [frame('5:2', box(10, 10, 300, 300))] }),
    ])
    expect(imported(section, '5:1').converted.pages.map((p) => [p.name, p.frames.map((f) => f.figmaId)])).toEqual([
      ['Launch', ['5:2']],
    ])

    expect(figmaToImport(ck, multiPage, { nodeId: '9:9' })).toEqual({ error: 'node-missing' })
    const withEmpty = figmaFile([page('0:1', 'Empty', []), page('0:2', 'Ads', [frame('1:1', box(0, 0, 100, 100))])])
    expect(imported(withEmpty).converted.pages.map((p) => p.name)).toEqual(['Ads'])
    expect(linesOf(withEmpty)).toContain('empty-pages')
    expect(figmaToImport(ck, figmaFile([page('0:1', 'Empty', [])]))).toEqual({ error: 'nothing-to-import' })
  })

  it('rounds, resizes, wraps styled frames, preserves plain frames/fills, and transforms turned frame gradients', () => {
    const rounded = onePage([frame('1:1', box(0.4, 0, 400.4, 299.6))])
    expect(onlyFrame(rounded)).toMatchObject({ x: 0.4, width: 400, height: 300 })
    expect(linesOf(rounded)).toEqual(['frames-rounded'])

    for (const [w, h, fw, fh] of [
      [24, 24, 50, 50],
      [1440, 9000, 1440, 8000],
      [2000, 100, 2000, 167],
    ] as const) {
      const text = onePage([frame('1:1', box(0, 0, w, h), [rectangle('1:2', box(5, 5, 10, 10))])])
      const f = onlyFrame(text)
      expect([f.width, f.height]).toEqual([fw, fh])
      const [root] = f.layers?.roots ?? []
      expect(layersOf(f)[root ?? '']).toMatchObject({ type: 'box', props: { x: 0, y: 0, width: w, height: h } })
      expect(linesOf(text)).toContain('frames-resized')
    }

    const paint = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }]
    for (const extra of [
      { strokes: paint, strokeWeight: 2 },
      { cornerRadius: 12 },
      { effects: [{ type: 'DROP_SHADOW', visible: true }] },
      { opacity: 0.5 },
      { blendMode: 'MULTIPLY' },
      { layoutMode: 'HORIZONTAL' },
    ]) {
      const f = onlyFrame(onePage([frame('1:1', box(0, 0, 400, 300), [rectangle('1:2', box(0, 0, 10, 10))], extra)]))
      const [root] = f.layers?.roots ?? []
      expect(layersOf(f)[root ?? '']).toMatchObject({
        type: 'box',
        props: { constraints: { horizontal: 'leftRight', vertical: 'topBottom' } },
      })
      expect(f.figmaIds[root ?? '']).toBeUndefined()
    }

    const plain = onlyFrame(
      onePage([
        frame('1:1', box(0, 0, 400, 300), [rectangle('1:2', box(0, 0, 10, 10))], {
          fills: [solid('#ffffff')],
          strokes: [],
          effects: [],
          opacity: 1,
          blendMode: 'PASS_THROUGH',
          layoutMode: 'NONE',
        }),
      ]),
    )
    expect(plain.layers?.roots).toEqual(['1-2'])
    expect(plain.fills).toEqual([{ type: 'solid', color: '#FFFFFFFF' }])

    const linear = {
      type: 'GRADIENT_LINEAR',
      gradientHandlePositions: [
        { x: 0, y: 0.5 },
        { x: 1, y: 0.5 },
        { x: 0, y: 1 },
      ],
      gradientStops: [
        { position: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
        { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
      ],
    }
    const turnedFrame = onlyFrame(
      onePage([frame('1:1', box(0, 0, 0, 0), [], { ...placedAt(turned(90, 50, 0), 100, 50), fills: [linear] })]),
    )
    const [p] = turnedFrame.fills as { from: { x: number; y: number }; to: { x: number; y: number } }[]
    expect([p?.from.x, p?.from.y, p?.to.x, p?.to.y].map((v) => Math.round((v ?? NaN) * 1e9) / 1e9)).toEqual([
      0.5, 0, 0.5, 1,
    ])
  })

  it('handles hidden/locked/unclipped/turned frames, names, components, sections, and loose layers', () => {
    expect(onlyFrame(onePage([frame('1:1', box(0, 0, 100, 100), [], { name: '   ' })])).name).toBe('Frame')
    expect(onlyFrame(onePage([frame('1:1', box(0, 0, 100, 100), [], { name: 'x'.repeat(130) })])).name).toHaveLength(
      120,
    )

    const flags = onePage([
      frame('1:1', box(0, 0, 100, 100), [], { visible: false }),
      frame('1:2', box(0, 0, 100, 100), [], { locked: true }),
      frame('1:3', box(0, 0, 100, 100), [], { clipsContent: false }),
    ])
    expect(imported(flags).converted.pages[0]?.frames.map((f) => f.figmaId)).toEqual(['1:2', '1:3'])
    expect(linesOf(flags)).toEqual(['hidden-frames', 'locked-frames', 'frames-unclipped'])

    const at = turned(90, 300, 100)
    const kid = multiply(at, turned(0, 10, 20))
    const rotated = onePage([
      frame(
        '1:1',
        box(0, 0, 0, 0),
        [rectangle('1:2', box(0, 0, 0, 0), placedAt(kid, 30, 10, at))],
        placedAt(at, 200, 100),
      ),
      frame('1:3', box(0, 0, 0, 0), [], placedAt(multiply(turned(0, 500, 100), MIRROR_X), 100, 100)),
    ])
    const [first] = imported(rotated).converted.pages[0]?.frames ?? []
    expect(first).toMatchObject({ x: 200, y: 100, width: 100, height: 200 })
    expect(first && layersOf(first)['1-2']?.props.x).toBeCloseTo(60)
    expect(first && layersOf(first)['1-2']?.props.rotation).toBeCloseTo(90)
    expect(countOf(rotated, 'frames-turned')).toBe(2)

    const components = onePage([
      node('COMPONENT', '1:1', box(0, 0, 100, 100)),
      node('COMPONENT_SET', '1:2', box(0, 0, 100, 100), { children: [node('COMPONENT', '1:3', box(0, 0, 50, 50))] }),
      node('INSTANCE', '1:4', box(0, 0, 100, 100)),
    ])
    expect(countOf(components, 'components-and-instances')).toBe(4)

    const sections = onePage([
      node('SECTION', '5:1', box(0, 0, 900, 900), {
        children: [
          frame('5:2', box(10, 10, 300, 300)),
          node('SECTION', '5:3', box(0, 0, 1, 1), { children: [frame('5:4', box(400, 10, 300, 300))] }),
        ],
      }),
    ])
    expect(imported(sections).converted.pages[0]?.frames.map((f) => [f.figmaId, f.x])).toEqual([
      ['5:2', 10],
      ['5:4', 400],
    ])
    expect(countOf(sections, 'sections')).toBe(2)

    const loose = onePage([
      frame('1:1', box(0, 0, 100, 100)),
      node('TEXT', '1:2', box(-5000, 0, 10, 10)),
      rectangle('1:3', box(200, 300, 80, 60)),
      rectangle('1:4', box(250, 320, 100, 100.5)),
    ])
    const looseFrames = imported(loose).converted.pages[0]?.frames ?? []
    expect(looseFrames.map((f) => [f.name, f.x, f.y, f.width, f.height])).toEqual([
      ['Frame 1:1', 0, 0, 100, 100],
      ['Outside frames', 200, 300, 150, 121],
    ])
    expect(countOf(loose, 'outside-frames')).toBe(2)
  })
})

describe('layers, keys, masks, settings and effects', () => {
  it('converts nested frames/groups/order, shapes (rect, ellipse, line, boolean), unsupported/unreadable nodes and long names', () => {
    const f = onlyFrame(
      inFrame([
        frame('1:2', box(10, 10, 100, 100), [rectangle('1:3', box(20, 20, 10, 10))], {
          clipsContent: false,
          cornerRadius: 8,
        }),
        node('INSTANCE', '1:4', box(0, 0, 50, 50)),
        group('1:5', [rectangle('1:6', box(10, 20, 30, 30)), rectangle('1:7', box(100, 5, 10, 10))]),
        rectangle('1:8', box(0, 0, 10, 10), { rectangleCornerRadii: [1, 2, 3, 4], name: 'n'.repeat(250) }),
        rectangle('1:9', box(0, 0, 10, 10), { rectangleCornerRadii: [2, 2, 2, 2] }),
        node('ELLIPSE', '1:10', box(0, 0, 10, 10)),
        node('ELLIPSE', '1:11', box(0, 0, 10, 10), {
          arcData: { startingAngle: 0, endingAngle: Math.PI, innerRadius: 0 },
        }),
        node('LINE', '1:12', box(10, 50, 100, 0), { strokeCap: 'LINE_ARROW' }),
        node('LINE', '1:13', box(0, 0, 100, 0), { strokeCap: 'DIAMOND_FILLED' }),
        node('BOOLEAN_OPERATION', '1:14', box(0, 0, 0, 0), {
          booleanOperation: 'SUBTRACT',
          children: [rectangle('1:15', box(0, 0, 20, 20)), node('ELLIPSE', '1:16', box(5, 5, 10, 10))],
        }),
      ]),
    )
    const nodes = layersOf(f)
    expect(nodes['1-2']).toMatchObject({ type: 'box', props: { clip: false, cornerRadius: 8 } })
    expect(nodes['1-4']).toMatchObject({ type: 'box', props: { clip: true } })
    expect(nodes['1-5']).toMatchObject({ type: 'group', props: { x: 10, y: 5, width: 100, height: 45 } })
    expect(nodes['1-8']?.name).toHaveLength(200)
    expect(nodes['1-8']?.props).toMatchObject({ shape: { kind: 'rect', corners: [1, 2, 3, 4] } })
    expect(nodes['1-9']?.props).toMatchObject({ shape: { kind: 'rect', cornerRadius: 2 } })
    expect(nodes['1-10']?.props).toMatchObject({ shape: { kind: 'ellipse' } })
    expect(nodes['1-11']).toBeUndefined()
    expect(nodes['1-12']?.props).toMatchObject({ shape: { kind: 'line', start: 'arrow', end: 'arrow' } })
    expect(nodes['1-13']?.props).toMatchObject({ shape: { kind: 'line', start: 'none', end: 'none' } })
    expect(nodes['1-14']).toMatchObject({ type: 'boolean', props: { op: 'subtract', width: 20, height: 20 } })

    const unsupported: [string, FigmaReportLine][] = [
      ['SLICE', 'slices'],
      ['TABLE', 'tables'],
      ['TEXT_PATH', 'text-on-paths'],
      ['TRANSFORM_GROUP', 'transform-groups'],
      ['STICKY', 'figjam-items'],
      ['CONNECTOR', 'figjam-items'],
      ['HOLOGRAM', 'unknown-layers'],
      ['TEXT', 'texts'],
    ]
    const skippedText = inFrame([
      ...unsupported.map(([type], i) => node(type, `1:${i + 2}`, box(0, 0, 5, 5))),
      { id: '1:99', type: 'RECTANGLE' } as TestNode,
      node('BOOLEAN_OPERATION', '1:100', box(0, 0, 20, 20), {
        children: [rectangle('1:101', box(0, 0, 20, 20)), node('TEXT', '1:102', box(0, 0, 5, 5))],
      }),
    ])
    expect(onlyFrame(skippedText).layers).toBeNull()
    expect(linesOf(skippedText)).toEqual([
      ...new Set(unsupported.map(([, line]) => line)),
      'unreadable-layers',
      'shapes-without-outlines',
    ])
  })

  it('normalizes layer keys and nests multiple masks unless auto-layout', () => {
    const ids = ['I12:34;56:78', 'root', '1:2', '1:2', 'a b', '__proto__', 'x'.repeat(70), 'n1']
    const keyed = onlyFrame(inFrame(ids.map((id) => rectangle(id, box(0, 0, 1, 1)))))
    expect(keyed.layers?.roots).toEqual(['I12-34_56-78', 'n2', '1-2', 'n3', 'n4', 'n5', 'n6', 'n1'])
    expect(Object.values(keyed.figmaIds)).toEqual(ids)

    const mask = (id: string, extra = {}) => rectangle(id, box(0, 0, 50, 50), { isMask: true, ...extra })
    const r = (id: string) => rectangle(id, box(0, 0, 10, 10))
    const nestedMasks = layersOf(
      onlyFrame(
        inFrame([group('1:2', [r('1:3'), mask('1:4', { maskType: 'LUMINANCE' }), r('1:5'), mask('1:6'), r('1:7')])]),
      ),
    )
    const top = childrenOf(nestedMasks, '1-2')
    expect(top.slice(0, 3)).toEqual(['1-3', '1-4', '1-5'])
    expect(nestedMasks['1-4']?.props.mask).toBe('luminance')
    expect(childrenOf(nestedMasks, top[3] ?? '')).toEqual(['1-6', '1-7'])

    const autoLayout = inFrame([
      frame('1:2', box(0, 0, 100, 100), [mask('1:3'), r('1:4'), mask('1:5'), r('1:6')], { layoutMode: 'VERTICAL' }),
    ])
    expect(childrenOf(layersOf(onlyFrame(autoLayout)), '1-2')).toEqual(['1-3', '1-4', '1-5', '1-6'])
    expect(linesOf(autoLayout)).toEqual(['masks-separate'])
  })

  it('maps visibility, opacity, locks, blend modes, vector mask warnings, and constraints', () => {
    const rect = (id: string, extra: Record<string, unknown> = {}) => rectangle(id, box(0, 0, 40, 40), extra)
    const text = inFrame([
      rect('1:2', {
        visible: false,
        opacity: 0.4,
        locked: true,
        blendMode: 'MULTIPLY',
        constraints: { horizontal: 'RIGHT', vertical: 'BOTTOM' },
      }),
      rect('1:3', { blendMode: 'PASS_THROUGH', constraints: { horizontal: 'LEFT', vertical: 'TOP' } }),
      group('1:4', [rect('1:5', { constraints: { horizontal: 'RIGHT', vertical: 'BOTTOM' } })], {
        blendMode: 'PASS_THROUGH',
      }),
      rect('1:6', { blendMode: 'LINEAR_BURN' }),
      rect('1:7', { blendMode: 'LINEAR_DODGE' }),
    ])
    const nodes = layersOf(onlyFrame(text))
    expect(nodes['1-2']).toMatchObject({
      props: {
        visible: false,
        opacity: 0.4,
        blendMode: 'multiply',
        constraints: { horizontal: 'right', vertical: 'bottom' },
      },
      lock: { move: true, resize: true, content: true, style: true, delete: true },
    })
    expect(nodes['1-3']?.props.blendMode).toBe('normal')
    expect(nodes['1-3']?.props.constraints).toBeUndefined()
    expect(nodes['1-4']?.props.blendMode).toBe('pass-through')
    expect(nodes['1-5']?.props.constraints).toBeUndefined()
    expect([nodes['1-6']?.props.blendMode, nodes['1-7']?.props.blendMode]).toEqual(['normal', 'normal'])
    expect(itemsOf(text)).toEqual([['linear-blend-modes', 2]])

    const softMask = inFrame([
      rect('1:2', { isMask: true, maskType: 'VECTOR', fills: [{ ...solid('#ffffff'), opacity: 0.5 }] }),
      rect('1:3'),
    ])
    expect(layersOf(onlyFrame(softMask))['1-2']?.props.mask).toBe('alpha')
    expect(linesOf(softMask)).toContain('vector-masks')
  })

  it('converts shadows and blurs, handles negative spreads/progressive blurs/blend modes, and reports unsupported effects', () => {
    const BLACK = { r: 0, g: 0, b: 0, a: 0.25 }
    const shadow = (type: string, extra: Record<string, unknown> = {}) => ({
      type,
      color: BLACK,
      offset: { x: 2, y: 4 },
      radius: 8,
      spread: 1,
      visible: true,
      blendMode: 'NORMAL',
      ...extra,
    })
    const valid = rectWith({
      effects: [
        shadow('DROP_SHADOW', { showShadowBehindNode: true }),
        shadow('DROP_SHADOW', { showShadowBehindNode: false, blendMode: 'MULTIPLY' }),
        shadow('INNER_SHADOW', { spread: -3 }),
        { type: 'LAYER_BLUR', radius: 6, visible: true },
        { type: 'BACKGROUND_BLUR', radius: 10, visible: true, blurType: 'PROGRESSIVE', startRadius: 0 },
      ],
    })
    expect(propsOf(valid).effects).toEqual([
      { type: 'dropShadow', x: 2, y: 4, blur: 8, spread: 1, color: '#00000040', showBehind: true },
      { type: 'dropShadow', x: 2, y: 4, blur: 8, spread: 1, color: '#00000040' },
      { type: 'innerShadow', x: 2, y: 4, blur: 8, spread: 0, color: '#00000040' },
      { type: 'layerBlur', radius: 6 },
      { type: 'backgroundBlur', radius: 10 },
    ])
    expect(itemsOf(valid)).toEqual([
      ['effect-blend-modes', 1],
      ['inner-shadow-spreads', 1],
      ['progressive-blurs', 1],
    ])

    const invalid = rectWith({
      effects: [
        { type: 'NOISE', visible: true },
        { type: 'TEXTURE', visible: true },
        { type: 'GLASS', visible: true },
        { type: 'DROP_SHADOW', radius: 2 },
        'junk',
        shadow('DROP_SHADOW', { visible: false }),
      ],
    })
    expect(propsOf(invalid).effects).toEqual([])
    expect(itemsOf(invalid)).toEqual([
      ['noise-effects', 1],
      ['texture-effects', 1],
      ['unknown-effects', 1],
      ['unreadable-effects', 2],
      ['hidden-effects', 1],
    ])
  })

  it('survives hostile junk fields, Object.prototype pollution, invalid files and 250-deep nesting without throwing', () => {
    expect(figmaToImport(ck, '{')).toEqual({ error: 'not-json' })
    expect(figmaToImport(ck, figmaFile([], { editorType: 'slides' }))).toEqual({ error: 'not-design-file' })

    let deep: TestNode = rectangle('9:0', box(0, 0, 1, 1))
    for (let i = 1; i < 250; i++) deep = group(`9:${i}`, [deep])
    expect(Object.keys(layersOf(onlyFrame(inFrame([deep]))))).toHaveLength(250)

    const protoIds = onlyFrame(
      inFrame([rectangle('constructor', box(0, 0, 1, 1)), rectangle('__proto__', box(0, 0, 1, 1))]),
    )
    expect(Object.values(protoIds.figmaIds)).toEqual(['constructor', '__proto__'])
    expect(({} as Record<string, unknown>).name).toBeUndefined()

    for (const value of ['constructor', '__proto__', 'hasOwnProperty']) {
      const fields = {
        booleanOperation: value,
        strokeCap: value,
        maskType: value,
        layoutMode: value,
        blendMode: value,
        constraints: { horizontal: value, vertical: value },
        fills: [{ type: value }, { type: 'IMAGE', imageRef: value, scaleMode: value, filters: { [value]: 1 } }],
        effects: [{ type: value }, { type: 'DROP_SHADOW', color: { r: 0, g: 0, b: 0 }, blendMode: value }],
      }
      const text = inFrame(
        [
          node('BOOLEAN_OPERATION', '1:2', box(0, 0, 9, 9), {
            ...fields,
            children: [rectangle('1:3', box(0, 0, 9, 9))],
          }),
          rectangle('1:4', box(0, 0, 9, 9), { ...fields, isMask: true }),
        ],
        fields,
      )
      const res = figmaToImport(ck, text)
      if ('error' in res) throw new Error(res.error)
      checkInvariants(text, res.converted)
      expect(res.imageRefs).toEqual(value === '__proto__' ? [] : [value])
    }

    const junkValues = [
      null,
      -1,
      'x',
      [],
      { x: 'y' },
      Number.MAX_VALUE,
      [
        [1, 0, 1e300],
        [0, Number.MAX_VALUE, 0],
      ],
      [{ path: 'M1e308 0L-1e308 9Z' }, 'x'],
      [
        { type: 'GRADIENT_RADIAL', gradientHandlePositions: 'x', gradientStops: [{ position: 'a' }] },
        { type: 'IMAGE', imageRef: 'abc', scaleMode: 'TILE', scalingFactor: -1e308, filters: { tint: 'x' } },
        { type: 'DROP_SHADOW', color: 'red', offset: 4, radius: -1e308, spread: 'x' },
      ],
    ]
    const allFields = (
      'absoluteBoundingBox children name visible locked clipsContent cornerRadius rectangleCornerRadii arcData ' +
      'strokeCap isMask maskType booleanOperation layoutMode strokes effects opacity blendMode strokeWeight ' +
      'relativeTransform size rotation fillGeometry strokeGeometry fillOverrideTable fills constraints ' +
      'individualStrokeWeights strokeAlign strokeDashes strokeJoin strokeMiterAngle cornerSmoothing'
    ).split(' ')
    const types = ['FRAME', 'GROUP', 'RECTANGLE', 'ELLIPSE', 'LINE', 'BOOLEAN_OPERATION', 'VECTOR', 'STAR', '']
    for (const [j, value] of junkValues.entries()) {
      const poisoned = Object.fromEntries(allFields.map((f) => [f, value]))
      const children = types.map((type, i) => ({
        ...node(type, `1:${i + 2}`, box(0, 0, 10, 10)),
        ...poisoned,
        ...(j % 2 === 0 ? { children: [rectangle(`2:${i}`, box(0, 0, 1, 1))] } : {}),
      }))
      const text = onePage([frame('1:1', box(0, 0, 400, 300), children as TestNode[])])
      const res = figmaToImport(ck, text)
      if (!('error' in res)) checkInvariants(text, res.converted)
    }
  })
})
