// Layer moving (within & across frames), z-reordering, duplicating, and design.place clipboard pasting.
import { describe, expect, it } from 'vitest'
import type { z } from 'zod'

import { type Design, type Layer, LayerTree, type Rect } from '@dazbee/schema'

import { centreOf, round, turn } from '../geometry.ts'
import { childrenOf, isMaskGroup, readDesign } from '../index.ts'
import type { DesignStore } from '../store.ts'
import { badge, kindsDesign, openTestSession } from '../test-design.ts'
import { openTestStore } from '../test-store.ts'
import { placedRoots } from './arrange.ts'

const banner = (store: DesignStore) => Object.fromEntries(childrenOf(readDesign(store), 'banner'))

const onPage = (design: Design, id: string) => {
  const props = design.nodes[id]?.props as Rect & { rotation?: number }
  let at = centreOf({ ...props, rotation: props.rotation ?? 0 })
  let turned = props.rotation ?? 0
  let up = design.nodes[id]?.parentId as string
  while (design.nodes[up]) {
    const outer = design.nodes[up]?.props as Rect & { rotation?: number }
    at = turn(at, centreOf({ ...outer, rotation: outer.rotation ?? 0 }), outer.rotation ?? 0)
    turned += outer.rotation ?? 0
    up = design.nodes[up]?.parentId as string
  }
  const frame = design.frames[up] as { x: number; y: number }
  return { x: round(at.x + frame.x), y: round(at.y + frame.y), turned: ((turned % 360) + 360) % 360 }
}

const addSolo = (tab: ReturnType<typeof openTestSession>, id = 'solo') =>
  tab.run('node.create', {
    id,
    parentId: 'sq',
    layer: {
      type: 'graphic',
      name: 'Solo',
      props: { x: 400, y: 300, width: 50, height: 40, shape: { kind: 'rect' }, fills: [] },
    },
  })

const sampleTree = () =>
  ({
    roots: ['g'],
    nodes: {
      g: {
        type: 'group',
        parentId: 'elsewhere',
        link: 'g',
        index: 'a5',
        name: 'Card',
        props: { x: 10, y: 20, width: 300, height: 200 },
      },
      tile: {
        type: 'graphic',
        parentId: 'g',
        link: 'tile',
        index: 'a0',
        name: 'Tile',
        props: {
          x: 10,
          y: 20,
          width: 300,
          height: 200,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#2F6BFFFF' }],
        },
      },
      label: {
        type: 'text',
        parentId: 'g',
        link: 'label',
        index: 'a1',
        name: 'Label',
        props: {
          x: 30,
          y: 40,
          width: 200,
          height: 60,
          text: 'Hi',
          style: { fontFamily: 'Noto Sans', fontSize: 40, color: '#FFFFFFFF' },
        },
      },
    },
  }) satisfies z.input<typeof LayerTree>

