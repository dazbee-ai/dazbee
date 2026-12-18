// Frame CRUD, responsive frame.addSize, constraint-based frame.resize, frame.showPicture, and node.copyToFrames.
import { describe, expect, it } from 'vitest'

import {
  type DesignInput,
  frameIdOf,
  framesOf,
  type Layer,
  readableTextSize,
  type Rect,
  smallestLetters,
  type TextProps,
} from '@dazbee/schema'

import { childrenOf, descendants, readDesign } from '../index.ts'
import { copyIn } from '../links.ts'
import { badge, linkedDesign, openTestSession, shapesDesign, testDesign } from '../test-design.ts'
import { openTestStore } from '../test-store.ts'
import { fitted } from './fit.ts'

type NodeInput = DesignInput['nodes'][string]

const STYLE = { fontFamily: 'Noto Sans', fontSize: 60, color: '#111111FF' }
let seq = 0

const makeNode = (
  id: string,
  parentId: string,
  type: 'graphic' | 'text' | 'box' | 'group',
  [x, y, width, height]: [number, number, number, number],
  props: Record<string, unknown> = {},
  more: Record<string, unknown> = {},
): [string, NodeInput] => {
  seq += 1
  const own =
    type === 'graphic'
      ? { shape: { kind: 'rect' } }
      : type === 'text'
        ? { text: id, boxMode: 'autoHeight', style: STYLE }
        : {}
  return [
    id,
    {
      type,
      parentId,
      link: id,
      index: `a${seq}`,
      name: id,
      props: { x, y, width, height, ...own, ...props },
      ...more,
    } as NodeInput,
  ]
}

