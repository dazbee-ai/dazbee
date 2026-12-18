// Grouping, enclosing, ungrouping, hugging, style copying, and bulk colour swapping.
import { describe, expect, it } from 'vitest'

import { type Design, type DesignInput, parseDesign, styleOf } from '@dazbee/schema'

import { boundsOf, centreOf, normalAngle, turn } from '../geometry.ts'
import { childrenOf, descendants, readDesign, wrapRefusal } from '../index.ts'
import type { DesignStore } from '../store.ts'
import { linkedDesign, openTestSession } from '../test-design.ts'
import { openTestStore } from '../test-store.ts'

const rect = (x: number, y: number, width: number, height: number, rotation = 0) => ({
  x,
  y,
  width,
  height,
  rotation,
  shape: { kind: 'rect' as const },
  fills: [{ type: 'solid' as const, color: '#FF5A36FF' }],
})

const white = [{ type: 'solid' as const, color: '#FFFFFFFF' }]

const groupDesign = (): DesignInput => ({
  meta: { designId: 'd1', name: 'Groups' },
  pages: { p1: { name: 'Page 1', order: 'a0' } },
  frames: {
    sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, fills: white, order: 'a0' },
    banner: { pageId: 'p1', name: 'Banner', width: 960, height: 320, x: 1280, y: 0, fills: white, order: 'a1' },
  },
  nodes: {
    a: { type: 'graphic', parentId: 'sq', link: 'a', index: 'a0', name: 'A', props: rect(100, 100, 200, 100, 20) },
    b: { type: 'graphic', parentId: 'sq', link: 'b', index: 'a1', name: 'B', props: rect(400, 150, 120, 120) },
    f: {
      type: 'box',
      parentId: 'sq',
      link: 'f',
      index: 'a2',
      name: 'F',
      props: { x: 300, y: 500, width: 500, height: 400, rotation: 30, clip: true },
    },
    c: { type: 'graphic', parentId: 'f', link: 'c', index: 'a0', name: 'C', props: rect(340, 540, 100, 60) },
    g2: {
      type: 'group',
      parentId: 'f',
      link: 'g2',
      index: 'a1',
      name: 'G2',
      props: { x: 500, y: 600, width: 200, height: 150, rotation: -15 },
    },
    d: { type: 'graphic', parentId: 'g2', link: 'd', index: 'a0', name: 'D', props: rect(500, 600, 200, 150, 10) },
    'banner-a': {
      type: 'graphic',
      parentId: 'banner',
      link: 'a',
      index: 'a0',
      name: 'A',
      props: rect(20, 20, 100, 50, 20),
    },
    'banner-f': {
      type: 'box',
      parentId: 'banner',
      link: 'f',
      index: 'a2',
      name: 'F',
      props: { x: 500, y: 10, width: 500, height: 400, rotation: 0, clip: true },
    },
  },
})

const freshGroupStore = () => {
  const parsed = parseDesign(groupDesign())
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  return openTestStore(parsed.design)
}

const bannerLayers = (store: DesignStore) => {
  const d = readDesign(store)
  return Object.fromEntries(descendants(d, 'banner').map((id) => [id, d.nodes[id]]))
}

function boxOf(d: Design, id: string) {
  const p = d.nodes[id]?.props as {
    x: number
    y: number
    width: number
    height: number
    rotation?: number
    visible?: boolean
  }
  return { x: p.x, y: p.y, width: p.width, height: p.height, rotation: p.rotation ?? 0, visible: p.visible ?? true }
}

function drawn(d: Design, id: string) {
  const own = boxOf(d, id)
  let centre = centreOf(own)
  let rotation = own.rotation
  let visible = own.visible
  for (let up = d.nodes[id]?.parentId; up && d.nodes[up]; up = d.nodes[up]?.parentId) {
    const box = boxOf(d, up)
    centre = turn(centre, centreOf(box), box.rotation)
    rotation += box.rotation
    visible &&= box.visible
  }
  return { x: centre.x, y: centre.y, width: own.width, height: own.height, rotation: normalAngle(rotation), visible }
}

const drawnAll = (d: Design, ids: string[]) => Object.fromEntries(ids.map((id) => [id, drawn(d, id)]))

function expectSame(after: ReturnType<typeof drawnAll>, before: ReturnType<typeof drawnAll>) {
  expect(Object.keys(after)).toEqual(Object.keys(before))
  for (const [key, was] of Object.entries(before)) {
    const now = after[key] as typeof was
    for (const field of ['x', 'y', 'width', 'height', 'rotation'] as const)
      expect(Math.abs(now[field] - was[field]), `${key} ${field}`).toBeLessThan(0.02)
    expect(now.visible, `${key} visible`).toBe(was.visible)
  }
}