describe('node.move (same frame)', () => {
  it('reparents and reorders while refusing self-cycles, graphic parents, before-self, and cross-page moves', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    const before = banner(store)
    const group = tab.run('node.create', {
      parentId: 'sq',
      layer: { type: 'group', name: 'G', props: { x: 0, y: 0, width: 10, height: 10 } },
    })
    tab.run('node.move', { id: 'box', parentId: group })
    tab.run('node.move', { id: group, parentId: 'sq', before: 'headline' })
    expect(childrenOf(readDesign(store), 'sq').map(([id]) => id)).toEqual([group, 'headline'])
    expect(banner(store)).toEqual(before)

    const inner = tab.run('node.create', {
      parentId: group,
      layer: { type: 'group', name: 'Inner', props: { x: 0, y: 0, width: 5, height: 5 } },
    })
    expect(() => tab.run('node.move', { id: group, parentId: 'box' })).toThrow(/parent "box" is a graphic/)
    expect(() => tab.run('node.move', { id: group, parentId: inner })).toThrow(/can't move "\S+" inside itself/)
    expect(() => tab.run('node.move', { id: 'headline', parentId: 'sq', before: 'headline' })).toThrow(
      /can't place "headline" before itself/,
    )

    tab.run('page.add', { id: 'p2', name: 'Two', frame: { id: 'far', name: 'Far', width: 100, height: 100 } })
    const snap = JSON.stringify(readDesign(store))
    expect(() => tab.run('node.move', { id: 'box', parentId: 'far' })).toThrow(/can't move "box" to another page/)
    expect(() => tab.run('node.move', { id: 'box', parentId: 'p1' })).toThrow(/neither a frame nor a layer/)
    expect(JSON.stringify(readDesign(store))).toBe(snap)
  })

  it('applies drawn & holders boxes cleanly when leaving flows or turned containers and preserves empty hug-box size', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    tab.run('node.create', {
      id: 'row',
      parentId: 'sq',
      layer: {
        type: 'box',
        name: 'Row',
        props: {
          x: 100,
          y: 100,
          width: 10,
          height: 10,
          sizing: { width: 'hug', height: 'hug' },
          layout: { direction: 'row' },
        },
      },
    })
    tab.run('node.move', { id: 'box', parentId: 'row' })
    tab.run('node.move', {
      id: 'box',
      parentId: 'sq',
      drawn: { box: { x: 40, y: 40, width: 200, height: 100 }, 'banner-box': { x: 999, y: 999, width: 1, height: 1 } },
      holders: { row: { x: 100, y: 100, width: 200, height: 100 } },
    })
    expect(readDesign(store).nodes.box?.props).toMatchObject({ x: 40, y: 40 })
    expect(readDesign(store).nodes.row?.props).toMatchObject({ width: 200, height: 100 })
    expect(readDesign(store).nodes['banner-box']?.props).not.toMatchObject({ x: 999 })

    // Turning a child about its holder's drawn centre stores only the child
    const s2 = openTestStore()
    const t2 = openTestSession(s2)
    t2.run('node.group', { ids: ['box'], id: 'g', name: 'G' })
    t2.run('node.update', { ids: ['g'], patch: { rotation: 90 } })
    const areaOf = (id: string) => {
      const { x, y, width, height } = readDesign(s2).nodes[id]?.props as Rect
      return { x, y, width, height }
    }
    const box = areaOf('box')
    const grp = areaOf('g')
    const drawnBox = { ...box, x: box.x + 200 }
    const drawnGrp = { ...grp, x: grp.x + 200 }
    t2.run('node.move', { id: 'box', parentId: 'sq', drawn: { box: drawnBox }, holders: { g: drawnGrp } })
    const to = turn(centreOf({ ...drawnBox, rotation: 0 }), centreOf({ ...drawnGrp, rotation: 0 }), 90)
    expect(readDesign(s2).nodes.box?.props).toMatchObject({
      x: round(to.x - box.width / 2),
      y: round(to.y - box.height / 2),
      rotation: 90,
    })
    expect(readDesign(s2).nodes.g?.props).toMatchObject({ x: grp.x, y: grp.y })
  })
})

