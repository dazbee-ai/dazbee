// Layer CRUD, locking, binding, masking, link ids, and fractional sibling indexing (orderIndexes).
import { describe, expect, it } from 'vitest'

import { BINDABLE_PROPERTIES } from '@dazbee/schema'

import { childrenOf, descendants, readDesign } from '../index.ts'
import type { DesignStore } from '../store.ts'
import { badge, HEADLINE_LOOK, openTestSession, testDesign } from '../test-design.ts'
import { openShapes, openTestStore } from '../test-store.ts'
import { nodeBind } from './layers.ts'
import { orderIndexes, type Slot } from './tree.ts'

const copies = (store: DesignStore) => {
  const design = readDesign(store)
  return { box: design.nodes['banner-box'], headline: design.nodes['banner-headline'] }
}

const fitRow = (tiles: string[]) => {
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
  for (const id of tiles) tab.run('node.create', { id, parentId: 'row', layer: badge })
  return { store, tab }
}

const ROW_DRAWN = { row: { x: 100, y: 100, width: 300, height: 80 } }

const sortedSlots = (slots: Slot[], changes: Map<string, string>) =>
  slots
    .map(([id, index]) => [id, changes.get(id) ?? index] as const)
    .sort(([a, x], [b, y]) => (x === y ? (a < b ? -1 : 1) : (x as string) < (y as string) ? -1 : 1))
    .map(([id]) => id)

describe('node.create & link ids', () => {
  it('adds a layer on top with a unique link id, supports C27 deleted-id reuse, and rejects invalid input before writing', () => {
    const store = openTestStore()
    let writes = 0
    store.onChange(() => writes++)
    const tab = openTestSession(store)

    expect(() =>
      tab.run('node.create', { parentId: 'sq', layer: { ...badge, props: { ...badge.props, opacity: 3 } } }),
    ).toThrow(/node.create: layer.props.opacity/)
    expect(() => tab.run('node.create', { parentId: 'nowhere', layer: badge })).toThrow(/neither a frame nor a layer/)
    expect(() => tab.run('node.create', { parentId: 'p1', layer: badge })).toThrow(/neither a frame nor a layer/)
    expect(() => tab.run('node.create', { id: 'banner', parentId: 'sq', layer: badge })).toThrow(/id "banner" is taken/)
    expect(writes).toBe(0)

    const a = tab.run('node.create', { parentId: 'sq', layer: badge })
    const b = tab.run('node.create', { parentId: 'banner', layer: badge })
    const design = readDesign(store)
    const sqIndexes = Object.values(design.nodes)
      .filter((n) => n.parentId === 'sq')
      .map((n) => n.index)
    expect(design.nodes[a]).toMatchObject({
      type: 'graphic',
      parentId: 'sq',
      name: 'Badge',
      index: sqIndexes.sort().at(-1),
    })
    expect(design.nodes[a]?.link).not.toBe(design.nodes[b]?.link)
    expect(Object.values(design.nodes).filter((n) => n.link === design.nodes[a]?.link)).toHaveLength(1)

    tab.undo()
    tab.undo()
    expect(readDesign(store).nodes[a]).toBeUndefined()

    // C27: reusing a deleted layer's id undoes cleanly in reverse order.
    tab.run('node.delete', { ids: ['box'] })
    tab.run('node.create', { id: 'box', parentId: 'sq', layer: badge })
    expect(readDesign(store).nodes.box?.name).toBe(badge.name)
    tab.undo()
    expect(readDesign(store).nodes.box).toBeUndefined()
    tab.undo()
    expect(readDesign(store).nodes.box?.name).toBe('Box')
  })

  it('links across frames on the same page, refusing duplicate links in a frame or links from another page', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    const a = tab.run('node.create', { parentId: 'sq', link: 'shared', layer: badge })
    const b = tab.run('node.create', { parentId: 'banner', link: 'shared', layer: badge })
    expect([readDesign(store).nodes[a]?.link, readDesign(store).nodes[b]?.link]).toEqual(['shared', 'shared'])
    expect(() => tab.run('node.create', { parentId: 'sq', link: 'shared', layer: badge })).toThrow(
      /frame "sq" holds link "shared" already/,
    )
    tab.run('page.add', { id: 'p2', name: 'Two', frame: { id: 'far', name: 'Far', width: 300, height: 300 } })
    expect(() => tab.run('node.create', { parentId: 'far', link: 'shared', layer: badge })).toThrow(/on another page/)
  })
})