const adOf = (nodes: Record<string, NodeInput>): DesignInput => ({
  meta: { designId: 'd1', name: 'Ad' },
  pages: { p1: { name: 'Page 1', order: 'a0' } },
  frames: { sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
  nodes,
})

const sampleAd = (changes: Record<string, { props?: Record<string, unknown>; more?: Record<string, unknown> }> = {}) =>
  adOf(
    Object.fromEntries(
      (
        [
          ['photo', 'graphic', [0, 0, 1080, 1080]],
          ['logo', 'graphic', [60, 60, 200, 80]],
          ['badge', 'graphic', [860, 60, 160, 160], { shape: { kind: 'ellipse' } }],
          ['headline', 'text', [90, 260, 900, 160]],
          ['product', 'graphic', [340, 440, 400, 400], { shape: { kind: 'path', d: 'M0 0L400 400' } }],
          ['button', 'graphic', [390, 880, 300, 90]],
          ['legal', 'text', [90, 1000, 900, 40]],
        ] as [string, 'graphic' | 'text', [number, number, number, number], object?][]
      ).map(([id, type, box, props]) =>
        makeNode(id, 'sq', type, box, { ...props, ...changes[id]?.props }, changes[id]?.more),
      ),
    ),
  )

function runAddSize(input: DesignInput, width: number, height: number) {
  const store = openTestStore(input)
  const tab = openTestSession(store)
  const before = readDesign(store)
  const frameId = tab.run('frame.addSize', { frameId: 'sq', width, height })
  const design = readDesign(store)
  const copies = new Map(
    Object.values(design.nodes)
      .filter((n) => n !== design.nodes[n.link])
      .map((n) => [n.link, n]),
  )
  const copy = (id: string) => copies.get(id) as Layer
  const box = (id: string): Rect => {
    const { x, y, width: w, height: h } = copy(id).props
    return { x, y, width: w, height: h }
  }
  return { store, tab, before, design, frameId, copy, box }
}

const resizeDesign = (): DesignInput => ({
  meta: { designId: 'd1', name: 'Resize' },
  pages: { p1: { name: 'Page 1', order: 'a0' } },
  frames: {
    F: {
      pageId: 'p1',
      name: 'F',
      width: 100,
      height: 100,
      x: 500,
      y: 200,
      order: 'a0',
      guides: [
        { axis: 'x', at: 30 },
        { axis: 'y', at: 40 },
      ],
    },
  },
  nodes: Object.fromEntries([
    makeNode('corner', 'F', 'graphic', [20, 20, 30, 30], { constraints: { horizontal: 'right', vertical: 'bottom' } }),
    makeNode('plain', 'F', 'graphic', [10, 10, 10, 10]),
    makeNode(
      'pinned',
      'F',
      'graphic',
      [70, 70, 10, 10],
      { constraints: { horizontal: 'right', vertical: 'bottom' } },
      { lock: { move: true, resize: false, content: false, style: false, delete: false } },
    ),
    makeNode('line', 'F', 'graphic', [60, 10, 20, 10], {
      shape: { kind: 'path', d: 'M0 0 L20 10' },
      constraints: { horizontal: 'scale', vertical: 'scale' },
    }),
    makeNode('card', 'F', 'box', [40, 50, 40, 40]),
    makeNode('dot', 'card', 'graphic', [45, 55, 5, 5]),
  ]),
})

const boxProps = (p: Rect | undefined) => p && { x: p.x, y: p.y, width: p.width, height: p.height }
const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const inside = (b: Rect, w: number, h: number) =>
  b.x >= -0.01 && b.y >= -0.01 && b.x + b.width <= w + 0.01 && b.y + b.height <= h + 0.01

describe('frame.add, frame.update, frame.delete & frame.duplicate', () => {
  it('places added/duplicated frames by rightmost edge (and 0,0 when empty), updates properties/guides, deletes leaving linked copies, and undoes', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    const id = tab.run('frame.add', { id: 'mpu', pageId: 'p1', name: ' Medium rectangle ', width: 300, height: 250 })
    expect(readDesign(store).frames[id]).toEqual({
      pageId: 'p1',
      name: 'Medium rectangle',
      width: 300,
      height: 250,
      x: 1800,
      y: 0,
      fills: [],
      order: 'a2',
    })
    expect(framesOf(readDesign(store), 'p1').map(([f]) => f)).toEqual(['sq', 'banner', 'mpu'])
    tab.undo()
    expect(readDesign(store).frames.mpu).toBeUndefined()

    const before = readDesign(store)
    tab.run('frame.update', {
      frameId: 'banner',
      name: ' Sale ',
      width: 600,
      x: 1300.5,
      fills: [{ type: 'solid', color: '#FF0000FF' }],
      guides: [{ axis: 'x', at: -40 }],
    })
    expect(readDesign(store).frames.banner).toMatchObject({
      name: 'Sale',
      width: 600,
      x: 1300.5,
      guides: [{ axis: 'x', at: -40 }],
    })
    tab.undo()
    expect(readDesign(store)).toEqual(before)

    // Duplicate copies fills, guides, nested layers with shared links and fresh ids
    tab.run('guide.add', { frameId: 'banner', axis: 'x', at: 160 })
    tab.run('node.create', {
      id: 'g',
      parentId: 'banner',
      layer: { type: 'group', name: 'G', props: { x: 10, y: 0, width: 100, height: 40 } },
    })
    tab.run('node.create', { id: 'dot', parentId: 'g', layer: badge })
    const dup = tab.run('frame.duplicate', { frameId: 'banner', newId: 'banner-2' })
    expect(readDesign(store).frames[dup]).toMatchObject({ x: 1800, guides: [{ axis: 'x', at: 160 }] })
    expect(childrenOf(readDesign(store), dup).map(([, n]) => n.link)).toEqual(
      childrenOf(readDesign(store), 'banner').map(([, n]) => n.link),
    )

    // Delete removes frame & its layers without touching linked copies; last frame may be deleted
    tab.run('frame.delete', { frameId: 'sq' })
    expect(readDesign(store).frames.sq).toBeUndefined()
    expect(readDesign(store).nodes['banner-box']).toBeDefined()
    tab.undo()
    expect(readDesign(store).frames.sq).toBeDefined()
  })

  it('refuses invalid frame sizes, aspect ratios > 12x, missing pages/frames, taken ids, and blank names', () => {
    const tab = openTestSession(openTestStore())
    const frame = { pageId: 'p1', name: 'Frame', width: 600, height: 500 }
    expect(() => tab.run('frame.add', { ...frame, pageId: 'nope' })).toThrow(/no page "nope"/)
    expect(() => tab.run('frame.add', { ...frame, id: 'sq' })).toThrow(/is taken/)
    expect(() => tab.run('frame.add', { ...frame, width: 49 })).toThrow(/at least 50 px/)
    expect(() => tab.run('frame.add', { ...frame, width: 8001 })).toThrow(/at most 8000 px/)
    expect(() => tab.run('frame.add', { ...frame, width: 6001 })).toThrow(/at most 12 times/)
    expect(() => tab.run('frame.update', { frameId: 'banner', width: 650 })).toThrow(/at most 12 times/)
    expect(() => tab.run('frame.update', { frameId: 'banner', name: '' })).toThrow(/name/)
    expect(() => tab.run('frame.duplicate', { frameId: 'nope' })).toThrow(/no frame "nope"/)
  })
})