describe('node.move (across frames of the same page)', () => {
  it('preserves on-page position/rotation across turned containers and flows, with 1-step undo/redo', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    tab.run('node.box', { ids: ['box'], id: 'from', name: 'From' })
    tab.run('node.update', { ids: ['from'], patch: { rotation: 30 } })
    tab.run('node.create', {
      id: 'to',
      parentId: 'banner',
      layer: { type: 'box', name: 'To', props: { x: 40, y: 10, width: 120, height: 30, rotation: 45 } },
    })
    const was = onPage(readDesign(store), 'box')
    const before = JSON.stringify(readDesign(store))

    tab.run('node.move', { id: 'box', parentId: 'to' })
    const now = onPage(readDesign(store), 'box')
    expect(now.x).toBeCloseTo(was.x, 2)
    expect(now.y).toBeCloseTo(was.y, 2)
    expect(now.turned).toBeCloseTo(was.turned, 6)
    expect(tab.undoName()).toBe('move')
    tab.undo()
    expect(JSON.stringify(readDesign(store))).toBe(before)
  })

  it('deduplicates colliding link ids, honours `links` map only across frames, keeps metadata, and enforces move locks', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    addSolo(tab)
    addSolo(tab, 'other')
    tab.run('node.bind', { ids: ['solo'], property: 'fill', ref: 'brand:primary', value: '#112233FF' })
    tab.run('node.lock', { ids: ['solo'], lock: { style: true } })
    tab.run('node.group', { ids: ['box', 'solo', 'other'], id: 'g', name: 'G' })
    const ownLink = readDesign(store).nodes.solo?.link

    // Same-frame move ignores links map
    tab.run('node.move', { id: 'g', parentId: 'sq', links: { solo: 'ignored' } })
    expect(readDesign(store).nodes.solo?.link).toBe(ownLink)

    // Cross-frame move applies links map in tree order, avoiding duplicates and existing frame links
    tab.run('node.move', {
      id: 'g',
      parentId: 'banner',
      links: { box: 'shared', other: 'shared', solo: 'headline' },
    })
    const { nodes } = readDesign(store)
    expect(nodes.box?.link).toBe('shared')
    expect(nodes.other?.link).not.toBe('shared')
    expect(nodes.solo?.link).not.toBe('headline')
    expect(nodes.solo?.bindings).toEqual({ fill: 'brand:primary' })
    expect(nodes.solo?.lock).toMatchObject({ style: true })

    // Move-locked layer cannot leave its frame directly, though it can reorder in its frame or move inside an unlocked group
    const s2 = openTestStore()
    const t2 = openTestSession(s2)
    addSolo(t2)
    t2.run('node.lock', { ids: ['solo'], lock: { move: true } })
    expect(() => t2.run('node.move', { id: 'solo', parentId: 'banner' })).toThrow(/locked in place/)
    t2.run('node.move', { id: 'solo', parentId: 'sq', before: 'box' })
    expect(childrenOf(readDesign(s2), 'sq').map(([id]) => id)).toEqual(['solo', 'box', 'headline'])
  })
})

describe('node.reorder & node.duplicate', () => {
  it('reorders forward/backward/front/back within each parent without touching linked copies, and undoes', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    for (const id of ['a', 'b', 'c', 'd']) tab.run('node.create', { id, parentId: 'sq', layer: badge })
    const order = () => childrenOf(readDesign(store), 'sq').map(([id]) => id)
    const beforeBanner = childrenOf(readDesign(store), 'banner').map(([id]) => id)

    tab.run('node.reorder', { ids: ['a', 'c'], to: 'forward' })
    expect(order()).toEqual(['box', 'headline', 'b', 'a', 'd', 'c'])
    tab.run('node.reorder', { ids: ['box', 'c'], to: 'front' })
    expect(order()).toEqual(['headline', 'b', 'a', 'd', 'box', 'c'])
    tab.run('node.reorder', { ids: ['d', 'a'], to: 'back' })
    expect(order()).toEqual(['a', 'd', 'headline', 'b', 'box', 'c'])
    expect(childrenOf(readDesign(store), 'banner').map(([id]) => id)).toEqual(beforeBanner)
    tab.undo()
    expect(order()).toEqual(['headline', 'b', 'a', 'd', 'box', 'c'])
  })

  it('duplicates subtrees with fresh links, places overrides, nested child order, and mask-group rules', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    tab.run('node.create', {
      id: 'g',
      parentId: 'sq',
      layer: { type: 'group', name: 'G', props: { x: 0, y: 0, width: 10, height: 10 } },
    })
    tab.run('node.create', { id: 'dot', parentId: 'g', layer: badge })
    const before = readDesign(store)

    const [boxCopy = '', grpCopy = ''] = tab.run('node.duplicate', {
      ids: ['box', 'g', 'dot'],
      places: { box: { x: 60, y: 70 }, g: { x: 20, y: 20 }, dot: { x: 25, y: 30 } },
    })
    const design = readDesign(store)
    expect(childrenOf(design, 'sq').map(([id]) => id)).toEqual(['box', boxCopy, 'headline', 'g', grpCopy])
    expect(design.nodes[boxCopy]?.props).toEqual({ ...before.nodes.box?.props, x: 60, y: 70 })
    const [[dotCopy, dotNode] = []] = childrenOf(design, grpCopy)
    expect(dotNode?.props).toMatchObject({ x: 25, y: 30 })
    expect(new Set([boxCopy, grpCopy, dotCopy, 'box', 'g', 'dot'].map((id) => design.nodes[id ?? '']?.link)).size).toBe(
      6,
    )
    tab.undo()
    expect(readDesign(store)).toEqual(before)

    // Mask alone clears mask flag on copy; whole mask group preserves it
    const ms = openTestStore(kindsDesign())
    const mt = openTestSession(ms)
    const [unmasked = ''] = mt.run('node.duplicate', { ids: ['mask'] })
    expect(readDesign(ms).nodes[unmasked]?.props).not.toHaveProperty('mask')
    expect(isMaskGroup(readDesign(ms), 'masks')).toBe(true)
    const [wholeGroup = ''] = mt.run('node.duplicate', { ids: ['masks'] })
    expect(isMaskGroup(readDesign(ms), wholeGroup)).toBe(true)
  })
})