const LEAVES = ['a', 'b', 'c', 'd']

const openLinked = () => {
  const store = openTestStore(linkedDesign())
  return { store, tab: openTestSession(store) }
}

describe('node.group, node.box, node.enclose & wrapRefusal', () => {
  it('wraps siblings into a hugging group or unclipped box without moving screen positions or linked copies, and undoes', () => {
    const store = freshGroupStore()
    const tab = openTestSession(store)
    const before = drawnAll(readDesign(store), LEAVES)
    const banner = bannerLayers(store)

    const gid = tab.run('node.group', { ids: ['b', 'a'] })
    const afterG = readDesign(store)
    expect(afterG.nodes[gid]).toMatchObject({ type: 'group', parentId: 'sq', name: 'Group' })
    expect(childrenOf(afterG, gid).map(([child]) => child)).toEqual(['a', 'b'])
    expect(childrenOf(afterG, 'sq').map(([child]) => child)).toEqual([gid, 'f'])
    const hug = boundsOf([boxOf(afterG, 'a'), boxOf(afterG, 'b')])
    const gBox = boxOf(afterG, gid)
    expect([gBox.x, gBox.y, gBox.width, gBox.height]).toEqual(
      [hug.x, hug.y, hug.width, hug.height].map((n) => Math.round(n * 100) / 100),
    )
    expectSame(drawnAll(afterG, LEAVES), before)
    expect(bannerLayers(store)).toEqual(banner)

    const bid = tab.run('node.box', { ids: ['c', 'g2'] })
    expect(readDesign(store).nodes[bid]).toMatchObject({
      type: 'box',
      parentId: 'f',
      props: { clip: false, fills: [] },
    })
    expectSame(drawnAll(readDesign(store), LEAVES), before)

    tab.undo()
    tab.undo()
    expect(readDesign(store)).toEqual(readDesign(freshGroupStore()))
  })

  it('honours drawn positions and absolute-in-flow marking, encloses into an existing box, and enforces wrapRefusal/locks', () => {
    const store = freshGroupStore()
    const tab = openTestSession(store)
    tab.run('node.group', { ids: ['c', 'g2'], drawn: { g2: { x: 520, y: 610, width: 200, height: 150 } } })
    expect(boxOf(readDesign(store), 'g2')).toMatchObject({ x: 520, y: 610 })
    expect(boxOf(readDesign(store), 'd')).toMatchObject({ x: 520, y: 610 })
    tab.undo()

    // Non-flowing children in a laid-out box produce an absolute group
    tab.run('node.update', { ids: ['c'], patch: { absolute: true } })
    tab.run('node.update', { ids: ['g2'], patch: { visible: false } })
    tab.run('node.update', { ids: ['f'], patch: { layout: { direction: 'row' } } })
    const kept = tab.run('node.group', { ids: ['c', 'g2'] })
    expect(readDesign(store).nodes[kept]?.props.absolute).toBe(true)

    // Enclose keeps box bounds and leaf drawn positions
    const s2 = freshGroupStore()
    const t2 = openTestSession(s2)
    const sqBounds = boundsOf([boxOf(readDesign(s2), 'a'), boxOf(readDesign(s2), 'b')])
    const drawnBox = {
      x: sqBounds.x - 20,
      y: sqBounds.y - 20,
      width: sqBounds.width + 40,
      height: sqBounds.height + 40,
    }
    const boxId = t2.run('node.create', { parentId: 'sq', layer: { type: 'box', name: 'Box', props: drawnBox } })
    const before = drawnAll(readDesign(s2), LEAVES)
    t2.run('node.enclose', { id: boxId, ids: ['b', 'a'] })
    expect(childrenOf(readDesign(s2), boxId).map(([child]) => child)).toEqual(['a', 'b'])
    expectSame(drawnAll(readDesign(s2), LEAVES), before)
    expect(boxOf(readDesign(s2), boxId)).toMatchObject(drawnBox)

    // Refusals & wrapRefusal
    const s3 = freshGroupStore()
    const t3 = openTestSession(s3)
    expect(wrapRefusal(readDesign(s3), ['a', 'c'], 'group')).toBe('apart')
    t3.run('node.lock', { ids: ['b'], lock: { move: true } })
    expect(wrapRefusal(readDesign(s3), ['a', 'b'], 'box')).toBe('locked')
    expect(() => t3.run('node.group', { ids: ['a', 'b'] })).toThrow(/"b" is locked \(move\)/)
    expect(() => t3.run('node.enclose', { id: 'g2', ids: ['d'] })).toThrow(/not a box/)
    expect(() => t3.run('node.ungroup', { ids: ['a'] })).toThrow(/not a group, box or boolean/)
    t3.run('node.lock', { ids: ['b'], lock: { move: false } })
    t3.run('node.boolean', { ids: ['a', 'b'], op: 'union' })
    expect(wrapRefusal(readDesign(s3), ['a', 'b'], 'group')).toBe('held')
    expect(wrapRefusal(readDesign(s3), ['a', 'b'], 'boolean')).toBeUndefined()
  })
})

