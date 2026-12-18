// Multi-tab crossing edits and undos on the sync simulator: structural crossings, resize crossings,
// section/connector loose references, and concurrent variable bindings.
import { afterEach, describe, expect, it } from 'vitest'

import {
  BINDABLE_PROPERTIES,
  type BindableProperty,
  bindProps,
  connectorsOf,
  type DesignInput,
  type Layer,
  sectionOf,
  type Variables,
} from '@dazbee/schema'

import { badge, HEADLINE_LOOK, kindsDesign, linkedDesign, sectionedDesign, testDesign } from './test-design.ts'
import {
  closeTabs,
  deliver,
  endChecks,
  quiesce,
  readChecks,
  redoEverything,
  type SimTab,
  type Tabs,
  tabsOn,
  type TabsOptions,
  undoEverything,
} from './test-tabs.ts'

const CLEAN = { leftOut: [], repaired: [], missing: [] }
const VARIABLES: Variables = {
  'brand:headline': HEADLINE_LOOK,
  'brand:primary': '#FF5A36FF',
  'brand:accent': '#00AA00FF',
  'brand:ink': '#111111FF',
  'brand:heading': 'Noto Sans',
  'brand:body': 'Inter',
}

const opened: Tabs[] = []
afterEach(() => {
  for (const world of opened.splice(0)) closeTabs(world)
})

async function openTwo(design: DesignInput, options?: TabsOptions) {
  const world = await tabsOn(design, 2, options)
  opened.push(world)
  return world
}

async function twoTabs(design: DesignInput = testDesign()) {
  const world = await openTwo(design)
  const [a, b] = world.tabs as [SimTab, SimTab]
  return { world, a: a.session, b: b.session, deliver: () => quiesce(world) }
}

describe('structural two-tab crossings', () => {
  it('handles concurrent box/boolean wrapping, ungrouping, and mutual undo/redo cleanly', async () => {
    const { world, a, b, deliver: flush } = await twoTabs(kindsDesign())
    a.run('node.box', { ids: ['r-abs', 'r1'], id: 'wrapped-A' })
    await flush()
    b.run('node.boolean', { ids: ['r1', 'r-abs'], op: 'subtract', id: 'wrapped-B' })
    a.undo()
    b.undo()
    await undoEverything(world)
    expect(await readChecks(world)).toEqual(CLEAN)
    expect(a.design()).toEqual(world.start)
    await redoEverything(world)
  })

  it('keeps at least one page when both tabs delete pages concurrently, and preserves undo after page/frame deletes', async () => {
    const { world, a, b, deliver: flush } = await twoTabs()
    a.run('page.add', { id: 'p2', name: 'Two', frame: { id: 'p2-sq', name: 'Square', width: 1080, height: 1080 } })
    await flush()
    a.run('page.delete', { id: 'p1' })
    b.run('page.delete', { id: 'p2' })
    await flush()
    const [page = ''] = Object.keys(a.design().pages)
    expect(Object.keys(b.design().pages)).toEqual([page])
    b.run('frame.add', { id: 'late', pageId: page, name: 'Late', width: 300, height: 250 })
    await flush()
    expect(a.design().frames.late?.pageId).toBe(page)
    expect(await endChecks(world)).toEqual(CLEAN)
  })

  it('preserves group when another tab moves a layer into it before maker undoes, and handles whole-design catch-up', async () => {
    const { world, a, b, deliver: flush } = await twoTabs(kindsDesign())
    a.run('node.group', { ids: ['r1', 'r2'], id: 'G' })
    await flush()
    b.run('node.move', { id: 'turned', parentId: 'G' })
    await flush()
    a.undo()
    await flush()
    expect(a.design().nodes.turned?.parentId).toBe('G')
    expect(await endChecks(world)).toEqual(CLEAN)

    const short = await openTwo(testDesign(), { limits: { logChangeSets: 1 } })
    const [tA, tB] = short.tabs as [SimTab, SimTab]
    tA.session.run('node.create', { id: 'L', parentId: 'sq', layer: badge })
    await quiesce(short)
    short.sim.disconnect(0)
    tB.session.run('node.update', { ids: ['box'], patch: { x: 5 } })
    tB.session.run('node.update', { ids: ['headline'], patch: { y: 5 } })
    await short.sim.settle()
    tA.session.undo()
    tA.session.redo()
    await quiesce(short)
    expect([short.sim.counts.wholeDesigns, Boolean(tA.session.design().nodes.L)]).toEqual([1, true])
  })

  it('handles frame delete crossing layer delete/create, page delete crossing frame edit, and concurrent guides', async () => {
    const { world, a, b, deliver: flush } = await twoTabs(linkedDesign())
    a.run('page.delete', { id: 'p1' })
    b.run('frame.update', { frameId: 'story', name: 'Renamed', width: 600, height: 500, x: 10, y: 20 })
    await flush()
    a.undo()
    b.undo()
    await undoEverything(world)
    expect(await readChecks(world)).toEqual(CLEAN)
    expect(a.design()).toEqual(world.start)

    const g = await twoTabs()
    g.a.run('guide.add', { frameId: 'sq', axis: 'x', at: 100 })
    g.b.run('guide.add', { frameId: 'sq', axis: 'y', at: 200 })
    await g.deliver()
    expect(g.a.design().frames.sq?.guides).toEqual([{ axis: 'y', at: 200 }])
    expect(await endChecks(g.world)).toEqual(CLEAN)
  })
})