describe('design.place', () => {
  it('places trees with fresh ids/links, offsets, withIds map vs root list, and keepLinksFrom dedup/page scope', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    const plain = tab.run('design.place', { parentId: 'sq', tree: sampleTree(), dx: 100, dy: 5 })
    expect(Array.isArray(plain)).toBe(true)
    const [g] = placedRoots(plain)
    expect(readDesign(store).nodes[g ?? '']?.props).toMatchObject({ x: 110, y: 25 })

    const detailed = tab.run('design.place', { parentId: 'sq', tree: sampleTree(), withIds: true })
    if (Array.isArray(detailed)) throw new Error('expected object with ids')
    expect(detailed.roots).toEqual([detailed.ids.g])
    expect(childrenOf(readDesign(store), detailed.ids.g ?? '').map(([id]) => id)).toEqual([
      detailed.ids.tile,
      detailed.ids.label,
    ])
    tab.undo()
    tab.undo()

    // keepLinksFrom keeps links missing in destination frame on same page, not duplicates or other-page links
    const square = readDesign(store).nodes
    const copied = {
      roots: ['box', 'headline'],
      nodes: { box: square.box as Layer, headline: square.headline as Layer },
    }
    tab.run('node.delete', { ids: ['banner-headline'] })
    const [box, headline] = placedRoots(
      tab.run('design.place', { parentId: 'banner', tree: copied, keepLinksFrom: 'p1' }),
    )
    expect(readDesign(store).nodes[headline ?? '']?.link).toBe('headline')
    expect(readDesign(store).nodes[box ?? '']?.link).not.toBe('box')

    tab.run('page.add', { id: 'p2', name: 'P2', frame: { id: 'p2-sq', name: 'Sq', width: 1080, height: 1080 } })
    const [onOther] = placedRoots(tab.run('design.place', { parentId: 'p2-sq', tree: copied, keepLinksFrom: 'p1' }))
    expect(readDesign(store).nodes[onOther ?? '']?.link).not.toBe('box')
  })

  it('refuses incomplete, cyclic, invalid-parent, or invalid-prop trees', () => {
    const tab = openTestSession(openTestStore())
    const t = sampleTree()
    expect(() => tab.run('design.place', { parentId: 'sq', tree: { ...t, roots: ['nope'] } })).toThrow(
      /not in the tree/,
    )
    expect(() =>
      tab.run('design.place', {
        parentId: 'sq',
        tree: { ...t, nodes: { ...t.nodes, label: { ...t.nodes.label, parentId: 'gone' } } },
      }),
    ).toThrow(/neither a root nor inside one/)
    expect(() =>
      tab.run('design.place', {
        parentId: 'sq',
        tree: { ...t, nodes: { ...t.nodes, label: { ...t.nodes.label, parentId: 'tile' } } },
      }),
    ).toThrow(/can't hold "label"/)
    const loop = {
      roots: ['tile'],
      nodes: { tile: t.nodes.tile, a: { ...t.nodes.g, parentId: 'b' }, b: { ...t.nodes.g, parentId: 'a' } },
    }
    expect(() => tab.run('design.place', { parentId: 'sq', tree: loop })).toThrow(/is inside itself/)
    expect(() => tab.run('design.place', { parentId: 'box', tree: t })).toThrow(/can't hold layers/)
  })
})