describe('node.update, node.delete & node.rename', () => {
  it('updates properties without touching linked copies, handles no-op writes, and refuses invalid/unknown/text patches', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    const beforeCopies = copies(store)

    tab.run('node.update', { ids: ['box'], patch: { x: 140, opacity: 0.5 } })
    expect(readDesign(store).nodes.box?.props).toMatchObject({ x: 140, opacity: 0.5, width: 200 })
    expect(copies(store)).toEqual(beforeCopies)

    const { fills } = readDesign(store).nodes.box?.props as { fills: unknown[] }
    let writes = 0
    store.onChange(() => writes++)
    tab.run('node.update', { ids: ['box'], patch: { x: 140, fills: structuredClone(fills) } })
    expect(writes).toBe(0)

    expect(() =>
      tab.run('node.update', { ids: ['box'], patch: { fills: [{ type: 'solid', color: '#00AA00FF', junk: 1 }] } }),
    ).toThrow('node.update: box: no place for "props.fills.0.junk"')
    expect(() => tab.run('node.update', { ids: ['box'], patch: { opacity: 2 } })).toThrow(/node.update: box.opacity/)
    expect(() => tab.run('node.update', { ids: ['box'], patch: { text: 'x' } })).toThrow(/no property "text"/)
    expect(() => tab.run('node.update', { ids: ['headline'], patch: { text: 'x' } })).toThrow(
      /change text with text.edit/,
    )
  })

  it('freezes hug-box drawn size when flow empties via update/delete, applies drawn before patch, and isolates unlinked frames', () => {
    const { store, tab } = fitRow(['a', 'b'])
    tab.run('node.update', { ids: ['a'], patch: { visible: false }, holders: ROW_DRAWN })
    expect(readDesign(store).nodes.row?.props).toMatchObject({ width: 10, height: 10 })
    tab.run('node.update', { ids: ['b'], patch: { absolute: true }, holders: ROW_DRAWN })
    expect(readDesign(store).nodes.row?.props).toMatchObject({
      width: 300,
      height: 80,
      sizing: { width: 'hug', height: 'hug' },
    })
    tab.undo()
    expect(readDesign(store).nodes.row?.props).toMatchObject({ width: 10, height: 10 })
    tab.run('node.delete', { ids: ['b'], holders: ROW_DRAWN })
    expect(readDesign(store).nodes.row?.props).toMatchObject({ width: 300, height: 80 })
    tab.undo()
    expect(readDesign(store).nodes.row?.props).toMatchObject({ width: 10, height: 10 })

    // drawn moves container and its children before applying patch
    const s2 = openTestStore()
    const t2 = openTestSession(s2)
    t2.run('node.group', { ids: ['box'], id: 'g', name: 'G' })
    const was = readDesign(s2).nodes.box?.props as { x: number; y: number }
    t2.run('node.update', {
      ids: ['g'],
      patch: { absolute: true, height: 90 },
      drawn: { g: { x: was.x + 30, y: was.y - 10, width: 250, height: 70 } },
    })
    expect(readDesign(s2).nodes.g?.props).toMatchObject({
      x: was.x + 30,
      y: was.y - 10,
      width: 250,
      height: 90,
      absolute: true,
    })
    expect(readDesign(s2).nodes.box?.props).toMatchObject({ x: was.x + 30, y: was.y - 10 })
    t2.undo()
    expect(readDesign(s2).nodes.box?.props).toMatchObject(was)
  })

  it('validates preset shape parameters independently across linked copies', () => {
    const { store, tab } = openShapes()
    tab.run('node.update', { ids: ['c'], patch: { shape: { kind: 'polygon', sides: 8, cornerRadius: 12 } } })
    tab.run('node.update', { ids: ['wide-a'], patch: { shape: { kind: 'rect', corners: [40, 0, 40, 0] } } })
    const d = readDesign(store)
    expect(d.nodes.c?.props).toHaveProperty('shape', { kind: 'polygon', sides: 8, cornerRadius: 12 })
    expect(d.nodes['wide-c']?.props).toHaveProperty('shape', { kind: 'polygon', sides: 3, cornerRadius: 0 })
    expect(d.nodes['wide-a']?.props).toHaveProperty('shape', { kind: 'rect', cornerRadius: 0, corners: [40, 0, 40, 0] })
    expect(() => tab.run('node.update', { ids: ['c'], patch: { shape: { kind: 'polygon', sides: 2 } } })).toThrow(
      /sides/,
    )
    expect(() => tab.run('node.update', { ids: ['b'], patch: { shape: { kind: 'star', innerRadius: 1.5 } } })).toThrow(
      /innerRadius/,
    )
  })

  it('deletes subtrees keeping linked copies, refuses delete-locked children, and renames even locked layers', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    const g = tab.run('node.create', {
      id: 'g',
      parentId: 'sq',
      layer: { type: 'group', name: 'G', props: { x: 0, y: 0, width: 10, height: 10 } },
    })
    tab.run('node.move', { id: 'headline', parentId: g })
    tab.run('node.lock', { ids: ['headline'], lock: { delete: true } })
    expect(() => tab.run('node.delete', { ids: [g] })).toThrow(/"headline" is locked \(delete\)/)
    tab.run('node.lock', { ids: ['headline'], lock: { delete: false } })

    const beforeCopies = copies(store)
    tab.run('node.delete', { ids: [g] })
    expect(Object.keys(readDesign(store).nodes).sort()).toEqual(['banner-box', 'banner-headline', 'box'])
    expect(copies(store)).toEqual(beforeCopies)
    tab.undo()
    expect(readDesign(store).nodes.headline?.parentId).toBe(g)

    tab.run('node.lock', { ids: ['box'], lock: { move: true, resize: true, content: true, style: true, delete: true } })
    tab.run('node.rename', { id: 'box', name: '  Hero card ' })
    expect(readDesign(store).nodes.box?.name).toBe('Hero card')
    expect(readDesign(store).nodes['banner-box']?.name).toBe('Box')
    expect(() => tab.run('node.rename', { id: 'box', name: '   ' })).toThrow()
    expect(() => tab.run('node.rename', { id: 'nope', name: 'X' })).toThrow(/no layer "nope"/)
    expect(descendants(readDesign(store), 'sq')).toContain('box')
  })
})