describe('frame resize crossings (G9)', () => {
  const resizeDesign = (): DesignInput => ({
    meta: { designId: 'd1', name: 'Resize' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: { F: { pageId: 'p1', name: 'F', width: 1000, height: 1000, x: 0, y: 0, order: 'a0' } },
    nodes: {
      c: {
        type: 'graphic',
        parentId: 'F',
        index: 'a0',
        link: 'c',
        name: 'Badge',
        props: {
          x: 850,
          y: 850,
          width: 100,
          height: 100,
          shape: { kind: 'rect' },
          constraints: { horizontal: 'right', vertical: 'bottom' },
        },
      },
    },
  })

  it('merges concurrent move/resize by server order and rejects resize whole if layer was deleted first', async () => {
    const { world, a, b } = await twoTabs(resizeDesign())
    world.sim.disconnect(1)
    a.run('frame.resize', { frameId: 'F', width: 1200, height: 1200 })
    b.run('node.update', { ids: ['c'], patch: { x: 100 } })
    await world.sim.settle()
    await quiesce(world)
    expect(a.design().nodes.c?.props).toMatchObject({ x: 100, y: 1050 })
    expect(await endChecks(world)).toEqual(CLEAN)

    const del = await twoTabs(resizeDesign())
    del.world.sim.disconnect(0)
    del.a.run('frame.resize', { frameId: 'F', width: 1200, height: 1200 })
    del.b.run('node.delete', { ids: ['c'] })
    await del.world.sim.settle()
    await quiesce(del.world)
    expect([del.world.sim.counts.rejected, del.a.design().frames.F?.width, del.a.design().nodes.c]).toEqual([
      1,
      1000,
      undefined,
    ])
    expect(await endChecks(del.world)).toEqual(CLEAN)
  })
})

describe('section & connector crossings (ADR-0024)', () => {
  it('accepts concurrent section delete + frame.setSection and frame delete + connector.add, restoring on undo/redo', async () => {
    const { world, a, b, deliver: flush } = await twoTabs(sectionedDesign())
    a.run('section.delete', { sectionId: 'ads' })
    b.run('frame.setSection', { frameIds: ['tall'], sectionId: 'ads' })
    await flush()
    expect([world.sim.counts.rejected, sectionOf(a.design(), 'tall'), a.design().sections.ads]).toEqual([
      0,
      undefined,
      undefined,
    ])
    expect(await endChecks(world)).toEqual(CLEAN)

    const conn = await twoTabs(sectionedDesign())
    conn.a.run('frame.delete', { frameId: 'tall' })
    conn.b.run('connector.add', { pageId: 'p1', from: 'other', to: 'tall', id: 'other-tall' })
    await conn.deliver()
    expect(connectorsOf(conn.a.design(), 'p1').map(([id]) => id)).toEqual(['sq-story', 'ads-wide'])
    conn.a.undo()
    await conn.deliver()
    expect(connectorsOf(conn.a.design(), 'p1').map(([id]) => id)).toContain('other-tall')
    expect(await endChecks(conn.world)).toEqual(CLEAN)
  })
})

describe('binding crossings', () => {
  const layerIn = (tab: SimTab['session'], id: string) => tab.design().nodes[id] as Layer
  const drawn = (tab: SimTab['session'], id: string, prop: BindableProperty) => {
    const l = layerIn(tab, id)
    return BINDABLE_PROPERTIES[prop].read(bindProps(l.type, l.props, l.bindings, VARIABLES))
  }

  it.each(['A', 'B'] as const)(
    'keeps disjoint bindings and applies later-ordered edit/bind conflict (%s later)',
    async (later) => {
      const design = testDesign()
      Object.assign(design.nodes.box as object, { bindings: { fill: 'brand:primary' } })
      const world = await openTwo(design)
      const [a, b] = world.tabs.map((t) => t.session) as [SimTab['session'], SimTab['session']]
      world.sim.disconnect(later === 'A' ? 0 : 1)
      a.run('node.bind', { ids: ['headline'], property: 'textColor', ref: 'brand:ink', value: '#111111FF' })
      a.run('node.update', { ids: ['box'], patch: { fills: [{ type: 'solid', color: '#14213DFF' }] } })
      b.run('node.bind', { ids: ['headline'], property: 'fontFamily', ref: 'brand:body', value: 'Inter' })
      b.run('node.bind', { ids: ['box'], property: 'fill', ref: 'brand:accent', value: '#00AA00FF' })
      await world.sim.settle()
      world.sim.reconnect(later === 'A' ? 0 : 1)
      await deliver(world)

      expect(layerIn(a, 'headline').bindings).toEqual({ textColor: 'brand:ink', fontFamily: 'brand:body' })
      expect(layerIn(a, 'box').bindings ?? {}).toEqual(later === 'A' ? {} : { fill: 'brand:accent' })
      expect(drawn(a, 'box', 'fill')).toBe(later === 'A' ? '#14213DFF' : '#00AA00FF')
      expect(await endChecks(world)).toEqual(CLEAN)
    },
  )
})