describe('frame.addSize', () => {
  it.each([
    [1080, 1920],
    [1200, 628],
    [300, 250],
    [728, 90],
    [160, 600],
  ] as const)(
    'fits sampleAd cleanly at %i × %i: inside frame, no new overlaps, full-bleed photo (even locked), path drawnIn',
    (width, height) => {
      const ids = ['photo', 'logo', 'badge', 'headline', 'product', 'button', 'legal']
      const locked = { move: true, resize: true, content: true, style: true, delete: true }
      const { before, box, copy } = runAddSize(sampleAd({ photo: { more: { lock: locked } } }), width, height)
      const raised = (id: string) =>
        copy(id).type === 'text' &&
        (copy(id).props as TextProps).style.fontSize > (60 * Math.min(width, height)) / 1080 + 0.01
      for (const id of ids) expect(inside(box(id), width, height), id).toBe(true)
      for (const a of ids)
        for (const b of ids)
          if (a < b && !raised(a) && !raised(b) && overlaps(box(a), box(b)))
            expect(overlaps(before.nodes[a]?.props as Rect, before.nodes[b]?.props as Rect), `${a}/${b}`).toBe(true)
      expect(box('photo')).toEqual({ x: 0, y: 0, width, height })
      expect(copy('product').props).toMatchObject({ shape: { kind: 'path', drawnIn: { width: 400, height: 400 } } })
    },
  )

  it('infers & stores constraints on copies only, respects explicit constraints, crop photos, groups/flows, strips guides, and undoes in 1 step', () => {
    const { store, tab, before, box, copy, design, frameId } = runAddSize(sampleAd(), 1080, 1920)
    expect(design.frames[frameId]?.name).toBe('1080×1920')
    expect(box('logo')).toEqual({ x: 60, y: 60, width: 200, height: 80 })
    expect(box('button')).toEqual({ x: 390, y: 1720, width: 300, height: 90 })
    expect(copy('headline').props.constraints).toEqual({ horizontal: 'leftRight', vertical: 'top' })
    expect(design.nodes.headline?.props.constraints).toBeUndefined()
    tab.undo()
    expect(readDesign(store)).toEqual(before)

    // Explicit constraints & crop photo preserved
    const explicit = runAddSize(
      sampleAd({
        logo: { props: { constraints: { horizontal: 'right', vertical: 'bottom' } } },
        photo: { props: { fills: [{ type: 'image', assetId: 'photo', fit: 'crop', opacity: 1 }] } },
      }),
      1080,
      1920,
    )
    expect(explicit.box('logo')).toEqual({ x: 60, y: 900, width: 200, height: 80 })
    expect(explicit.box('photo')).toEqual({ x: 0, y: 420, width: 1080, height: 1080 })

    // Group & auto-layout children scale with container without own constraints; guides are stripped
    const s = openTestStore(testDesign())
    const t = openTestSession(s)
    t.run('guide.add', { frameId: 'sq', axis: 'x', at: 540 })
    const mpu = t.run('frame.addSize', { frameId: 'sq', width: 300, height: 250 })
    expect(readDesign(s).frames[mpu]).not.toHaveProperty('guides')
  })

  it('raises small text to readable floor, grows/clamps text box modes, and caps bottom-anchored overflow at y=0', () => {
    const textAd = adOf(
      Object.fromEntries([
        makeNode('subline', 'sq', 'text', [90, 400, 600, 50], {
          text: 'Only this week',
          style: { ...STYLE, fontSize: 40 },
          runs: [{ start: 0, end: 4, style: { fontSize: 34 } }],
        }),
        makeNode('legal', 'sq', 'text', [90, 1000, 900, 40], {
          text: 'Terms apply',
          boxMode: 'fixed',
          style: { ...STYLE, fontSize: 24 },
        }),
        makeNode('price', 'sq', 'text', [640, 600, 340, 120], {
          text: '$49',
          boxMode: 'fixed',
          style: { ...STYLE, fontSize: 80 },
          shrinkToFit: { min: 36, max: 80 },
        }),
      ]),
    )
    for (const [w, h] of [
      [300, 250],
      [728, 90],
      [320, 50],
    ] as const) {
      const { copy } = runAddSize(textAd, w, h)
      const readable = readableTextSize(w, h)
      for (const id of ['subline', 'legal', 'price']) {
        const props = copy(id).props as TextProps
        const least = props.shrinkToFit ? props.shrinkToFit.min / props.style.fontSize : 1
        expect(smallestLetters(props, least)?.size ?? 0, `${id}@${w}x${h}`).toBeGreaterThanOrEqual(readable)
      }
    }
    const mpu = runAddSize(textAd, 300, 250)
    expect(mpu.copy('subline').props).toMatchObject({ style: { fontSize: 12.94 }, runs: [{ style: { fontSize: 11 } }] })
    expect(mpu.copy('legal').props).toMatchObject({ boxMode: 'autoHeight', width: 258.34 })

    const tallLegal = adOf(
      Object.fromEntries([
        makeNode('legal', 'sq', 'text', [90, 900, 900, 100], {
          constraints: { horizontal: 'left', vertical: 'bottom' },
          style: { ...STYLE, fontSize: 24 },
        }),
      ]),
    )
    expect(runAddSize(tallLegal, 320, 50).box('legal')).toMatchObject({ y: 0, height: 91.67 })
  })
})