describe('node.ungroup & node.hug', () => {
  it('ungroups turned/hidden groups and boxes preserving screen placement, drawn overrides, and masks; refuses style-locked masks', () => {
    const store = freshGroupStore()
    const tab = openTestSession(store)
    const before = drawnAll(readDesign(store), LEAVES)
    const banner = bannerLayers(store)

    const outer = tab.run('node.group', { ids: ['c', 'g2'] })
    expect(tab.run('node.ungroup', { ids: ['g2'] })).toEqual(['d'])
    expect(readDesign(store).nodes.d?.props.rotation).toBe(-5)
    expectSame(drawnAll(readDesign(store), LEAVES), before)
    expect(tab.run('node.ungroup', { ids: [outer] })).toEqual(['c', 'd'])
    expectSame(drawnAll(readDesign(store), LEAVES), before)
    expect(tab.run('node.ungroup', { ids: ['f'] })).toEqual(['c', 'd'])
    expectSame(drawnAll(readDesign(store), LEAVES), before)
    expect(bannerLayers(store)).toEqual(banner)

    // Hidden turned group propagates visibility & rotation on ungroup
    const s2 = freshGroupStore()
    const t2 = openTestSession(s2)
    const hid = t2.run('node.group', { ids: ['a', 'b'] })
    t2.run('node.update', { ids: [hid], patch: { rotation: 45, visible: false } })
    const b2 = drawnAll(readDesign(s2), ['a', 'b'])
    t2.run('node.ungroup', { ids: [hid] })
    expectSame(drawnAll(readDesign(s2), ['a', 'b']), b2)
    expect(drawn(readDesign(s2), 'b')).toMatchObject({ visible: false, rotation: 45 })

    // Masks freed by ungroup are cleared; style-locked mask refuses without writing
    const s3 = freshGroupStore()
    const t3 = openTestSession(s3)
    t3.run('node.mask', { ids: ['c'], mask: 'alpha' })
    t3.run('node.lock', { ids: ['c'], lock: { style: true } })
    const snap = readDesign(s3)
    expect(() => t3.run('node.ungroup', { ids: ['f'] })).toThrow(/"c" is locked \(style\)/)
    expect(readDesign(s3)).toEqual(snap)
    t3.run('node.lock', { ids: ['c'], lock: { style: false } })
    t3.run('node.ungroup', {
      ids: ['f'],
      drawn: { c: { x: 320, y: 520, width: 100, height: 60 }, g2: { x: 480, y: 610, width: 200, height: 150 } },
    })
    expect(readDesign(s3).nodes.c?.props.mask).toBeUndefined()
    t3.undo()
    expect(readDesign(s3).nodes.c?.props.mask).toBe('alpha')
  })

  it('hugs a turned group to its moved child without moving leaves on screen and is idempotent', () => {
    const store = freshGroupStore()
    const tab = openTestSession(store)
    tab.run('node.update', { ids: ['d'], patch: { x: 560, y: 700 } })
    const before = drawnAll(readDesign(store), LEAVES)
    tab.run('node.hug', { ids: ['d'] })
    const after = readDesign(store)
    expectSame(drawnAll(after, LEAVES), before)
    const hug = boundsOf([boxOf(after, 'd')])
    const g2 = boxOf(after, 'g2')
    expect(g2.x).toBeCloseTo(hug.x, 1)
    expect(g2.width).toBeCloseTo(hug.width, 1)
    tab.run('node.hug', { ids: ['g2'] })
    expect(readDesign(store)).toEqual(after)
  })
})