describe('node.lock, node.bind & node.mask', () => {
  it('merges/clears lock flags with lock/unlock step names and enforces each lock category independently of linked copies', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    tab.run('node.lock', { ids: ['box'], lock: { move: true } })
    expect(tab.undoName()).toBe('lock')
    expect(readDesign(store).nodes.box?.lock).toEqual({
      move: true,
      resize: false,
      content: false,
      style: false,
      delete: false,
    })
    tab.run('node.lock', { ids: ['box'], lock: { move: false } })
    expect(tab.undoName()).toBe('unlock')
    expect(readDesign(store).nodes.box).not.toHaveProperty('lock')

    const all = { move: true, resize: true, content: true, style: true, delete: true }
    tab.run('node.lock', { ids: ['box', 'headline'], lock: all })
    expect(readDesign(store).nodes['banner-box']).not.toHaveProperty('lock')
    expect(() => tab.run('node.update', { ids: ['box'], patch: { x: 1 } })).toThrow(/locked \(move\)/)
    expect(() => tab.run('node.update', { ids: ['box'], patch: { rotation: 15 } })).toThrow(/locked \(resize\)/)
    expect(() => tab.run('node.update', { ids: ['box'], patch: { opacity: 1 } })).toThrow(/locked \(style\)/)
    expect(() => tab.run('text.edit', { id: 'headline', op: { kind: 'insert', at: 0, text: 'A' } })).toThrow(
      /locked \(content\)/,
    )
    expect(() => tab.run('node.delete', { ids: ['box'] })).toThrow(/locked \(delete\)/)
    // Hiding, z-order, duplicating, and editing linked copies remain allowed.
    tab.run('node.update', { ids: ['box'], patch: { visible: false } })
    tab.run('node.reorder', { ids: ['box'], to: 'front' })
    tab.run('node.duplicate', { ids: ['box'] })
    tab.run('node.update', { ids: ['banner-box'], patch: { y: 1 } })
    expect(readDesign(store).nodes['banner-box']?.props).toMatchObject({ y: 1 })
  })

  it('binds/unbinds fill, image, fontFamily, textColor, and textStyle with undo, validation, and BINDABLE_PROPERTIES parity', () => {
    expect(nodeBind.input.shape.property.options).toEqual(Object.keys(BINDABLE_PROPERTIES))
    const store = openTestStore()
    const tab = openTestSession(store)
    const beforeCopies = copies(store)

    tab.run('node.bind', { ids: ['box'], property: 'fill', ref: 'brand:primary', value: '#E0262BFF' })
    expect(readDesign(store).nodes.box?.bindings).toEqual({ fill: 'brand:primary' })
    expect(readDesign(store).nodes.box?.props).toMatchObject({ fills: [{ type: 'solid', color: '#E0262BFF' }] })
    tab.run('node.bind', { ids: ['box'], property: 'image', ref: 'brand:logo', value: 'logo-1' })
    expect(readDesign(store).nodes.box?.props).toMatchObject({
      fills: [
        { type: 'solid', color: '#E0262BFF' },
        { type: 'image', assetId: 'logo-1', fit: 'fit', opacity: 1 },
      ],
    })
    tab.run('node.bind', { ids: ['box'], property: 'fill', ref: null })
    tab.run('node.bind', { ids: ['box'], property: 'image', ref: null })
    expect(readDesign(store).nodes.box).not.toHaveProperty('bindings')

    // Text style and fontFamily mutually replace each other; undo restores prior binding.
    tab.run('node.bind', { ids: ['headline'], property: 'fontFamily', ref: 'brand:heading', value: 'Lora' })
    tab.run('node.bind', { ids: ['headline'], property: 'textStyle', ref: 'brand:headline', value: HEADLINE_LOOK })
    expect(readDesign(store).nodes.headline?.bindings).toEqual({ textStyle: 'brand:headline' })
    tab.undo()
    expect(readDesign(store).nodes.headline?.bindings).toEqual({ fontFamily: 'brand:heading' })
    expect(copies(store)).toEqual(beforeCopies)

    expect(() =>
      tab.run('node.bind', { ids: ['headline'], property: 'fill', ref: 'brand:primary', value: '#E0262BFF' }),
    ).toThrow(/a text has no fill/)
    expect(() => tab.run('node.bind', { ids: ['box'], property: 'fill', ref: 'brand:primary' })).toThrow(
      /needs the value/,
    )
    expect(() => tab.run('node.bind', { ids: ['box'], property: 'image', ref: 'brand:logo', value: 'a logo' })).toThrow(
      /asset’s id/,
    )
    tab.run('node.lock', { ids: ['box'], lock: { style: true } })
    expect(() => tab.run('node.bind', { ids: ['box'], property: 'fill', ref: null })).toThrow(/locked \(style\)/)
  })

  it('unbinds a fill with no visible solid fill without adding one, and toggles alpha masks with style-lock enforcement', () => {
    const image = { type: 'image', assetId: 'photo', fit: 'fill', opacity: 1 }
    const design = testDesign()
    const box = design.nodes.box as { props: object }
    Object.assign(box, { props: { ...box.props, fills: [image] }, bindings: { fill: 'brand:primary' } })
    const store = openTestStore(design)
    const tab = openTestSession(store)
    tab.run('node.bind', { ids: ['box'], property: 'fill', ref: null, value: '#E0262BFF' })
    expect(readDesign(store).nodes.box?.bindings).toBeUndefined()
    expect(readDesign(store).nodes.box?.props).toMatchObject({ fills: [image] })

    tab.run('node.mask', { ids: ['box'], mask: 'alpha' })
    expect(readDesign(store).nodes.box?.props.mask).toBe('alpha')
    tab.run('node.mask', { ids: ['box'], mask: null })
    expect(readDesign(store).nodes.box?.props).not.toHaveProperty('mask')
    tab.undo()
    expect(readDesign(store).nodes.box?.props.mask).toBe('alpha')
    tab.run('node.lock', { ids: ['box'], lock: { style: true } })
    expect(() => tab.run('node.mask', { ids: ['box'], mask: null })).toThrow(/locked \(style\)/)
  })
})