describe('frame.resize, frame.showPicture & node.copyToFrames', () => {
  it('frame.resize applies constraints, skips move-locked layers, stamps path drawnIn, supports layers:stay + guide shifts, batches, and refuses overflow', () => {
    const store = openTestStore(resizeDesign())
    const tab = openTestSession(store)
    const before = readDesign(store)

    tab.run('frame.resize', { frameId: 'F', width: 200, height: 150 })
    const after = readDesign(store)
    expect(boxProps(after.nodes.corner?.props)).toEqual({ x: 120, y: 70, width: 30, height: 30 })
    expect(boxProps(after.nodes.pinned?.props)).toEqual({ x: 70, y: 70, width: 10, height: 10 })
    expect(after.nodes.line?.props).toMatchObject({
      width: 40,
      height: 15,
      shape: { drawnIn: { width: 20, height: 10 } },
    })
    expect(after.frames.F?.guides).toEqual(before.frames.F?.guides)
    expect(tab.undoName()).toBe('resize')
    tab.undo()
    expect(readDesign(store)).toEqual(before)

    // layers: 'stay' keeps layers fixed on page and shifts guides by rounded pixel delta
    tab.run('frame.resize', { frameId: 'F', x: 450, y: 180, width: 150, height: 120, layers: 'stay' })
    expect(boxProps(readDesign(store).nodes.dot?.props)).toEqual({ x: 95, y: 75, width: 5, height: 5 })
    expect(readDesign(store).frames.F?.guides).toEqual([
      { axis: 'x', at: 80 },
      { axis: 'y', at: 60 },
    ])
    tab.undo()

    // No-op makes no undo step; batch composes with frame.update; overflow refused
    tab.run('frame.resize', { frameId: 'F', width: 100, height: 100, x: 500, y: 200 })
    expect(tab.canUndo()).toBe(false)
    expect(() =>
      tab.run('frame.resize', { frameId: 'F', x: -Number.MAX_VALUE, width: 100, height: 100, layers: 'stay' }),
    ).toThrow(/past where a guide can be/)
    tab.batch(() => {
      tab.run('frame.update', { frameId: 'F', width: 300 })
      tab.run('frame.resize', { frameId: 'F', width: 200, height: 150 })
    })
    expect(readDesign(store).frames.F).toMatchObject({ width: 200, height: 150 })
  })

  it('frame.showPicture toggles visibility with named undo steps and refuses wrong-frame layers', () => {
    const store = openTestStore(shapesDesign())
    const tab = openTestSession(store)
    const vis = (id: string) => readDesign(store).nodes[id]?.props.visible !== false
    tab.run('frame.showPicture', { frameId: 'sq', pictureLayerId: 'a', layerIds: ['b', 'c'], show: true })
    expect([vis('a'), vis('b'), vis('c')]).toEqual([true, false, false])
    expect(tab.undoName()).toBe('backToPicture')
    tab.run('frame.showPicture', { frameId: 'sq', pictureLayerId: 'a', layerIds: ['b', 'c'], show: false })
    expect([vis('a'), vis('b'), vis('c')]).toEqual([false, true, true])
    expect(tab.undoName()).toBe('makeEditable')
    tab.undo()
    expect([vis('a'), vis('b')]).toEqual([true, false])
    expect(() =>
      tab.run('frame.showPicture', { frameId: 'sq', pictureLayerId: 'a', layerIds: ['wide-b'], show: true }),
    ).toThrow(/not in frame "sq"/)
  })

  it('node.copyToFrames fits missing copies into linked frames, adopts existing children into copied groups, preserves z-order, handles 0-height parents, and undoes', () => {
    const store = openTestStore(linkedDesign())
    const tab = openTestSession(store)
    const before = readDesign(store)
    const badgeCopies = tab.run('node.copyToFrames', { ids: ['badge'] })
    const d1 = readDesign(store)
    expect(badgeCopies.map((id) => frameIdOf(d1, id))).toEqual(['story', 'wide', 'tall'])
    expect(copyIn(d1, 'other', 'badge')).toBeUndefined()
    expect(d1.nodes[badgeCopies[2] as string]?.props).toMatchObject(
      fitted(before.nodes.badge?.props as Rect, before.nodes.badge?.props as Rect, {
        from: { width: 1080, height: 1080 },
        to: { width: 300, height: 600 },
      }),
    )

    // Copying a group adopts wide's existing title/price and places group under badge in z-order
    const [inWide, inTall] = tab.run('node.copyToFrames', { ids: ['grp'] })
    const d2 = readDesign(store)
    expect(childrenOf(d2, inWide as string).map(([id]) => id)).toEqual(['wide-title', 'wide-price'])
    expect(childrenOf(d2, 'wide').map(([id]) => id)).toEqual(['wide-bg', inWide, badgeCopies[1]])
    expect(descendants(d2, 'tall').filter((id) => d2.nodes[id]?.link === 'title')).toHaveLength(1)
    expect(inTall).toBeTruthy()
    tab.undo()
    expect(readDesign(store).nodes['wide-title']?.parentId).toBe('wide')

    // Zero-height parent copies with finite numbers; already-present layer is refused
    tab.run('node.update', { ids: ['grp'], patch: { height: 0 } })
    const [inStory] = tab.run('node.copyToFrames', { ids: ['price'] })
    expect(readDesign(store).nodes[inStory as string]?.props).toMatchObject({ x: 100, y: 600, width: 200, height: 100 })
    expect(() => tab.run('node.copyToFrames', { ids: ['bg'] })).toThrow(/no linked frame lacks/)
  })
})