describe('node.style & design.swapColours', () => {
  it('node.style copies graphic & text looks preserving geometry/fontSize/linked copies, and refuses style-locked layers', () => {
    const { store, tab } = openLinked()
    const from = readDesign(store).nodes.badge
    if (!from) throw new Error('no badge')
    const navy = '#14213DFF'
    const style = {
      ...styleOf(from),
      fills: [{ type: 'solid' as const, color: navy }],
      opacity: 0.4,
      bindings: { fill: 'brand:primary' as const },
    }
    tab.run('node.style', { ids: ['bg', 'badge'], style })
    expect(readDesign(store).nodes.bg).toMatchObject({
      props: { x: 0, y: 0, width: 1080, height: 1080, fills: [{ color: navy }], opacity: 0.4 },
      bindings: { fill: 'brand:primary' },
    })
    expect(readDesign(store).nodes['wide-bg']?.props).toMatchObject({ fills: [{ color: '#FF5A36FF' }], opacity: 1 })
    tab.undo()
    expect(readDesign(store).nodes.bg?.bindings).toBeUndefined()

    tab.run('node.update', { ids: ['wide-title'], patch: { paragraphSpacing: 8 } })
    const title = readDesign(store).nodes.title
    if (!title) throw new Error('no title')
    const tStyle = styleOf(title)
    tab.run('node.style', {
      ids: ['wide-title'],
      style: { ...tStyle, text: tStyle.text && { ...tStyle.text, fontWeight: 800 } },
    })
    const props = readDesign(store).nodes['wide-title']?.props as Record<string, unknown>
    expect(props.style).toMatchObject({ fontWeight: 800, fontSize: 40 })
    expect(props).not.toHaveProperty('paragraphSpacing')

    tab.run('node.lock', { ids: ['badge'], lock: { style: true } })
    expect(() => tab.run('node.style', { ids: ['badge'], style })).toThrow(/locked \(style\)/)
  })

  it('design.swapColours swaps fills (preserving alpha), strokes, text & frames with bindings, scoping, lock skip, and undo', () => {
    const { store, tab } = openLinked()
    tab.run('node.update', {
      ids: ['badge'],
      patch: {
        fills: [{ type: 'solid', color: '#F4C53180' }],
        strokes: [{ paint: { type: 'solid', color: '#2B2B2BFF' }, width: 2 }],
      },
    })
    tab.run('node.update', {
      ids: ['title'],
      patch: { style: { fontFamily: 'Inter', fontSize: 64, fontWeight: 700, color: '#2B2B2BFF' } },
    })
    tab.run('frame.update', { frameId: 'sq', fills: [{ type: 'solid', color: '#F4C531FF' }] })

    expect(
      tab.run('design.swapColours', {
        swaps: [
          { from: '#F4C531', to: '#F2C230', bind: 'brand:accent' },
          { from: '#2B2B2B', to: '#1B1E1C', bind: 'brand:text' },
        ],
      }),
    ).toBe(3)
    const after = readDesign(store)
    expect(after.nodes.badge).toMatchObject({
      props: { fills: [{ color: '#F2C23080' }], strokes: [{ paint: { color: '#1B1E1CFF' } }] },
      bindings: { fill: 'brand:accent' },
    })
    expect(after.nodes.title).toMatchObject({
      props: { style: { color: '#1B1E1CFF' } },
      bindings: { textColor: 'brand:text' },
    })
    expect(after.frames.sq?.fills).toEqual([{ type: 'solid', color: '#F2C230FF' }])
    tab.undo()
    expect(readDesign(store).nodes.badge?.bindings).toBeUndefined()

    // Scoped to frameIds, skipping style-locked layers, and clearing existing bindings when bind omitted
    const scoped = openLinked()
    scoped.tab.run('node.bind', { ids: ['bg'], property: 'fill', ref: 'brand:primary', value: '#FF5A36FF' })
    scoped.tab.run('node.lock', { ids: ['wide-bg'], lock: { style: true } })
    expect(
      scoped.tab.run('design.swapColours', { swaps: [{ from: '#FF5A36', to: '#3C7A4A' }], frameIds: ['sq'] }),
    ).toBe(2)
    expect(readDesign(scoped.store).nodes.bg?.bindings).toBeUndefined()
    expect(readDesign(scoped.store).nodes['wide-bg']?.props).toMatchObject({ fills: [{ color: '#FF5A36FF' }] })
    expect(() =>
      scoped.tab.run('design.swapColours', { swaps: [{ from: '#FF5A36', to: '#112233' }], frameIds: ['missing'] }),
    ).toThrow(/missing/)
  })
})