describe('orderIndexes & tied sibling indexes', () => {
  it('handles in-order, insert between/ends, tied runs, out-of-order moves, and >48-char/adjacent re-spacing', () => {
    expect(
      orderIndexes([
        ['a', 'a0'],
        ['b', 'a1'],
      ]),
    ).toEqual(new Map())

    const between = orderIndexes(
      [
        ['a', 'a0'],
        ['x', null],
        ['b', 'a1'],
      ],
      new Set(['x']),
    )
    expect([...between.keys()]).toEqual(['x'])
    expect((between.get('x') as string) > 'a0' && (between.get('x') as string) < 'a1').toBe(true)

    const tied: Slot[] = [
      ['a', 'a0'],
      ['b', 'a1'],
      ['x', null],
      ['c', 'a1'],
      ['d', 'a1'],
      ['e', 'a2'],
    ]
    const tiedChanges = orderIndexes(tied, new Set(['x']))
    expect([...tiedChanges.keys()]).toEqual(['x', 'c', 'd'])
    expect(sortedSlots(tied, tiedChanges)).toEqual(['a', 'b', 'x', 'c', 'd', 'e'])

    const deep = `a0${'0'.repeat(46)}1`
    expect(
      orderIndexes(
        [
          ['a', 'a0'],
          ['x', null],
          ['b', deep],
        ],
        new Set(['x']),
      ),
    ).toEqual(
      new Map([
        ['x', 'a1'],
        ['b', 'a2'],
      ]),
    )
    expect(
      orderIndexes(
        [
          ['a', 'a000'],
          ['x', null],
          ['b', 'a001'],
        ],
        new Set(['x']),
      ),
    ).toEqual(
      new Map([
        ['a', 'a0'],
        ['x', 'a1'],
        ['b', 'a2'],
      ]),
    )
  })

  it('node.move, node.create, and frame.duplicate preserve drawn order and assign unique indexes across tied siblings', () => {
    const makeTied = () => {
      const store = openTestStore()
      const tab = openTestSession(store)
      for (const id of ['tie-a', 'tie-b']) tab.run('node.create', { id, parentId: 'sq', layer: badge })
      store.transact(() => store.set('layer', 'tie-b', 'index', tab.design().nodes['tie-a']?.index))
      return { store, tab }
    }
    const orderOf = (tab: ReturnType<typeof makeTied>['tab'], parent = 'sq') =>
      childrenOf(tab.design(), parent).map(([id]) => id)
    const uniqueIndexes = (tab: ReturnType<typeof makeTied>['tab'], parent = 'sq') =>
      new Set(childrenOf(tab.design(), parent).map(([, n]) => n.index)).size

    const m = makeTied()
    m.tab.run('node.move', { id: 'box', parentId: 'sq', before: 'tie-b' })
    expect(orderOf(m.tab)).toEqual(['headline', 'tie-a', 'box', 'tie-b'])
    expect(uniqueIndexes(m.tab)).toBe(4)

    const c = makeTied()
    c.tab.run('node.create', { id: 'top', parentId: 'sq', layer: badge })
    expect(orderOf(c.tab)).toEqual(['box', 'headline', 'tie-a', 'tie-b', 'top'])
    expect(uniqueIndexes(c.tab)).toBe(5)

    const d = makeTied()
    const copy = d.tab.run('frame.duplicate', { frameId: 'sq' })
    expect(childrenOf(d.tab.design(), copy).map(([, l]) => l.link)).toEqual(
      childrenOf(d.tab.design(), 'sq').map(([, l]) => l.link),
    )
    expect(uniqueIndexes(d.tab, copy)).toBe(4)
  })
})
